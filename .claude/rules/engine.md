---
paths:
  - "src/**"
  - "Cargo.toml"
---

# Engine

Read `docs/how-it-works.md` before a change here. These are promises to the user. Do not break one without the owner's approval; if one changes, update this file and the documentation in the same change.

## Layers

- A layer is a real branch, `refs/heads/layer/<name>`. A branch without the prefix is an ordinary branch.
- It never stops being a branch. `git switch layer/<name>` works even while the layer is on, and turns it off as a layer. The only acceptable refusal is Git's own, over a known pending change.
- A layer that is off leaves nothing behind: no worktree, ignore rule, hook or configuration.
- The user's `HEAD`, index, configuration values, hook files and own rules in `info/exclude` are never changed.
- The same layer can be on in several worktrees. At most one context points at the branch, and a commit in one never undoes the pending work of another.

## Files

- Priority for the same path: selected branch, layer turned on first, free file of the user. The loser is hidden. GitLayer overwrites nothing.
- A hidden file comes back when a branch switch frees its path, or with another `on`.
- `off` requires a clean layer. Pending changes are never discarded or stored away without saying so.
- An interrupted `on` or `off` finishes when run again, without losing anything. When adding a step, ask: what is on disk if the process dies right here?
- The stash belongs to the user, and another terminal may be using it. Find an entry by its commit, never by its position, and check which one left.

## Code

- Rust with only the standard library. A new dependency needs the owner's approval.
- Every path goes through `files.rs`: full, with `/`, and turned into the literal Windows form only when the disk is touched. "Does not exist" is an answer; any other disk error is an error, never a free path.
- Text of the user, such as `info/exclude`, is handled as bytes.
- Call the official Git without a shell. Pass paths with `-z` or `--pathspec-from-file`, never by joining strings.
- `status --read-only` must not write anything. The VS Code extension calls it in the background.
- GitLayer's own Git commands run with `hook.gitlayer` disabled.
- The hook never makes the user's command fail, and is silent when no layer changed.
- Run independent Git commands together with `both` and `each`; do not add one to a common path without need.
- `status --json`, the marker files and the stash names are read by other programs and by older versions. Do not change them lightly.
