import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { branch, elsewhere, fixture, gitExe, inRepo, paths, pull, rules, seed, state, stopAt, type Fixture } from './helpers.ts';

/** Something of the user (`mine`) is where the layer has a file (`theirs`): `place` is the path they both need. */
function inThePlace(f: Fixture, place: string, theirs: string, mine: string): void {
  seed(f, 'ai', { [theirs]: 'layer\n', 'keep.txt': 'one\n' });
  f.write('keep.txt', 'two\n');
  f.layer(['add', 'ai', 'keep.txt']);
  f.layer(['commit', 'ai', '-m', 'second']);
  elsewhere(f, 'ai', { 'keep.txt': 'three\n' });
  rmSync(join(f.root, place), { recursive: true });
  f.write(mine, 'mine\n');
  f.write('keep.txt', 'edited\n');
  const update = f.layer(['on', 'ai'], { ok: false });
  assert.match(update.stderr, new RegExp(`something of yours is in the place of its files: ${place}\\. Nothing was changed`));
  for (const args of [['.'], ['-SW', '.'], ['--source=HEAD~1', place], ['--source=HEAD~1', '-SW', '.']]) {
    const refused = f.layer(['restore', 'ai', ...args], { ok: false });
    assert.match(refused.stderr, new RegExp(`would replace what is not the layer's: ${place}\\.`), args.join(' '));
  }
  assert.equal(f.layer(['off', 'ai'], { ok: false }).status, 1);
  assert.deepEqual([f.read(mine), f.read('keep.txt'), f.git(['stash', 'list'])], ['mine\n', 'edited\n', '']);
  // Out of the way, everything goes on.
  rmSync(join(f.root, place), { recursive: true });
  f.layer(['restore', 'ai', '.']);
  f.layer(['on', 'ai']);
  assert.deepEqual([f.read(theirs), f.read('keep.txt')], ['layer\n', 'three\n']);
}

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

test('the advice for a conflict after switching branches does not mix the branch with the layer', () => inRepo(f => {
  branch(f, 'other', { 'notes.md': 'other\n' });
  seed(f, 'ai', { 'notes.md': 'one\n' });
  elsewhere(f, 'ai', { 'notes.md': 'two\n' });
  f.write('notes.md', 'three\n');
  f.layer(['on', 'ai'], { ok: false });
  f.git(['switch', 'other']);
  const status = f.layer(['status']);
  assert.match(status, /the file on disk is the one of the selected branch: notes\.md\n.*git stash show -p "refs\/gitlayer\/ai\/edits"\n.*git layer restore ai --staged notes\.md\n/);
  assert.doesNotMatch(status, /git layer add|--worktree/);
  assert.match(f.layer(['add', 'ai', '.'], { ok: false }).stderr, /'notes\.md' is in conflict in the layer, and the file on disk is now the one of branch other/);
  assert.match(f.layer(['commit', 'ai', '-a', '-m', 'all'], { ok: false }).stderr, /'notes\.md' is in conflict in the layer, and the file on disk is now the one of branch other/);
  f.git(['switch', 'main']);
}));

test('a folder of the user in the place of a file of the layer is never deleted', () => inRepo(f => inThePlace(f, 'tools', 'tools', 'tools/mine.txt')));
test('a file of the user in the place of a folder of the layer is never deleted', () => inRepo(f => inThePlace(f, 'conf', 'conf/x.txt', 'conf')));

test('restore looks at the whole project when its paths are not in the command', () => inRepo(f => {
  branch(f, 'other', { 'notes.md': 'other\n' });
  seed(f, 'ai', { 'notes.md': 'layer\n', 'sub/a.md': 'a\n' });
  f.write('notes.md', 'staged\n');
  f.layer(['add', 'ai', 'notes.md']);
  f.git(['switch', 'other']);
  f.write('notes.md', 'mine\n');
  f.write('list', ':/notes.md\n');
  const cwd = join(f.root, 'sub');
  for (const paths of [['--pathspec-from-file=../list'], [':!a.md'], ['--', ':(exclude)a.md'], [':/']]) {
    assert.equal(f.layer(['restore', 'ai', '-SW', ...paths], { cwd, ok: false }).status, 1, paths.join(' '));
    assert.equal(f.read('notes.md'), 'mine\n', paths.join(' '));
  }
  // Leaving the hidden file out is enough.
  f.write('sub/a.md', 'edited\n');
  f.layer(['restore', 'ai', '-SW', ':/', ':(top,exclude)notes.md'], { cwd });
  assert.deepEqual([f.read('sub/a.md'), f.read('notes.md')], ['a\n', 'mine\n']);
}));

