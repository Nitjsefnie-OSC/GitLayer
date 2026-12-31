---
name: scenarios
description: Look for situations where GitLayer loses files, confuses the user or fails, by running many real scenarios without changing the code. Use when asked for a heavy test, a map of problems, or whether a situation works.
---

# Scenarios

The goal is to know, not to fix. **Do not change `src/` during a campaign.** A finding becomes a report; the owner decides what to do.

## How

1. Choose an area from the list below, or the one that was asked for. Write the scenarios down first: what the user does, what should happen.
2. Give each area to a `scenario-runner` agent. Two or three at a time at most: the machine is shared.
3. Repeat by hand everything reported as a lost file, from an empty folder, before believing it.
4. Write the report.

## Areas

- **Files in the way:** same path in the branch, in two layers and free; only capitals differ; a file where the other has a folder; symbolic links; long paths, spaces, accents.
- **Git commands with a layer on:** `merge`, `rebase`, `pull`, `reset --hard`, `stash -u`, `clean`, `checkout -- .`, `bisect`, `cherry-pick`, `sparse-checkout`, submodules, `gc`.
- **Interruptions:** process killed, terminal closed, disk full, file open in another program, antivirus.
- **Sharing:** two people on the same layer, rewritten branch, deleted remote branch, new clone, shallow clone, SHA-1 and SHA-256.
- **Size:** many files, large files, many layers. Only whether it works. Speed needs the owner's approval.
- **Places:** worktrees, moved folder, network folder, read-only folder, another user's repository, Git LFS, filters, line endings.
- **Mistakes people make:** wrong branch, wrong layer, deleting files by hand, editing `.git/info/exclude`, `git add -f`.

## Report

Three groups, in this order, each item with the exact commands to repeat it, what happened and what was expected:

1. **Loses or changes a file**
2. **Gets in the way, but has a way out** (say which)
3. **Not tested**, and why

Say also what worked, in one line for each area. Compare with `docs/limitations.md` and mark what is new.
