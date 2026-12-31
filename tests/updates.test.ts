import assert from 'node:assert/strict';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { inRepo, paths, seed, snapshot, state, unchangedMain, type Fixture } from './helpers.ts';

/** Commits to layer/<name> from another folder, as a fetch would bring it; null deletes the file. */
function elsewhere(f: Fixture, name: string, files: Record<string, string | null>): void {
  const folder = join(dirname(f.root), 'elsewhere');
  f.git(['worktree', 'add', folder, `layer/${name}`]);
  for (const [path, text] of Object.entries(files)) {
    if (text === null) { unlinkSync(join(folder, path)); continue; }
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  f.git(['add', '-A'], { cwd: folder });
  f.git(['commit', '-m', 'elsewhere'], { cwd: folder });
  f.git(['worktree', 'remove', folder]);
}
const stashes = (f: Fixture): string[] => f.git(['stash', 'list', '--format=%gs']).split('\n').filter(Boolean);
const mark = /^<<<<<<< .*\nTHEIRS\n=======\nMINE\n>>>>>>> .*\n/m;

test('an update merges into the file being edited, and leaves the user\'s own stash alone', () => inRepo(f => {
  f.write('app/base.txt', 'put aside\n');
  f.git(['stash', 'push', '-m', 'mine']);
  seed(f, 'ai', { 'a.md': '1\n2\n3\n4\n5\n6\n7\n', 'b.md': 'b\n', 'c.md': 'c\n' });
  const before = snapshot(f);
  elsewhere(f, 'ai', { 'a.md': 'THEIRS\n2\n3\n4\n5\n6\n7\n', 'new.md': 'new\n', 'c.md': null });
  f.write('a.md', '1\n2\n3\n4\n5\n6\nMINE\n');
  f.write('b.md', 'b mine\n');
  assert.match(f.layer(['on', 'ai']), /ai: active/);
  assert.equal(f.read('a.md'), 'THEIRS\n2\n3\n4\n5\n6\nMINE\n');
  assert.equal(f.read('b.md'), 'b mine\n');
  assert.equal(f.read('new.md'), 'new\n');
  assert.equal(existsSync(join(f.root, 'c.md')), false);
  const seen = state(f, 'ai');
  assert.deepEqual([paths(seen.modified), seen.conflicts, seen.outdated, seen.interrupted], [['a.md', 'b.md'], [], false, false]);
  assert.deepEqual(stashes(f), ['On main: mine']);
  unchangedMain(f, before);
  assert.equal(f.git(['status', '--porcelain']), '');
  f.layer(['add', 'ai', '.']);
  f.layer(['commit', 'ai', '-m', 'both']);
  assert.equal(f.git(['show', 'layer/ai:a.md']), 'THEIRS\n2\n3\n4\n5\n6\nMINE\n');
}));

test('an update that conflicts with an edit marks the file, explains itself and can be finished', () => inRepo(f => {
  seed(f, 'ai', { 'a b.md': '1\n2\n', 'other.md': 'o\n', 'hidden.md': 'layer\n' });
  // The layer has files whose path is taken, both before and because of the update.
  f.write('hidden.md', 'main\n');
  f.write('taken.md', 'main\n');
  f.git(['add', '-f', 'hidden.md', 'taken.md']);
  f.git(['commit', '-m', 'Taken paths']);
  f.write('free.md', 'free file of the user\n');
  const before = snapshot(f);
  elsewhere(f, 'ai', { 'a b.md': 'THEIRS\n2\n', 'hidden.md': 'layer 2\n', 'taken.md': 'layer\n', 'free.md': 'layer\n' });
  f.write('a b.md', 'MINE\n2\n');
  f.write('other.md', 'other edit\n');
  const updated = f.layer(['on', 'ai'], { ok: false });
  assert.equal(updated.status, 1);
  assert.match(updated.stderr, /1 in conflict: "a b\.md"/);
  assert.match(updated.stderr, /git layer add ai "a b\.md"\n.*git layer commit ai/);
  assert.match(updated.stderr, /copy of your edits is in stash@\{0\}/);
  assert.match(f.read('a b.md'), mark);
  assert.equal(f.read('other.md'), 'other edit\n');
  assert.deepEqual([f.read('hidden.md'), f.read('taken.md'), f.read('free.md')], ['main\n', 'main\n', 'free file of the user\n']);
  unchangedMain(f, before);

  const seen = state(f, 'ai');
  assert.deepEqual([seen.conflicts, seen.outdated, seen.interrupted, paths(seen.hidden as never)], [[{ path: 'a b.md', deleted: false }], false, false, ['free.md', 'hidden.md', 'taken.md']]);
  assert.match(f.layer(['status']), /1 in conflict[\s\S]*conflict a b\.md[\s\S]*To finish:/);
  // Nothing goes ahead over an unresolved conflict, and Git does not leave for the layer's branch either.
  assert.match(f.layer(['off', 'ai'], { ok: false }).stderr, /in conflict: a b\.md\. Run git layer status/);
  assert.match(f.layer(['commit', 'ai', '-m', 'early'], { ok: false }).stderr, /in conflict: a b\.md\. Run git layer status/);
  assert.notEqual(f.git(['switch', 'layer/ai'], { ok: false }).status, 0);
  assert.match(f.read('a b.md'), mark);
  assert.equal(f.git(['show', 'stash@{0}:a b.md']), 'MINE\n2\n');

  f.write('a b.md', 'BOTH\n2\n');
  assert.match(f.layer(['add', 'ai', 'a b.md']), /1 updated/);
  f.layer(['commit', 'ai', '-m', 'solved']);
  assert.equal(f.git(['show', 'layer/ai:a b.md']), 'BOTH\n2\n');
  assert.equal(f.git(['show', 'layer/ai:hidden.md']), 'layer 2\n');
  assert.deepEqual(state(f, 'ai').conflicts, []);
  f.layer(['restore', 'ai', '--staged', '--worktree', 'other.md']);
  f.layer(['off', 'ai']);
  assert.equal(f.read('free.md'), 'free file of the user\n');
}));

test('conflicts without markers: a file deleted on one side or binary, and giving up the edits', () => inRepo(f => {
  seed(f, 'ai', { 'deleted-here.md': '1\n', 'deleted-there.md': '1\n', 'image.bin': 'a\0b' });
  elsewhere(f, 'ai', { 'deleted-here.md': 'THEIRS\n', 'deleted-there.md': null, 'image.bin': 'theirs\0' });
  unlinkSync(join(f.root, 'deleted-here.md'));
  f.write('deleted-there.md', 'MINE\n');
  f.write('image.bin', 'mine\0');
  const updated = f.layer(['on', 'ai'], { ok: false });
  assert.equal(updated.status, 1);
  assert.match(updated.stderr, /the update deleted deleted-there\.md: delete the file too/);
  assert.match(updated.stderr, /give up your edits instead: git layer restore ai --staged --worktree deleted-here\.md image\.bin\n/);
  assert.deepEqual(state(f, 'ai').conflicts, [{ path: 'deleted-here.md', deleted: false }, { path: 'deleted-there.md', deleted: true }, { path: 'image.bin', deleted: false }]);
  assert.deepEqual([f.read('deleted-here.md'), f.read('deleted-there.md')], ['THEIRS\n', 'MINE\n']);
  assert.equal(f.git(['show', 'stash@{0}:image.bin']), 'mine\0');
  // Switching to a branch with the same path does not leave the layer's commands unusable.
  f.git(['switch', '-c', 'other']);
  f.write('image.bin', 'other\0');
  f.git(['add', '-f', 'image.bin']);
  f.git(['commit', '-m', 'Same path']);
  assert.equal(state(f, 'ai').conflicts.length, 3);
  f.git(['switch', 'main']);
  f.layer(['restore', 'ai', '--staged', '--worktree', 'deleted-here.md', 'image.bin']);
  unlinkSync(join(f.root, 'deleted-there.md'));
  f.layer(['add', 'ai', 'deleted-there.md']);
  assert.equal(f.read('image.bin'), 'theirs\0');
  const seen = state(f, 'ai');
  assert.deepEqual([seen.staged, seen.modified, seen.conflicts], [[], [], []]);
  f.layer(['off', 'ai']);
}));

test('an interrupted update finishes with another on and gives the edits back', () => inRepo(f => {
  seed(f, 'ai', { 'a.md': '1\n2\n3\n4\n5\n' });
  const admin = join(f.root, '.git/worktrees/ai');
  const killed = (): void => {
    writeFileSync(join(admin, 'layer-busy'), '2147483647\nupdate');
    writeFileSync(join(admin, 'index.lock'), '');
  };
  // Killed before the edits were put aside: they are still on disk.
  elsewhere(f, 'ai', { 'a.md': 'THEIRS\n2\n3\n4\n5\n' });
  f.write('a.md', '1\n2\n3\n4\nMINE\n');
  killed();
  assert.match(f.layer(['status']), /interrupted/);
  assert.match(f.layer(['off', 'ai'], { ok: false }).stderr, /run git layer on ai to finish/);
  assert.match(f.layer(['on', 'ai']), /^ai: active\n$/);
  assert.equal(f.read('a.md'), 'THEIRS\n2\n3\n4\nMINE\n');
  assert.deepEqual([state(f, 'ai').hidden, state(f, 'ai').interrupted, stashes(f)], [[], false, []]);
  f.layer(['add', 'ai', 'a.md']);
  f.layer(['commit', 'ai', '-m', 'both']);
  // Killed afterwards: they are only in the stash, below a later one of the user.
  elsewhere(f, 'ai', { 'a.md': 'THEIRS\n2\nTHEIRS\n4\nMINE\n' });
  f.write('a.md', 'MINE\n2\n3\n4\nMINE\n');
  f.git(['--git-dir', admin, '--work-tree', f.root, 'stash', 'push', '-m', 'your edits to layer/ai, waiting for the update']);
  killed();
  f.write('app/base.txt', 'put aside\n');
  f.git(['stash', 'push', '-m', 'mine']);
  assert.match(f.layer(['off', 'ai'], { ok: false }).stderr, /run git layer on ai to finish/);
  f.layer(['on', 'ai']);
  assert.equal(f.read('a.md'), 'MINE\n2\nTHEIRS\n4\nMINE\n');
  assert.deepEqual([state(f, 'ai').outdated, paths(state(f, 'ai').modified), stashes(f)], [false, ['a.md'], ['On main: mine']]);
}));

test('status says how to bring back files that git clean took away', () => inRepo(f => {
  seed(f, 'ai', { 'a.md': 'a\n', 'folder/b.md': 'b\n' });
  f.git(['clean', '-fd']);
  assert.deepEqual(state(f, 'ai').modified, [], 'clean without -x does not touch layers');
  f.git(['clean', '-fdx']);
  const status = f.layer(['status']);
  assert.match(status, /0 modified, 2 missing/);
  assert.match(status, /git layer restore ai \. /);
  f.layer(['restore', 'ai', '.']);
  assert.deepEqual([f.read('a.md'), f.read('folder/b.md')], ['a\n', 'b\n']);
  assert.doesNotMatch(f.layer(['status']), /missing/);
  // With another edit pending, `.` would undo it too.
  f.write('a.md', 'edited\n');
  unlinkSync(join(f.root, 'folder/b.md'));
  assert.match(f.layer(['status']), /1 modified, 1 missing[\s\S]*git layer restore ai <files>/);
}));
