---
name: layers
description: Work in this repository, which uses its own layers (ai, tests, benchmarks). Use before staging, committing, switching branches, cloning or cleaning here, when a file does not appear in git status or in a search, or when tests/ or .claude/ is missing.
---

# This repository's layers

`main` has the product. The rest is in layers, each one a branch with its own history:

| Layer | Files |
| --- | --- |
| `layer/ai` | `AGENTS.md`, `.claude/` |
| `layer/tests` | `tests/`, `package.json`, `package-lock.json`, `tsconfig.json` |
| `layer/benchmarks` | `benchmarks/` (they import `tests/helpers.ts`, so `tests` must be on) |

`git layer` may not be in the `PATH`. From the root, `target/release/git-layer.exe` is the same command, after `cargo build --release`.

## See the whole state

```powershell
git status                    # main only
git layer status        # layers only
```

Run both before saying what changed. A **new** file in `tests/`, `benchmarks/` or `.claude/` belongs to no layer yet, so it appears in `git status`, and `git add .` would put it in `main`. Add it to its layer first.

## Commit

Only when the owner asks. One commit for each branch, with the message about that part:

```powershell
git add src docs
git commit -m "fix: ..."

git layer add tests tests
git layer commit tests -m "test: ..."
```

- Give `add` the paths of the layer. Its default is the whole current folder, which would put files of `main` in it.
- When code and its test change together, commit `main` first, then the layer.

## Take care

In Claude Code, a hook (`.claude/hooks/guard.mjs`) stops the first two and new files going to `main`. Other agents have only this list.

- `git clean -x` and `-X` delete the files of layers, because Git sees them as ignored. Use `git clean` without them.
- `git add -f` on a file of a layer puts it in `main` as well.
- `merge`, `pull`, `rebase` and `reset --hard` that bring a file with the same path replace the layer's without asking. Stage or commit the layers first.
- `target/release` may have a version of `src/` that was not tested yet. Run the tests, which use disposable repositories, before using it on this repository.
- Turning `ai` off removes these instructions, the rules and the hook from the disk.
- A new clone has `main` only. `git layer on tests` finds the branch on `origin`.
- Search tools follow Git's ignore rules. `.ignore` brings the layers' folders back; a new layer needs a line there, and an entry at the top of the hook.

If something is not as expected, stop and read the end of `docs/guide.md` and `docs/limitations.md`. Do not repair by hand what is in `.git/layers`.
