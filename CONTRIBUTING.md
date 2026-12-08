# Contributing to codegrowth

Thanks for taking a look. codegrowth is small on purpose, so most changes are a few lines plus a test, and you don't need to know the whole codebase to help.

Good places to start:

- Issues labelled [good first issue](https://github.com/nolawi/codegrowth/labels/good%20first%20issue). Each one says which file to change and how to test it.
- A `prune` suggestion that was wrong on your repo. These are the most useful reports we get.
- A repo where the numbers look off. Tell us what you expected.

## Reporting a problem

Open an [issue](https://github.com/nolawi/codegrowth/issues/new/choose) and include:

- the command you ran and its output (`--json` output is most useful)
- your OS, Node version (`node --version`) and git version (`git --version`)
- if you can, a public repo where it happens

For a false positive in `prune`, say which file or dependency was flagged and how it is actually used.

## Development

You need Node 20 or newer and git. There are no dependencies to install.

```sh
git clone https://github.com/nolawi/codegrowth
cd codegrowth
npm test                                  # all tests
node --test test/prune.test.js            # one file
node cli/codegrowth.js snapshot           # run the CLI on this repo
```

To try the plugin in Claude Code from your checkout:

```sh
claude --plugin-dir .            # load this checkout for one session; /reload-plugins after edits
claude plugin validate . --strict   # what CI runs
```

`evals/` holds a few `claude plugin eval` cases that check Claude picks the right skill. They call the model with your own credentials, so CI doesn't run them; run `claude plugin eval . --runs 3` before changing a skill's description.

### Where things live

| Path | What it does |
| --- | --- |
| `cli/codegrowth.js` | Entry point; hands off to `src/cli.js` |
| `src/snapshot.js` | Picks history points (`--by`) and measures each one |
| `src/classify.js`, `src/glob.js` | Sorts files into source, tests, docs and config |
| `src/deps.js` | Counts dependencies in package.json, go.mod, Cargo.toml and friends |
| `src/alerts.js` | Growth alerts (spikes, faster than usual, tests falling behind) |
| `src/prune.js` | Suggestions for what could be cut |
| `src/readme.js`, `src/sparkline.js` | The README block and its SVG chart |
| `src/session.js` | What the Claude Code hooks track per session |
| `src/diff.js` | Growth between two commits, used by the GitHub Action |
| `skills/`, `agents/`, `hooks/` | The Claude Code plugin |
| `action.yml` | The GitHub Action |
| `scripts/` | Demo page, demo repo and release notes builders |

Tests build throwaway git repos with dated commits (`test/fixture.js`), so you can script any history you need. Please add a test with every fix or feature.

## Guidelines

- Keep the CLI dependency-free and fast. It should finish in about a second on a medium-sized repo.
- `prune` suggests only. Never add anything that deletes or edits a user's files without an explicit command.
- Hooks must never block or break a Claude Code session. Swallow errors and exit 0.
- Keep pull requests small and focused. One fix or feature per PR is easiest to review. Add a line to `CHANGELOG.md` under Unreleased.
- Make sure CI passes on macOS, Linux and Windows. Watch out for paths (`/` vs `\`) and line endings.

By contributing, you agree that your contributions are licensed under the MIT License.

## Releasing

1. Move the `## [Unreleased]` entries into a new `## [x.y.z] - YYYY-MM-DD` section in `CHANGELOG.md`.
2. Set the same version in `package.json` and `.claude-plugin/plugin.json`, and merge that to `main`.
3. Tag and push: `git tag vx.y.z && git push origin vx.y.z`.

The Release workflow runs the tests, checks that the tag matches both manifests and has a changelog section, and publishes a GitHub release with that section as the notes. Users on the marketplace get the new version once `plugin.json` changes.