test('restoring an old file only in the index does not take the user\'s file in its place', () => inRepo(f => {
  seed(f, 'ai', { 'gone.md': 'old\n', 'a.md': 'a\n' });
  unlinkSync(join(f.root, 'gone.md'));
  f.layer(['add', 'ai', 'gone.md']);
  f.layer(['commit', 'ai', '-m', 'without gone.md']);
  f.write('gone.md', 'mine\n');
  f.layer(['restore', 'ai', '--staged', '--source=HEAD~1', 'gone.md']);
  assert.deepEqual([paths(state(f, 'ai').staged), state(f, 'ai').hidden], [['gone.md'], [{ path: 'gone.md', by: 'untracked file' }]]);
  assert.match(f.layer(['off', 'ai'], { ok: false }).stderr, /restore ai --staged <paths>/);
  assert.equal(f.layer(['restore', 'ai', '--staged', '--worktree', 'gone.md'], { ok: false }).status, 1);
  f.layer(['restore', 'ai', '--staged', 'gone.md']);
  f.layer(['off', 'ai']);
  assert.equal(f.read('gone.md'), 'mine\n');
  // With the place free, the old version comes back to the disk.
  unlinkSync(join(f.root, 'gone.md'));
  f.layer(['on', 'ai']);
  f.layer(['restore', 'ai', '-SW', '--source=HEAD~1', 'gone.md']);
  assert.deepEqual([f.read('gone.md'), paths(state(f, 'ai').hidden)], ['old\n', []]);
}));

test('a new file that got hidden leaves the layer with the command the message gives', () => inRepo(f => {
  branch(f, 'other', { 'new.md': 'other\n' });
  seed(f, 'ai', { 'a.md': 'a\n' });
  f.write('new.md', 'layer\n');
  f.layer(['add', 'ai', 'new.md']);
  unlinkSync(join(f.root, 'new.md'));
  f.git(['switch', 'other']);
  assert.match(f.layer(['off', 'ai'], { ok: false }).stderr, /restore ai --staged <paths>/);
  f.layer(['restore', 'ai', '--staged', 'new.md']);
  assert.equal(f.read('new.md'), 'other\n');
  f.layer(['off', 'ai']);
  assert.equal(f.git(['status', '--porcelain']), '');
}));

test('a command that stops halfway never leaves a file of the user as if it were the layer\'s', () => inRepo(f => {
  branch(f, 'other', { 'notes.md': 'other\n' });
  seed(f, 'ai', { 'notes.md': 'one\n', 'a.md': 'a\n' });
  f.write('notes.md', 'two\n');
  f.layer(['add', 'ai', 'notes.md']);
  f.layer(['commit', 'ai', '-m', 'second']);
  // Git replaces an ignored file without asking, and refuses when the file is not ignored.
  const safe = (when: string): void => {
    assert.match(f.git(['switch', 'other'], { ok: false }).stderr, /would be overwritten/, when);
    assert.equal(f.read('notes.md'), 'mine\n', when);
  };
  const hidden = [{ path: 'notes.md', by: 'untracked file' }];
  stopAt(f, 'worktree remove', ['off', 'ai']);
  f.write('notes.md', 'mine\n');
  safe('off');
  stopAt(f, 'ls-files -m', ['on', 'ai']);
  safe('on');
  f.layer(['status']);
  safe('status after on');
  f.layer(['on', 'ai']);
  assert.deepEqual([state(f, 'ai').hidden, f.read('a.md')], [hidden, 'a\n']);
  stopAt(f, '--skip-worktree', ['restore', 'ai', '--staged', '--source=HEAD~1', '.']);
  assert.deepEqual([state(f, 'ai').staged, state(f, 'ai').hidden], [[], hidden], 'nothing changed');
  safe('restore');
  f.layer(['restore', 'ai', '--staged', '--source=HEAD~1', '.']);
  assert.deepEqual([paths(state(f, 'ai').staged), state(f, 'ai').hidden], [['notes.md'], hidden]);
  safe('restore that ended');
}));

test('turning on that stops at the start does not put files of the branch at risk', () => inRepo(f => {
  seed(f, 'ai', { 'notes.md': 'same\n', 'a.md': 'a\n' });
  f.layer(['off', 'ai']);
  branch(f, 'other', { 'notes.md': 'same\n' });
  f.git(['switch', 'other']);
  stopAt(f, '--skip-worktree', ['on', 'ai']);
  f.layer(['off', 'ai']);
  assert.equal(f.git(['status', '--porcelain']), '');
  assert.equal(f.read('notes.md'), 'same\n');
}));

