# Contributing

Bug reports are very welcome, above all when a file was lost or changed. Say which commands you ran, your Git and Node.js versions and your system. Security problems go [in private](SECURITY.md).

## Set up

```powershell
git clone https://github.com/rabrunos/GitLayer.git
cd GitLayer
npm ci
$env:PATH = "$PWD\bin;$env:PATH"      # git layer from this folder, in this terminal

git layer on tests                    # the tests appear in tests/
npm test                              # or: npm test -- "part of a test's name"
npm run check                         # types
```

## Where things are

| Branch | Folder | What |
| --- | --- | --- |
| `main` | `src/`, `bin/` | GitLayer itself |
| `main` | `integrations/` | Browser script and VS Code extension |
| `main` | `docs/` | Documentation for users |
| `main` | `.github/` | Tests on GitHub, Dependabot, forms |
| `layer/tests` | `tests/` | Tests and their runner |
| `layer/benchmarks` | `benchmarks/` | Speed measurements. They also need `layer/tests` |
| `layer/ai` | `AGENTS.md`, `.claude/` | Instructions, rules, skills and agents for AI assistants |

A change in behaviour usually touches two branches: the code in `main` and its test in `layer/tests`. Commit to each one:

```powershell
git commit -am 'fix: ...'
git layer add tests tests
git layer commit tests -m 'test: ...'
```

## Send a change

1. For anything bigger than a fix, open an issue first, so that nobody works for nothing.
2. Fork the repository. To change a layer too, uncheck **Copy the `main` branch only**.
3. Open the pull request to the branch the files belong to: `main` for code, `layer/tests` for a test. When both change, open two and link one in the other.

GitHub runs the types and the published tests on every pull request to `main`, after a maintainer allows it.

The project uses the [MIT license](LICENSE), and so does what you send.

## What to keep in mind

- GitLayer uses Git and does not replace it. Something Git already does does not become a GitLayer feature.
- No runtime dependencies.
- Tests create their own disposable repositories. Never try a change on a repository you care about.
- Everything in the repository is in English.
