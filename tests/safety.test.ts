import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fixture, gitExe, inRepo, paths, seed, state, type Fixture } from './helpers.ts';

/** A branch with its own version of these files; the selected branch does not change. */
function branch(f: Fixture, name: string, files: Record<string, string>): void {
  f.git(['switch', '-c', name]);
  for (const [path, text] of Object.entries(files)) f.write(path, text);
  f.git(['add', '.']);
  f.git(['commit', '-m', name]);
  f.git(['switch', 'main']);
}
/** Commits to a layer from another worktree, as another person would. */
function elsewhere(f: Fixture, name: string, files: Record<string, string>): void {
  const tree = join(dirname(f.root), `other-${name}`);
  f.git(['worktree', 'add', tree, `layer/${name}`]);
  for (const [path, text] of Object.entries(files)) writeFileSync(join(tree, path), text);
  f.git(['add', '.'], { cwd: tree });
  f.git(['commit', '-m', 'from elsewhere'], { cwd: tree });
  f.git(['worktree', 'remove', tree]);
}
const rules = (f: Fixture): string[] => readFileSync(join(f.root, '.git/info/exclude'), 'utf8').split('\n').filter(line => line.startsWith('/'));

test('restore never writes over the file that is in the place of a hidden one', () => inRepo(f => {
  branch(f, 'other', { 'notes.md': 'other\n' });
  seed(f, 'ai', { 'notes.md': 'layer\n', 'a.md': 'a\n' });
  f.write('notes.md', 'staged\n');
  f.layer(['add', 'ai', 'notes.md']);
  f.git(['switch', 'other']);
  f.write('notes.md', 'mine, not committed\n');
  const off = f.layer(['off', 'ai'], { ok: false });
  assert.match(off.stderr, /uncommitted changes: notes\.md\. .*git layer restore ai --staged <paths>/);
  assert.doesNotMatch(off.stderr, /--worktree/);
  for (const args of [['--staged', '--worktree', 'notes.md'], ['-SW', '.'], ['--source=HEAD', '.'], ['--source', 'HEAD', '--', 'notes.md'], ['--ignore-skip-worktree-bits', '.']]) {
    const refused = f.layer(['restore', 'ai', ...args], { ok: false });
    assert.equal(refused.status, 1, args.join(' '));
    assert.match(refused.stderr, /notes\.md.*git layer restore ai --staged notes\.md/s);
    assert.equal(f.read('notes.md'), 'mine, not committed\n', args.join(' '));
  }
  // The other files are restored as usual.
  f.write('a.md', 'edited\n');
  f.layer(['restore', 'ai', '.']);
  assert.deepEqual([f.read('a.md'), f.read('notes.md')], ['a\n', 'mine, not committed\n']);
  f.write('a.md', 'edited\n');
  f.layer(['restore', 'ai', '--staged', '--worktree', 'a.md']);
  assert.equal(f.read('a.md'), 'a\n');
  // Only the staged change goes away, and the file is still hidden.
  f.layer(['restore', 'ai', '--staged', 'notes.md']);
  assert.deepEqual([paths(state(f, 'ai').staged), paths(state(f, 'ai').modified), paths(state(f, 'ai').hidden)], [[], [], ['notes.md']]);
  f.layer(['off', 'ai']);
  assert.equal(f.read('notes.md'), 'mine, not committed\n');
}));

test('restore keeps the hidden mark when a file of the user is in the place', () => inRepo(f => {
  seed(f, 'ai', { 'notes.md': 'layer\n', 'a.md': 'a\n' });
  f.layer(['off', 'ai']);
  f.write('notes.md', 'mine\n');
  f.layer(['on', 'ai']);
  f.layer(['restore', 'ai', '--staged', '.']);
  f.layer(['restore', 'ai', '.']);
  assert.deepEqual([paths(state(f, 'ai').hidden), paths(state(f, 'ai').modified)], [['notes.md'], []]);
  f.layer(['off', 'ai']);
  assert.equal(f.read('notes.md'), 'mine\n');
}));

test('giving up a conflict after switching branches does not touch the file of the branch', () => inRepo(f => {
  branch(f, 'other', { 'notes.md': 'other\n' });
  seed(f, 'ai', { 'notes.md': 'one\n' });
  elsewhere(f, 'ai', { 'notes.md': 'two\n' });
  f.write('notes.md', 'three\n');
  assert.equal(f.layer(['on', 'ai'], { ok: false }).status, 1);
  f.git(['switch', 'other']);
  f.write('notes.md', 'mine, not committed\n');
  assert.equal(f.layer(['restore', 'ai', '--staged', '--worktree', 'notes.md'], { ok: false }).status, 1);
  assert.equal(f.layer(['restore', 'ai', '--theirs', 'notes.md'], { ok: false }).status, 1);
  assert.equal(f.read('notes.md'), 'mine, not committed\n');
  f.layer(['restore', 'ai', '--staged', 'notes.md']);
  f.layer(['off', 'ai']);
  assert.equal(f.read('notes.md'), 'mine, not committed\n');
}));

