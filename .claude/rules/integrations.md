---
paths:
  - "integrations/**"
---

# Integrations

They show layers outside the terminal. They never repeat a rule of GitLayer: they ask it.

## Browser script

- **View only.** It never creates, changes, commits or deletes anything, and only makes `GET` requests to `github.com` with the browser's session.
- It must look like part of the site, in light and dark themes, and work on a phone.
- When a part of the page is not found, that feature disappears and the rest stays normal.
- Raise `@version` in every change: that is what updates installed copies. Never lower it.
- Before a change, read the `github-script` skill, which has the map of GitHub's page. Record there what you find out.
- Never press a button that deletes or changes something in a signed-in session.

## VS Code extension

- Two jobs only: mark the files of layers, and turn layers on and off. Do not add more without being asked.
- It asks with `status --json --read-only` and runs `on` and `off`.
- Plain JavaScript, installed from the folder, without a build.
