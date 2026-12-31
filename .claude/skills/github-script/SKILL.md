---
name: github-script
description: Change, check or debug the browser script that shows layers on GitHub (integrations/browser-script). Use when GitHub changed its page, when something appears wrong on the site, or for a new visual feature of the script.
---

# Browser script for GitHub

1. Read [page-map.md](page-map.md): where each element is, the addresses the script reads and how the page behaves. It saves a long investigation.
2. Look at the real page before changing anything. GitHub changes without notice, so the map may be old.
3. Change `integrations/browser-script/gitlayer.user.js` and raise `@version`.
4. Follow the list at the end of the map. At least 1280 and 390 px, in both themes.
5. Correct the map with what you learned, and the script's README if what the user sees changed.

The script is view only and must look like part of GitHub. The other limits are in `.claude/rules/integrations.md`.

For what appears only when signed in, ask the owner for a screenshot or for permission to use their browser. In a signed-in session, look but do not press anything that changes or deletes.