test('layers turned on at the same time all keep their files out of git add and git clean', async () => {
  const f = fixture();
  const names = ['one', 'two', 'three'];
  for (const name of names) { seed(f, name, { [`${name}/a.md`]: 'a\n' }); f.layer(['off', name]); }
  const tree = join(dirname(f.root), 'tree');
  f.git(['worktree', 'add', '-b', 'side', tree]);
  const on = (name: string, cwd: string): Promise<number | null> => new Promise(resolve => {
    spawn(gitExe, ['layer', 'on', name], { cwd, env: f.env, stdio: 'ignore' }).on('close', resolve);
  });
  assert.deepEqual(await Promise.all([on('one', f.root), on('two', f.root), on('three', tree)]), [0, 0, 0]);
  assert.deepEqual(rules(f), ['/one/a.md', '/three/a.md', '/two/a.md']);
  f.write('one/a.md', 'edited\n');
  f.git(['clean', '-fd']);
  f.git(['add', '.']);
  assert.deepEqual([f.read('one/a.md'), f.read('two/a.md'), f.git(['status', '--porcelain'])], ['edited\n', 'a\n', '']);
  f.cleanup();
});

test('the next command puts back rules of a layer that are missing in info/exclude', () => inRepo(f => {
  seed(f, 'ai', { 'a.md': 'a\n', 'b.md': 'b\n' });
  const file = join(f.root, '.git/info/exclude');
  const whole = readFileSync(file, 'utf8');
  writeFileSync(file, whole.replace('/a.md\n', ''));
  f.layer(['status', '--json', '--read-only']);
  assert.deepEqual(rules(f), ['/b.md']);
  f.layer(['status']);
  assert.equal(readFileSync(file, 'utf8'), whole);
}));

test('a project with its own sparse-checkout keeps its files when a layer has the same path', () => inRepo(f => {
  f.write('left/a.txt', 'a\n');
  f.write('right/b.txt', 'b\n');
  f.write('notes.md', 'main\n');
  f.git(['add', '.']);
  f.git(['commit', '-m', 'folders']);
  f.git(['branch', 'layer/ai', 'main']);
  f.git(['sparse-checkout', 'set', 'left']);
  elsewhere(f, 'ai', { 'notes.md': 'layer\n', 'tool.md': 'tool\n' });
  f.write('notes.md', 'mine, not committed\n');
  f.layer(['on', 'ai']);
  assert.deepEqual([f.read('notes.md'), f.read('tool.md'), paths(state(f, 'ai').modified)], ['mine, not committed\n', 'tool\n', []]);
  elsewhere(f, 'ai', { 'notes.md': 'layer again\n' });
  f.layer(['on', 'ai']);
  assert.equal(f.read('notes.md'), 'mine, not committed\n');
  f.layer(['off', 'ai']);
  assert.equal(f.read('notes.md'), 'mine, not committed\n');
  assert.equal(f.git(['status', '--porcelain']), ' M notes.md\n');
}));

test('an update that needs a hidden file with a staged change stops before touching anything', () => inRepo(f => {
  branch(f, 'other', { 'notes.md': 'other\n' });
  seed(f, 'ai', { 'notes.md': 'one\n', 'a.md': 'a\n' });
  f.write('notes.md', 'staged\n');
  f.layer(['add', 'ai', 'notes.md']);
  f.git(['switch', 'other']);
  f.git(['-C', join(f.root, '.git/layers/ai'), 'update-ref', '--no-deref', 'HEAD', 'layer/ai']);
  elsewhere(f, 'ai', { 'notes.md': 'two\n' });
  f.write('a.md', 'edited\n');
  for (let times = 0; times < 2; times++) {
    const refused = f.layer(['on', 'ai'], { ok: false });
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /notes\.md.*Switch to a branch without/s);
    assert.equal(f.git(['stash', 'list']), '');
    assert.deepEqual([f.read('notes.md'), f.read('a.md')], ['other\n', 'edited\n']);
  }
  f.git(['switch', 'main']);
  assert.equal(f.layer(['on', 'ai'], { ok: false }).status, 1, 'the same place changed on both sides');
  assert.match(f.read('notes.md'), /<<<<<<<[\s\S]*two[\s\S]*staged/);
  assert.equal(f.read('a.md'), 'edited\n');
}));
