# Contributing to codegrowth

Thanks for helping. Bug reports, false positives from `prune`, and repos where the numbers look wrong are all very welcome.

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

Tests build throwaway git repos with dated commits (`test/fixture.js`), so you can script any history you need. Please add a test with every fix or feature.

## Guidelines

- Keep the CLI dependency-free and fast. It should finish in about a second on a medium-sized repo.
- `prune` suggests only. Never add anything that deletes or edits a user's files without an explicit command.
- Hooks must never block or break a Claude Code session. Swallow errors and exit 0.
- Keep pull requests small and focused, and add a line to `CHANGELOG.md` under Unreleased.
- Make sure CI passes on macOS, Linux and Windows. Watch out for paths (`/` vs `\`) and line endings.

By contributing, you agree that your contributions are licensed under the MIT License.

## Releasing

1. Move the `## [Unreleased]` entries into a new `## [x.y.z] - YYYY-MM-DD` section in `CHANGELOG.md`.
2. Set the same version in `package.json` and `.claude-plugin/plugin.json`, and merge that to `main`.
3. Tag and push: `git tag vx.y.z && git push origin vx.y.z`.

The Release workflow runs the tests, checks that the tag matches both manifests and has a changelog section, and publishes a GitHub release with that section as the notes. Users on the marketplace get the new version once `plugin.json` changes.
