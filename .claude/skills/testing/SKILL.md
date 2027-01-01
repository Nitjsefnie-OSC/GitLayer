---
name: testing
description: Write, run or diagnose GitLayer's tests. Use when adding a test, when a test fails, or before saying that a change works.
---

# Testing

The tests are in `layer/tests`. If `tests/` is missing: `git layer on tests`.

## Run

```powershell
npm run check                      # types of the tests, a few seconds
npm test -- "part of a test name"  # while working
npm test                           # everything, before finishing
cargo test                         # paths, quotes and other small pieces
```

`npm test` builds the program first. The suite takes minutes, most of them waiting for Git, and longer when the machine is busy. Run it in the background and do something else. Do not start it twice at the same time.

## Write

```ts
test('turning a layer on again keeps the edits', () => inRepo(f => {
  seed(f, 'ai', { 'ai/rules.md': 'one\n' });       // create, on, add and commit
  f.write('ai/rules.md', 'two\n');                 // what the user does
  f.layer(['on', 'ai']);
  assert.equal(f.read('ai/rules.md'), 'two\n');    // look at the disk and at Git
  assert.equal(f.git(['status', '--porcelain']), '');
}));
```

Read `tests/helpers.ts` and a neighbouring test before writing the first one: use the helpers that exist. The rules are in `.claude/rules/tests.md`.

1. Reproduce the problem first, and see the test fail for the right reason.
2. Change the engine.
3. Run the new test, then the whole suite.

To check an interruption, stop the process at a real step (the tests show how, with a fake `git` or a hook that fails) and run the command again: the user's content must be all there.

## When one fails

The message prints the folder of the repository, which is kept. Look inside it: `git status --ignored`, `git worktree list`, `.git/info/exclude`, `.git/layers`. Then decide whether the engine or the test is wrong, and say which.

Report the real numbers: how many ran, how many passed, what was not run.
