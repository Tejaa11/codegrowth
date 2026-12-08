# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- The README chart is now a 720 x 220 line chart of source, tests and docs + config, with a legend, axis, end labels and the total, instead of a 32 px sparkline of the total.

### Added

- Release tests cover mismatched manifest versions and missing changelog sections (#40).

- `session.maxPct`: warn when a session grows the code by more than a percentage of the codebase, so small and large repos get a fitting limit.
- On an interactive terminal, the CLI shows a short "measuring 8 points..." line while it works, then erases it.
- Turn the session hooks off without a committed file: the **Repos to skip** plugin option, or `CODEGROWTH_DISABLE=1`.
- `alerts.disable` in `.codegrowth.json` turns off individual alerts by id.
- `snapshot` prints a one-line sparkline of the total (for example `▁▃▅▆▇█`) before the summary.
- Plugin options `session_max_lines` and `session_warnings` (set them in `/plugin configure` or `/config`).
- `prune-checker` agent that verifies prune candidates in its own context.
- `claude plugin eval` cases for skill triggering, and `claude plugin validate --strict` in CI.
- Clearer README, CONTRIBUTING and issue templates (bug reports ask where it happened and which version; false positives ask which check).

### Fixed

- Commit-mode labels no longer end in a commit SHA. Commits close together get finer labels like "4 h 50 min ago".

From trial runs on flask, commander.js, glow and fastify:

- Release points skip prereleases (`v6.0.0-alpha.3`) when there are at least 4 stable releases.
- `go.mod` dependency counts leave out `// indirect` (transitive) requires.
- Prune no longer flags `examples/`, `benchmarks/`, `tools/`, `.prettierrc.js`-style config files or `*.test-d.ts` type tests as unreferenced.
- Prune double-checks unused npm dependencies with `git grep`, so imports from build scripts and generated files count, and treats ESLint/Prettier/Stylelint plugins and configs as tooling.
- Duplicate-file detection ignores dotfiles such as copied `.gitignore`s.

## [0.1.0] - Unreleased

First release.

### Added

- `codegrowth snapshot`: code size over git history ("now, 1 week ago, 1 month ago", commit days, tags, weeks, months or evenly spaced commits), split into source, tests, docs and config/data, plus dependency counts. Reads git objects directly; no checkout.
- Skip rules for vendored code, build output, lock files, minified bundles, binaries and generated files; `.codegrowth.json` for ignores, category overrides and thresholds.
- `codegrowth readme`: a compact block between `<!-- codegrowth:start -->` and `<!-- codegrowth:end -->` with a light/dark SVG chart of source, tests and docs + config over time; `--check` for CI.
- `codegrowth check`: growth alerts (spikes, above-baseline growth, tests outpacing source, concentrated growth, dependency bursts).
- `codegrowth prune`: duplicate files and blocks, unreferenced files, unused dependencies, biggest additions, and pointers to knip, depcheck, ts-prune, vulture, deadcode and jscpd. Suggests only.
- `codegrowth diff`: growth between two commits, as a table, PR-comment markdown or JSON.
- Claude Code plugin: `/codegrowth:snapshot` and `/codegrowth:prune` skills, and a session hook that warns when a session adds more than N lines.
- GitHub Action: scheduled README refresh, PR growth comments and alert checks.
- CI on macOS, Linux and Windows with Node 20, 22 and 24.

[Unreleased]: https://github.com/nolawi/codegrowth/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/nolawi/codegrowth/releases/tag/v0.1.0
