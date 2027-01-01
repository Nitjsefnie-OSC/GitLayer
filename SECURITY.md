# Security

**Report a security problem in private:** open the [Security tab](https://github.com/rabrunos/GitLayer/security/advisories/new) and fill in the form. Please do not open an issue for it.

Fixes go to `main` and to the next release; older releases do not receive them. One person maintains this project, so an answer can take some days.

What counts, for example:

- turning a layer on or off runs a command that came from the repository;
- GitLayer writes or deletes something outside the project's folder;
- the browser script sends anything to an address other than `github.com`, or changes something there.

Losing a file in ordinary use is serious too, but it is not a secret: open an [issue](https://github.com/rabrunos/GitLayer/issues/new/choose).

## Layers from other people

Turning on a layer puts its files in your project, as switching to a branch does. If your tools run files they find there, such as scripts, hooks or instructions for AI agents, read the layer first, on its page on GitHub or with `git log -p origin/layer/<name>`.
