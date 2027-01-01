---
paths:
  - "**/*.md"
  - "src/main.rs"
---

# Writing

- Everything in the repository is in English: code, messages, documentation and commits. Conversation with the owner is in Portuguese.
- Write for someone who knows Git a little and has never seen GitLayer. Short sentences, common words, an example before the explanation.
- Say what the user can do. Leave the mechanism to `docs/how-it-works.md`.
- Few documents. Before creating one, look for the page where the text belongs:

| Page | For |
| --- | --- |
| `README.md` | What it is, installation, commands |
| `CONTRIBUTING.md`, `SECURITY.md` | How to send a change, how to report in private |
| `docs/guide.md` | Daily use and what to do when something happens |
| `docs/how-it-works.md` | Design, for the curious and for contributors |
| `docs/limitations.md` | What can go wrong, most important first |
| `docs/roadmap.md` | What comes next |

- Claim only what was checked, and say on what. A number has its date and its conditions.
- A message on the screen says what happened, then the exact command to continue. No blame and no jargon.
- Commit messages: `feat:`, `fix:`, `docs:`, `test:` or `chore:`, then what changes for the user.
