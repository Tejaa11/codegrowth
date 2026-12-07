# codegrowth

AI coding agents make it easy to add code and easy to miss how fast it piles up: duplicated helpers, dead files, unused dependencies, oversized tests. **codegrowth** makes that growth visible and nudges you to prune it.

- **Snapshot**: code size over git history (per release, week or month), split into source, tests, docs, config/data and dependency count. Any language, no checkout needed. Vendored, generated, lock and binary files are skipped.
- **README block**: a compact summary, table and light/dark sparkline between `<!-- codegrowth:start -->` and `<!-- codegrowth:end -->`. Re-running replaces it.
- **Growth alerts**: flags spikes, growth well above your usual pace, tests outgrowing source, one directory taking most of the new lines, and bursts of new dependencies.
- **Prune suggestions** ("tree shake"): duplicate files and copy-pasted blocks, files nothing imports, dependencies nothing imports, and the biggest recent additions, plus which dedicated tools (knip, depcheck, ts-prune, vulture, deadcode, jscpd) fit your stack. It only suggests; nothing is deleted unless you ask.
- **Session hook**: in Claude Code, warns when a session has added more than N lines, with a one-line summary.

It is a Claude Code plugin and a plain Node CLI (Node 20+, no dependencies), so it also runs in CI.

**[See the live demo →](https://nolawi.github.io/codegrowth/)** It runs codegrowth on a small repo through steady growth, two agent-heavy weeks and a cleanup, and shows the real alerts and prune suggestions.

## Install

In Claude Code:

```
/plugin install codegrowth --marketplace nolawi/codegrowth
```

On older Claude Code versions, run `/plugin marketplace add nolawi/codegrowth`, then `/plugin install codegrowth@codegrowth`.

Then ask Claude about your codebase's growth, or run:

- `/codegrowth:snapshot` to see size over time and alerts (add `readme` to write the README block)
- `/codegrowth:prune` to get a prioritized list of what could be cut

## CLI

Run these from the root of a git repository:

```sh
node cli/codegrowth.js snapshot            # table of lines per category over history
node cli/codegrowth.js snapshot --json     # the same as JSON
node cli/codegrowth.js check               # growth alerts (--fail exits 1 when any fire)
node cli/codegrowth.js prune               # what could be cut (never deletes anything)
node cli/codegrowth.js readme              # write or refresh the README block
node cli/codegrowth.js readme --check      # exit 1 if the block is out of date
node cli/codegrowth.js init                # write a starter .codegrowth.json
```

`--by tag|week|month|commit` and `--points N` choose the history points. By default codegrowth uses releases when there are at least 4 tags, otherwise weeks or months, and evenly spaced commits for young repos.

## Configuration

`.codegrowth.json` in the repo root (all keys optional):

```json
{
  "points": 8,
  "by": "auto",
  "ignore": ["fixtures/", "*.snap"],
  "categories": { "tests": ["qa/**"], "source": [], "docs": [], "config": [] },
  "readme": { "file": "README.md", "sparkline": true, "rows": 5, "alerts": true },
  "alerts": {
    "maxGrowthPct": 25,
    "baselineFactor": 2,
    "testsVsSourceFactor": 1.5,
    "concentrationPct": 60,
    "minLines": 200,
    "minPct": 5,
    "maxNewDeps": 5
  },
  "session": { "enabled": true, "maxLines": 500 }
}
```

## How lines are counted

Lines are read straight from git objects at each point (`git ls-tree` and `git cat-file`), so nothing is checked out and the working tree is untouched. Binary files, files over 1 MB, and files marked `@generated` or `DO NOT EDIT` are skipped, as are common vendored and build directories and lock files. codegrowth's own README block is not counted, so writing it doesn't change the numbers.

## GitHub Action

Refresh the README block on a schedule, and comment on pull requests that add a lot of code:

```yaml
name: codegrowth
on:
  schedule: [{ cron: "0 6 * * 1" }]
  pull_request:
permissions:
  contents: write
  pull-requests: write
jobs:
  readme:
    if: github.event_name == 'schedule'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: nolawi/codegrowth@main
        with: { mode: readme, commit: true }
  pr:
    if: github.event_name == 'pull_request'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: nolawi/codegrowth@main
        with: { mode: pr, threshold: 300 }
```

| Input | Default | What it does |
|---|---|---|
| `mode` | `readme` | `readme` refreshes the block, `pr` comments on the pull request, `check` reports growth alerts |
| `commit` | `false` | `readme` mode: commit and push the block when it changed |
| `file` | config | `readme` mode: markdown file to write |
| `threshold` | `300` | `pr` mode: comment once the PR adds at least this many lines (an existing comment is always updated) |
| `fail-on-threshold` | `false` | Fail the job when the PR is over the threshold (`pr`) or any alert fires (`check`) |

`fetch-depth: 0` matters: with a shallow checkout there is no history to measure.

## This repo

<!-- codegrowth:start -->
**Code size:** 3.3k lines (+395% since 2026-12-07 a1bd8da) · source 1.9k · tests 950

<picture><source media="(prefers-color-scheme: dark)" srcset=".codegrowth/growth-dark.svg"><img alt="Code size over time" src=".codegrowth/growth-light.svg" height="32"></picture>

| Date | Source | Tests | Docs | Total |
|:--|--:|--:|--:|--:|
| 2026-12-07 b02d0bc | 999 | 455 | 26 | 1.5k (+25%) |
| 2026-12-07 f65f839 | 1.1k | 539 | 26 | 1.7k (+14%) |
| 2026-12-07 3fa5d89 | 1.1k | 697 | 26 | 1.9k (+11%) |
| 2026-12-07 3f421d0 | 1.8k | 906 | 156 | 3k (+54%) |
| 2026-12-07 226c52d | 1.9k | 950 | 199 | 3.3k (+13%) |
<!-- codegrowth:end -->

## License

MIT
