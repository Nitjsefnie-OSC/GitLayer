import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fixture, gitExe, inRepo, paths, seed, state, type Fixture } from './helpers.ts';
import type { GitLayerStatus, LayerStatus } from '../src/core.ts';

function second(f: Fixture): string {
  const tree = join(dirname(f.root), 'second');
  f.git(['worktree', 'add', '-b', 'feature', tree]);
  return tree;
}
function stateIn(f: Fixture, cwd: string, name: string): LayerStatus {
  const item = (JSON.parse(f.layer(['status', '--json'], { cwd })) as GitLayerStatus).layers.find(layer => layer.name === name);
  assert.ok(item);
  return item;
}

test('each worktree of the user has its own layers, and off in one does not touch the other', () => inRepo(f => {
  const tree = second(f);
  seed(f, 'ai', { 'a.md': '1\n' });
  f.layer(['create', 'scripts'], { cwd: tree });
  f.layer(['on', 'scripts'], { cwd: tree });
  writeFileSync(join(tree, 's.md'), 's\n');
  f.layer(['add', 'scripts', '.'], { cwd: tree });
  f.layer(['commit', 'scripts', '-m', 's'], { cwd: tree });
  assert.equal(state(f, 'scripts').active, false);
  assert.equal(existsSync(join(f.root, 's.md')), false);
  f.layer(['on', 'ai'], { cwd: tree });
  assert.equal(readFileSync(join(tree, 'a.md'), 'utf8'), '1\n');
  f.layer(['off', 'ai']);
  assert.equal(existsSync(join(f.root, 'a.md')), false);
  assert.equal(readFileSync(join(tree, 'a.md'), 'utf8'), '1\n');
  assert.equal(f.git(['status', '--porcelain'], { cwd: tree }), '');
}));

test('one layer active in two worktrees: pending edits on both sides are joined, not undone', () => inRepo(f => {
  const tree = second(f);
  seed(f, 'ai', { 'a.md': '1\n2\n3\n4\n5\n' });
  f.layer(['on', 'ai'], { cwd: tree });
  f.write('a.md', 'FIRST\n2\n3\n4\n5\n');
  writeFileSync(join(tree, 'a.md'), '1\n2\n3\n4\nSECOND\n');
  f.layer(['add', 'ai', 'a.md']);
  f.layer(['add', 'ai', 'a.md'], { cwd: tree });
  // The first one points at the branch. A commit in the second must not move it from under its files.
  f.layer(['commit', 'ai', '-m', 'second'], { cwd: tree });
  assert.deepEqual([state(f, 'ai').outdated, paths(state(f, 'ai').staged)], [true, ['a.md']]);
  assert.match(f.layer(['commit', 'ai', '-m', 'early'], { ok: false }).stderr, /run git layer on ai/);
  f.layer(['on', 'ai']);
  assert.equal(f.read('a.md'), 'FIRST\n2\n3\n4\nSECOND\n');
  f.layer(['add', 'ai', 'a.md']);
  f.layer(['commit', 'ai', '-m', 'first']);
  assert.equal(stateIn(f, tree, 'ai').outdated, true);
  f.layer(['on', 'ai'], { cwd: tree });
  assert.equal(readFileSync(join(tree, 'a.md'), 'utf8'), 'FIRST\n2\n3\n4\nSECOND\n');
  assert.equal(f.git(['log', '--format=%s', 'layer/ai']).trim().split('\n').slice(0, 2).join(), 'first,second');
  // It is still a branch.
  f.git(['switch', 'layer/ai']);
  f.git(['switch', 'main']);
}));

test('two commits at the same time: both reach the branch, or one is refused', async () => {
  const f = fixture();
  const tree = second(f);
  seed(f, 'ai', { 'a.md': 'a\n', 'b.md': 'b\n' });
  f.layer(['on', 'ai'], { cwd: tree });
  const commit = (cwd: string, message: string): Promise<number | null> => new Promise(resolve => {
    spawn(gitExe, ['layer', 'commit', 'ai', '-m', message], { cwd, env: f.env, stdio: 'ignore' }).on('close', resolve);
  });
  for (let round = 1; round <= 1; round++) {
    f.layer(['on', 'ai']);
    f.layer(['on', 'ai'], { cwd: tree });
    f.write('a.md', `a${round}\n`);
    writeFileSync(join(tree, 'b.md'), `b${round}\n`);
    f.layer(['add', 'ai', 'a.md']);
    f.layer(['add', 'ai', 'b.md'], { cwd: tree });
    const before = Number(f.git(['rev-list', '--count', 'layer/ai']));
    const codes = await Promise.all([commit(f.root, 'first'), commit(tree, 'second')]);
    assert.equal(Number(f.git(['rev-list', '--count', 'layer/ai'])) - before, codes.filter(code => code === 0).length);
    for (const [cwd, code, file] of [[f.root, codes[0], 'a.md'], [tree, codes[1], 'b.md']] as const) {
      if (code === 0) continue;
      f.layer(['on', 'ai'], { cwd });
      f.layer(['add', 'ai', file], { cwd });
      f.layer(['commit', 'ai', '-m', 'again'], { cwd });
    }
    assert.deepEqual([f.git(['show', 'layer/ai:a.md']), f.git(['show', 'layer/ai:b.md'])], [`a${round}\n`, `b${round}\n`]);
  }
  f.cleanup();
});

test('deleting a worktree with an active layer does not leave the branch reserved', () => inRepo(f => {
  const tree = second(f);
  const config = readFileSync(join(f.root, '.git/config'), 'utf8');
  seed(f, 'ai', { 'a.md': '1\n' });
  f.layer(['off', 'ai']);
  f.layer(['on', 'ai'], { cwd: tree });
  writeFileSync(join(tree, 'a.md'), 'pending\n');
  f.layer(['add', 'ai', 'a.md'], { cwd: tree });
  f.git(['worktree', 'remove', tree]);
  assert.notEqual(f.git(['switch', 'layer/ai'], { ok: false }).status, 0, 'what Git does before GitLayer runs');
  f.layer(['status']);
  assert.equal(f.git(['worktree', 'list']).trim().split('\n').length, 1);
  assert.equal(readFileSync(join(f.root, '.git/config'), 'utf8'), config);
  assert.doesNotMatch(readFileSync(join(f.root, '.git/info/exclude'), 'utf8'), /a\.md/);
  f.git(['switch', 'layer/ai']);
}));
