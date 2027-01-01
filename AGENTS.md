# GitLayer

GitLayer uses a Git branch as a layer on top of the current branch: it puts the layer's files into the project and takes them out, fast. **Git does the work and keeps behaving the same; GitLayer only adds that.**

## What matters most

1. **Never destroy a file of the user.** When in doubt, refuse and explain.
2. **Do not recreate Git.** No features Git already has, no storage, journal or backup of our own.
3. **Fast and simple.** One small program, without dependencies. Every extra Git process costs time in every command.
4. **Nobody gets lost.** A message says what happened and the exact command to continue.

## Map

| Where | What | Branch |
| --- | --- | --- |
| `src/`, `Cargo.toml` | The program, in Rust: `engine.rs`, and the commands and messages in `main.rs` | `main` |
| `integrations/` | Browser script for GitHub, VS Code extension | `main` |
| `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/` | Documentation for people | `main` |
| `.github/` | Tests on GitHub, Dependabot, forms | `main` |
| `tests/`, `package.json` | Tests in TypeScript, and `run.ts`, which runs them in parallel | `layer/tests` |
| `benchmarks/` | Speed measurements | `layer/benchmarks` |
| `AGENTS.md`, `.claude/` | This file, rules, skills, agents and hook | `layer/ai` |

This repository uses its own layers. `git status` shows only `main`; run `git layer status` too, and commit to each branch on its own. The `layers` skill has the details.

## Before changing something

Read the rule of the area. Claude Code loads it by itself; other agents should open it.

- `src/`: `.claude/rules/engine.md`
- `tests/`, `benchmarks/`: `.claude/rules/tests.md`
- `integrations/`: `.claude/rules/integrations.md`
- any text or message: `.claude/rules/writing.md`

A change to the engine needs a test, and a review by the `data-safety-reviewer` agent when it writes, moves or deletes files.

## Commands

```powershell
cargo fmt; cargo clippy --all-targets -- -D warnings; cargo test
npm run check                 # types of the tests
npm test                      # builds the program and runs everything, in parallel
npm test -- "part of a name"  # only some
```

Use `npm.cmd` where PowerShell blocks scripts.

## Limits

- Try things only in new disposable repositories, never in a personal one. The only exception is this repository using its own layers.
- Do not change the global Git configuration, the permanent `PATH`, PowerShell policies or the Git installation.
- Do not commit or push unless asked. Never force a push or rewrite published history.
- **Heavy work waits for its turn.** Building, the whole test suite, speed measurements and load tests share the machine with other work, and each distorts the other. On the owner's computer use the queue in `CLAUDE.local.md`, which is not in Git. Without that file, ask first. GitHub Actions needs no turn.
- Do not delete files you did not create. `artifacts/` and `.workshop/` are the owner's local folders.
- Report what was really run and its result. Say what was not checked.
