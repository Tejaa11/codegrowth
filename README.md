# codegrowth

[![CI](https://github.com/nolawi/codegrowth/actions/workflows/ci.yml/badge.svg)](https://github.com/nolawi/codegrowth/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)
[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-d97757.svg)](#install)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)

**See how fast your codebase is growing, and get suggestions for what to prune.**

<a href="https://nolawi.github.io/codegrowth/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.svg"><img alt="Line chart of source, tests and docs + config over 10 weeks: steady growth, a spike during two agent-heavy weeks, then a drop after pruning" src="docs/hero-light.svg" width="720"></picture></a>

<sub>A repo through steady growth, two agent-heavy weeks and a cleanup, measured by codegrowth. This is the same chart it adds to your README. [See the live demo →](https://nolawi.github.io/codegrowth/)</sub>

## Why

Coding agents make it easy to add code. They also make it easy to miss how fast it piles up. Each session adds another helper that almost duplicates one you have, a test file that re-tests the same path, a dependency for something the standard library already does, and files that nothing imports anymore. Every change looks fine in review, but a few weeks later the repo is twice the size and nobody decided that.

codegrowth makes that growth visible and gives you a short list of things to cut:

- you see it in your README, on every PR, and at the end of a Claude Code session, not months later
- it measures what you actually maintain (source, tests, docs, config) and leaves out lock files, vendored code and generated output
- it suggests only, and never deletes anything on its own

## What it does

- **Snapshot**: code size over git history (now, 1 week ago, 1 month ago and so on, or per release), split into source, tests, docs, config/data and dependency count. Any language, no checkout needed. Vendored, generated, lock and binary files are skipped.
- **README block**: a compact summary, table and light/dark sparkline between `<!-- codegrowth:start -->` and `<!-- codegrowth:end -->`. Re-running replaces it.
- **Growth alerts**: flags spikes, growth well above your usual pace, tests outgrowing source, one directory taking most of the new lines, and bursts of new dependencies.
- **Prune suggestions** ("tree shake"): duplicate files and copy-pasted blocks, files nothing imports, dependencies nothing imports, and the biggest recent additions, plus which dedicated tools (knip, depcheck, ts-prune, vulture, deadcode, jscpd) fit your stack. It only suggests; nothing is deleted unless you ask.
- **Session hook**: in Claude Code, warns when a session has added more than N lines, with a one-line summary.

It is a Claude Code plugin and a plain Node CLI (Node 20+, no dependencies), so it also runs in CI.

**[See the live demo →](https://nolawi.github.io/codegrowth/)** It runs codegrowth on a small repo through steady growth, two agent-heavy weeks and a cleanup, and shows the real alerts and prune suggestions.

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

This repo's own block is at the [bottom of this README](#this-repo).

## Install

In Claude Code:

```
/plugin install codegrowth --marketplace nolawi/codegrowth
```

On older Claude Code versions, run `/plugin marketplace add nolawi/codegrowth`, then `/plugin install codegrowth@codegrowth`.

Then ask Claude about your codebase's growth, or run:

- `/codegrowth:snapshot` to see size over time and alerts (add `readme` to write the README block)
- `/codegrowth:prune` to get a prioritized list of what could be cut. With many candidates it hands them to the `codegrowth:prune-checker` agent, which searches the repo for each one in its own context and marks it remove, keep or unsure.

The session warning is on by default at 500 lines. To change the limit or turn the warning off for all your projects, run `/plugin configure codegrowth@codegrowth` (or use `/config`). A repo can set its own limit in `.codegrowth.json`; the plugin option wins when both are set.

### What's in the plugin

| Part | What it does |
|:--|:--|
| `/codegrowth:snapshot` skill | Size over time, alerts, and the README block |
| `/codegrowth:prune` skill | What could be cut, suggest-only |
| `prune-checker` agent | Read-only check of each prune candidate |
| Session hooks | `SessionStart` records a baseline, `Stop` warns past the limit, `SessionEnd` sums up. They read files and git only, print nothing at start, and never block a session |
| Options | `session_max_lines`, `session_warnings` |

It makes no network calls and sends nothing anywhere.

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

`--by` and `--points N` choose the history points. By default codegrowth uses releases when there are at least 4 tags. Otherwise it shows the code as it stood at relative moments: now, 1 day, 3 days, 1 week, 2 weeks, 1 month, 3 months, 6 months and 1 year ago, plus the first commit, keeping up to `--points` of them. Moments with no commits in between fold into one row. A repo made today falls back to evenly spaced commits.

| `--by` | Points |
|:--|:--|
| `auto` | the default described above |
| `ago` | now, 1 week ago, 1 month ago, ... |
| `day` | the last commit of each recent day that has commits |
| `tag` | releases (semver order) |
| `week`, `month` | calendar weeks or months |
| `commit` | evenly spaced commits |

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
**Code size:** 4.7k lines (+603% since 3 hours ago) · source 2.7k · tests 1.1k

<picture><source media="(prefers-color-scheme: dark)" srcset=".codegrowth/growth-dark.svg"><img alt="Code size over time by category" src=".codegrowth/growth-light.svg" width="720"></picture>

| When | Source | Tests | Docs | Total |
|:--|--:|--:|--:|--:|
| 2 hours ago ddb7075 | 1.9k | 950 | 253 | 3.4k (+15%) |
| 1 hour ago be13bfd | 1.9k | 950 | 351 | 3.6k (+5.6%) |
| 1 hour ago 186eced | 2.5k | 1k | 453 | 4.4k (+24%) |
| 4 min ago | 2.6k | 1.1k | 471 | 4.6k (+4%) |
| now | 2.7k | 1.1k | 481 | 4.7k (+2.8%) |
<!-- codegrowth:end -->

## Contributing

Issues and pull requests are welcome, especially reports of `prune` false positives. See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and the [changelog](CHANGELOG.md).

## License

MIT
