# codegrowth

[![CI](https://github.com/nolawi/codegrowth/actions/workflows/ci.yml/badge.svg)](https://github.com/nolawi/codegrowth/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)
[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-d97757.svg)](#install)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)

**See how fast your codebase is growing, and what you could cut.**

<a href="https://nolawi.github.io/codegrowth/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.svg"><img alt="Line chart of source, tests and docs + config over 10 weeks: steady growth, a spike during two agent-heavy weeks, then a drop after pruning" src="docs/hero-light.svg" width="720"></picture></a>

<sub>Ten weeks of a small repo: steady growth, two agent-heavy weeks, then a cleanup. This is the chart codegrowth adds to your README. [Live demo →](https://nolawi.github.io/codegrowth/)</sub>

## Quick start

In Claude Code:

```
/plugin marketplace add nolawi/codegrowth
/plugin install codegrowth@codegrowth
```

Then ask Claude "is this repo growing too fast?", or run `/codegrowth:snapshot` and `/codegrowth:prune`.

Without Claude Code, clone the repo and run `node cli/codegrowth.js snapshot` inside any git repository. You need Node 20 or newer, and nothing else.

## Why

Coding agents make adding code cheap. That's the point, but it also makes it easy to miss how fast code piles up. One session adds a helper that nearly duplicates one you already have. Another adds a test file that covers the same path twice, a dependency for something the standard library does, or a module that nothing imports anymore. Each change looks fine in review. A few weeks later the repo is twice the size, and nobody decided that.

codegrowth shows you that growth while it's still easy to undo:

- **Where you already look.** In your README, on every pull request, and at the end of a Claude Code session.
- **What you actually maintain.** Source, tests, docs and config, counted separately. Lock files, vendored code and generated output are left out.
- **Suggestions, never deletions.** It tells you what looks removable and why. You decide.

## What you get

| | |
|:--|:--|
| **Snapshot** | Lines of source, tests, docs and config, plus dependency count, at points in your git history: now, 1 week ago, 1 month ago and so on, or per release. Any language. Reads git objects directly, so nothing is checked out. |
| **README block** | A summary line, a light/dark chart and a short table between `<!-- codegrowth:start -->` and `<!-- codegrowth:end -->`. Re-running replaces it. |
| **Growth alerts** | A sudden jump, growth well above your usual pace, tests outgrowing source, one directory taking most of the new lines, or a burst of new dependencies. |
| **Prune suggestions** | Duplicate files, copy-pasted blocks, files nothing imports, dependencies nothing imports, and the biggest recent additions. It also tells you which dedicated tools (knip, depcheck, ts-prune, vulture, deadcode, jscpd) fit your stack. |
| **Session warning** | In Claude Code, a one-line heads-up when a session has added more than 500 lines (you can change the limit). |
| **GitHub Action** | Keeps the README block fresh and comments on pull requests that add a lot of code. |

## Example output

<img src="docs/demo.gif" alt="codegrowth snapshot, check and prune on a repo after two agent-heavy weeks: alerts for a 60% jump, duplicate files, copy-pasted blocks and six unused dependencies" width="720">

On [expressjs/express](https://github.com/expressjs/express) (216 files, 8 releases, about 0.2 s):

```
$ codegrowth snapshot
point          source  tests  docs  config  total  deps
-------------  ------  -----  ----  ------  -----  ----
v5.0.0-beta.3      5k    16k  4.9k     796    27k    49
v5.0.0             5k    16k  5.1k     776    27k    48
v5.0.1             5k    16k  5.1k     776    27k    48
v5.1.0             5k    16k  5.2k     859    27k    43
v5.2.0             5k    16k  4.3k     882    27k    44
v5.2.1             5k    16k  4.3k     882    27k    44
v5.3.0             5k    17k  4.3k     932    27k    44
HEAD               5k    17k  4.3k     932    27k    44

27k lines in 216 files, +1.7% since v5.0.0-beta.3 (by tag)

$ codegrowth check --by commit
! Tests grew +91% since 2014-08-07 while source grew -15%. Look for duplicated or oversized tests.

$ codegrowth prune
Duplicated blocks
     31 lines  test/express.json.js:515-545  ~  test/express.text.js:372-402
     31 lines  test/express.json.js:515-545  ~  test/express.urlencoded.js:618-648
     26 lines  test/express.json.js:376-401  ~  test/express.urlencoded.js:507-532
...
```

At the end of a Claude Code session that went over the limit:

> codegrowth: this session grew the code by +700 lines (source +700) across 1 file, over the 500-line limit. Biggest: lib/bloat.js (+700). Consider /codegrowth:prune before adding more.

This repo's own block is at the [bottom of this page](#this-repo).

## The Claude Code plugin

| Part | What it does |
|:--|:--|
| `/codegrowth:snapshot` | Size over time and alerts. Add `readme` to write the README block. |
| `/codegrowth:prune` | A prioritized list of what could be cut. Suggest-only. |
| `prune-checker` agent | Checks each prune candidate against the rest of the repo and marks it remove, keep or unsure. The prune skill hands it long lists so the searching stays out of your conversation. |
| Session hooks | `SessionStart` records a baseline, `Stop` warns once you pass the limit, `SessionEnd` sums up. They only read files and git, print nothing at startup, and never block a session. |
| Options | **Session line limit**, **Session warnings** and **Repos to skip** (folders where the hooks stay quiet). Set them with `/plugin configure codegrowth@codegrowth` or in `/config`. A repo can also set a limit in `.codegrowth.json`; the plugin option wins. `CODEGROWTH_DISABLE=1` in the environment turns the hooks off everywhere. |

The plugin makes no network calls and sends nothing anywhere.

## CLI

Run these from the root of a git repository:

```sh
node cli/codegrowth.js snapshot            # lines per category over history
node cli/codegrowth.js snapshot --json     # the same, as JSON
node cli/codegrowth.js check               # growth alerts (--fail exits 1 if any fire)
node cli/codegrowth.js prune               # what could be cut (never deletes anything)
node cli/codegrowth.js readme              # write or refresh the README block
node cli/codegrowth.js readme --check      # exit 1 if the block is out of date
node cli/codegrowth.js init                # write a starter .codegrowth.json
```

### Choosing history points

By default codegrowth uses your releases if you have at least 4 tags. Otherwise it shows the code as it stood now, 1 day, 3 days, 1 week, 2 weeks, 1 month, 3 months, 6 months and 1 year ago, plus the first commit, up to `--points` rows (8 by default). If nothing changed between two of those moments, they share one row. A repo created today uses evenly spaced commits instead.

| `--by` | Points |
|:--|:--|
| `auto` | The default described above |
| `ago` | Now, 1 week ago, 1 month ago, ... |
| `day` | The last commit of each recent day that has commits |
| `tag` | Releases, in version order (prereleases are skipped when there are enough stable ones) |
| `week`, `month` | Calendar weeks or months |
| `commit` | Evenly spaced commits |

## Configuration

Put a `.codegrowth.json` in the repo root. Every key is optional:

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
  "session": { "enabled": true, "maxLines": 500, "maxPct": 0 }
}
```

`readme.sparkline` turns the chart on or off. `session.maxPct` also warns when a session grows the code by more than that percentage of the codebase, if that is lower than `maxLines`. For example, 2 means 2%. It is off at 0. To turn off one alert, list its id in `alerts.disable`, for example `"disable": ["tests-outpace-source"]`. The ids are `growth-spike`, `above-baseline`, `tests-outpace-source`, `concentrated-growth` and `deps-jump`, and `check --json` prints them.

## GitHub Action

Refresh the README block every week, and comment on pull requests that add a lot of code:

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

`fetch-depth: 0` matters. A shallow checkout has no history to measure.

## How lines are counted

codegrowth reads each file straight from git (`git ls-tree` and `git cat-file`), so it never checks anything out or touches your working tree. It skips binary files, files over 1 MB, files marked `@generated` or `DO NOT EDIT`, lock files, and common vendored and build directories. Its own README block isn't counted, so writing the block doesn't change the numbers.

## Contributing

Issues and pull requests are welcome, and reports of `prune` flagging something that is actually used are especially useful. Look for [good first issues](https://github.com/nolawi/codegrowth/labels/good%20first%20issue), and see [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and the [changelog](CHANGELOG.md).

## This repo

codegrowth measuring itself, refreshed by its own GitHub Action:

<!-- codegrowth:start -->` and `<!-- codegrowth:end -->

## License

MIT

<!-- codegrowth:start -->
**Code size:** 4.9k lines (+630% since 6 h 8 min ago) · source 2.7k · tests 1.2k

<picture><source media="(prefers-color-scheme: dark)" srcset=".codegrowth/growth-dark.svg"><img alt="Code size over time by category" src=".codegrowth/growth-light.svg" width="720"></picture>

| When | Source | Tests | Docs | Total |
|:--|--:|--:|--:|--:|
| 4 h 55 min ago | 2.4k | 977 | 353 | 4.2k (+22%) |
| 3 h 36 min ago | 2.5k | 1.1k | 463 | 4.5k (+8.3%) |
| 3 h 33 min ago | 2.7k | 1.1k | 481 | 4.7k (+5.4%) |
| 25 min ago | 2.7k | 1.1k | 527 | 4.9k (+2.8%) |
| now | 2.7k | 1.2k | 529 | 4.9k (+1%) |
<!-- codegrowth:end -->