test('a folder of the user is not taken for a submodule of the layer', () => inRepo(f => {
  seed(f, 'ai', { 'a.md': 'a\n' });
  f.layer(['off', 'ai']);
  const tree = join(dirname(f.root), 'other-ai');
  f.git(['worktree', 'add', tree, 'layer/ai']);
  f.git(['update-index', '--add', '--cacheinfo', `160000,${f.head()},sub`], { cwd: tree });
  f.git(['commit', '-m', 'submodule'], { cwd: tree });
  f.git(['worktree', 'remove', '--force', tree]);
  f.write('sub/mine.txt', 'mine\n');
  f.layer(['on', 'ai']);
  assert.deepEqual([paths(state(f, 'ai').hidden), rules(f)], [['sub'], ['/a.md']]);
  f.layer(['off', 'ai']);
  assert.equal(f.read('sub/mine.txt'), 'mine\n');
}));

test('a commit without a hidden file does not take it out of the layer', () => inRepo(f => {
  // An old Git has `-p` in a script, and the small Git of some programs comes without it.
  f.git(['config', 'add.interactive.useBuiltin', 'true']);
  branch(f, 'other', { 'notes.md': 'other\n' });
  seed(f, 'ai', { 'a.md': 'a\n' });
  f.write('notes.md', 'layer\n');
  f.layer(['add', 'ai', 'notes.md']);
  f.layer(['commit', 'ai', '-m', 'second']);
  f.layer(['off', 'ai']);
  f.write('notes.md', 'mine\n');
  f.layer(['on', 'ai']);
  f.layer(['restore', 'ai', '--staged', '--source=HEAD~1', '.']);
  assert.deepEqual([state(f, 'ai').staged, rules(f)], [[], ['/a.md']]);
  // One piece at a time, Git reaches it anyway.
  const refused = f.layer(['restore', 'ai', '--staged', '--source=HEAD~1', '-p'], { ok: false, input: 'y\n' });
  assert.match(refused.stderr, /would take out of the layer files that are hidden now: notes\.md/);
  assert.deepEqual([state(f, 'ai').staged, rules(f)], [[], ['/a.md']]);
  assert.match(f.git(['switch', 'other'], { ok: false }).stderr, /would be overwritten/);
  assert.equal(f.read('notes.md'), 'mine\n');
}));

test('the layer does not take the file of the branch in the place of one it deleted', () => inRepo(f => {
  branch(f, 'other', { 'notes.md': 'other\n' });
  seed(f, 'ai', { 'notes.md': 'layer\n', 'a.md': 'a\n' });
  unlinkSync(join(f.root, 'notes.md'));
  f.layer(['add', 'ai', 'notes.md']);
  f.git(['switch', 'other']);
  f.write('notes.md', 'edited in other\n');
  f.layer(['add', 'ai', '.']);
  assert.deepEqual(state(f, 'ai').staged, [{ status: 'D', path: 'notes.md' }]);
  assert.match(f.layer(['add', 'ai', 'notes.md'], { ok: false }).stderr, /belongs to branch other/);
  for (const args of [['notes.md'], ['--', '.'], ['*.md'], ['--pathspec-from-file=list'], ['--pathspec-fr=list'], [':!a.md']]) {
    assert.match(f.layer(['commit', 'ai', '-m', 'message', ...args], { ok: false }).stderr, /The layer deleted 'notes\.md', and the file on disk now is not the layer's/, args.join(' '));
  }
  f.layer(['commit', 'ai', '-m', 'notes.md']);
  assert.deepEqual(f.files('layer/ai'), ['a.md']);
  assert.equal(f.read('notes.md'), 'edited in other\n');
}));

test('after an interruption, a file whose line endings Git converts is still the layer\'s', () => inRepo(f => {
  seed(f, 'ai', { 'a.md': 'one\r\ntwo\r\n', 'b.md': 'b\n' });
  f.git(['config', 'core.autocrlf', 'true']);
  const admin = f.git(['-C', join(f.root, '.git/layers/ai'), 'rev-parse', '--absolute-git-dir']).trim();
  writeFileSync(join(admin, 'layer-busy'), '2147483647\n');
  f.layer(['on', 'ai']);
  assert.deepEqual([state(f, 'ai').hidden, state(f, 'ai').modified], [[], []]);
  f.layer(['off', 'ai']);
  assert.equal(existsSync(join(f.root, 'a.md')), false);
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

test('commands at the same time leave exactly the rules of the layers that are on', async () => {
  const f = fixture();
  seed(f, 'one', { 'one.md': '1\n', 'both.md': 'one\n' });
  f.layer(['off', 'one']);
  seed(f, 'two', { 'two.md': '2\n', 'both.md': 'two\n' });
  f.layer(['off', 'two']);
  const tree = join(dirname(f.root), 'tree');
  f.git(['worktree', 'add', '-b', 'side', tree]);
  const layer = (args: string[], cwd = f.root): Promise<number | null> => new Promise(resolve => {
    spawn(gitExe, ['layer', ...args], { cwd, env: f.env, stdio: 'ignore' }).on('close', resolve);
  });
  assert.deepEqual(await Promise.all([layer(['on', 'one']), layer(['on', 'two'])]), [0, 0], 'the same path in both');
  assert.deepEqual(rules(f), ['/both.md', '/one.md', '/two.md']);
  assert.deepEqual(await Promise.all([layer(['off', 'one']), layer(['on', 'one'], tree)]), [0, 0], 'off here, on there');
  assert.ok(['/both.md', '/one.md', '/two.md'].every(rule => rules(f).includes(rule)), rules(f).join());
  assert.deepEqual(await Promise.all([layer(['off', 'two']), layer(['off', 'one'], tree)]), [0, 0], 'both off');
  assert.deepEqual(rules(f), []);
  f.layer(['on', 'one']);
  f.layer(['on', 'one'], { cwd: tree });
  assert.deepEqual(await Promise.all([layer(['off', 'one']), layer(['off', 'one'], tree)]), [0, 0], 'the same layer off in both');
  assert.deepEqual(rules(f), []);
  f.layer(['status']);
  assert.doesNotMatch(readFileSync(join(f.root, '.git/config'), 'utf8'), /\[hook "gitlayer"\]/);
  f.cleanup();
});

test('a linked worktree whose name has capitals keeps its layer where names tell them apart', t => {
  const f = fixture();
  const folder = join(f.root, '.git/worktrees');
  mkdirSync(folder);
  if (process.platform === 'win32' && spawnSync('fsutil', ['file', 'setCaseSensitiveInfo', folder, 'enable']).status !== 0) { f.cleanup(); t.skip('the system does not allow it'); return; }
  const tree = join(dirname(f.root), 'MyTree');
  f.git(['worktree', 'add', '-b', 'side', tree]);
  f.layer(['create', 'ai'], { cwd: tree });
  f.layer(['on', 'ai'], { cwd: tree });
  writeFileSync(join(tree, 'a.md'), 'a\n');
  f.layer(['add', 'ai', 'a.md'], { cwd: tree });
  f.layer(['status']);
  assert.match(f.layer(['status'], { cwd: tree }), /ai: active; 1 staged/);
  assert.equal(existsSync(join(folder, 'MyTree/layers/ai/.git')), true);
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
  pull(f, { 'notes.md': 'two\n' });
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

/** Turns the layer on or off, and runs the command that it gives to keep the commit that it leaves behind. */
function keepLeft(f: Fixture, command: string, subject: string, name: string): string {
  const { status, stderr } = f.layer([command, 'ai'], { ok: false });
  const [, hash] = new RegExp(`^Layer ai left behind 1 commit that is in no branch: (\\w+) ${subject}\n  To keep it in a new branch: git branch <new-name> \\1$`, 'm').exec(stderr) ?? [];
  assert.deepEqual([status, typeof hash], [0, 'string'], stderr);
  f.git(['branch', name, hash!]);
  return f.git(['show', `${name}:a.md`]);
}

test('a layer whose branch went to another history says which commits it left behind, unless a branch has them', () => inRepo(f => {
  seed(f, 'ai', { 'a.md': 'one\n' });
  for (const text of ['two', 'three']) {
    f.write('a.md', `${text}\n`);
    f.layer(['commit', 'ai', '-am', text]);
  }
  f.git(['branch', '-f', 'layer/ai', 'layer/ai~1']);
  assert.equal(keepLeft(f, 'on', 'three', 'kept'), 'three\n');
  assert.equal(f.read('a.md'), 'two\n');
  f.git(['branch', '-f', 'layer/ai', 'kept']);
  assert.equal(f.layer(['on', 'ai'], { ok: false }).stderr, '');
  f.git(['branch', '-f', 'layer/ai', 'layer/ai~1']);
  assert.equal(f.layer(['on', 'ai'], { ok: false }).stderr, '');
  f.git(['branch', '-D', 'kept']);
  f.git(['branch', '-f', 'layer/ai', 'layer/ai~1']);
  assert.equal(keepLeft(f, 'off', 'two', 'again'), 'two\n');
  f.layer(['on', 'ai']);
  f.git(['branch', '-f', 'layer/ai', 'again']);
  f.git(['branch', '-D', 'again']);
  f.layer(['on', 'ai']);
  f.write('a.md', 'four\n');
  f.layer(['commit', 'ai', '-am', 'four']);
  f.git(['branch', '-f', 'layer/ai', 'layer/ai~2']);
  assert.match(f.layer(['off', 'ai'], { ok: false }).stderr, /^Layer ai left behind 2 commits that are in no branch, the last one: (\w+) four\n.* git branch <new-name> \1$/m);
}));

test('a commit made in the folder of the context is not lost without a word', () => inRepo(f => {
  seed(f, 'ai', { 'a.md': 'one\n' });
  const cwd = join(f.root, '.git/layers/ai');
  const commit = (text: string): void => {
    f.git(['restore', '.'], { cwd });
    writeFileSync(join(cwd, 'a.md'), `${text}\n`);
    f.git(['commit', '-qam', text], { cwd });
  };
  commit('inside');
  assert.match(f.layer(['status']), /^ai: active;.* not at the last commit of its branch: run on again$/m);
  assert.equal(keepLeft(f, 'on', 'inside', 'kept'), 'inside\n');
  assert.deepEqual([f.read('a.md'), state(f, 'ai').modified, f.layer(['off', 'ai'], { ok: false }).stderr], ['one\n', [], '']);
  f.layer(['on', 'ai']);
  commit('again');
  const { stderr } = f.git(['switch', 'layer/ai'], { ok: false });
  assert.match(stderr + f.layer(['status'], { ok: false }).stderr, /^Layer ai left behind 1 commit that is in no branch: \w+ again$/m);
}));

test('files that somebody left in the folder of the context are not deleted with it', () => inRepo(f => {
  branch(f, 'other', { 'b.md': 'other\n' });
  seed(f, 'ai', { 'a.md': 'one\n', 'b.md': 'one\n' });
  const cwd = join(f.root, '.git/layers/ai');
  f.git(['restore', '.'], { cwd });
  f.write('a.md', 'two\n');
  f.layer(['commit', 'ai', '-am', 'two']);
  assert.doesNotMatch(f.layer(['status']), /only for Git/, 'the files there are the ones of an older commit');
  f.git(['switch', '-q', 'layer/ai']);
  f.git(['switch', '-q', 'main']);
  f.layer(['on', 'ai']);

  writeFileSync(join(cwd, 'a.md'), 'mine\n');
  writeFileSync(join(cwd, 'new.md'), 'mine\n');
  const kept = (): void => assert.deepEqual(['a.md', 'new.md'].map(file => readFileSync(join(cwd, file), 'utf8')), ['mine\n', 'mine\n']);
  assert.match(f.layer(['status']), /^  Files of yours that are in no commit, in a folder that is only for Git: a\.md, new\.md$/m);
  assert.notEqual(f.git(['switch', 'layer/ai'], { ok: false }).status, 0, 'Git refuses to select the branch');
  const off = f.layer(['off', 'ai'], { ok: false });
  assert.deepEqual([off.status, f.read('a.md')], [1, 'two\n']);
  assert.match(off.stderr, /\.git\/layers\/ai has files of yours that are in no commit: a\.md, new\.md\. .*Nothing was changed/);
  kept();
  // An update that has to start over makes the folder again.
  f.git(['switch', '-q', 'other']);
  pull(f, { 'b.md': 'two\n' });
  const on = f.layer(['on', 'ai'], { ok: false });
  assert.deepEqual([on.status, f.read('a.md')], [1, 'two\n']);
  assert.match(on.stderr, /git layer on would delete it/);
  kept();
  for (const file of ['a.md', 'new.md']) unlinkSync(join(cwd, file));
  f.layer(['on', 'ai']);
  f.git(['switch', '-q', 'main']);
  f.layer(['off', 'ai']);
  assert.equal(existsSync(cwd), false);
  assert.equal(f.git(['show', 'layer/ai:b.md']), 'two\n');
}));
