# codegrowth

AI coding agents make it easy to add code and easy to miss how fast it piles up: duplicated helpers, dead files, unused dependencies, oversized tests. **codegrowth** makes that growth visible and nudges you to prune it.

- **Snapshot**: code size over git history (per release, week or month), split into source, tests, docs, config/data and dependency count. Any language, no checkout needed. Vendored, generated, lock and binary files are skipped.
- **README block**: a compact summary, table and light/dark sparkline between `<!-- codegrowth:start -->` and `<!-- codegrowth:end -->`. Re-running replaces it.
- **Growth alerts**: flags spikes, growth well above your usual pace, tests outgrowing source, one directory taking most of the new lines, and bursts of new dependencies.
- **Prune suggestions** ("tree shake"): duplicate files and copy-pasted blocks, files nothing imports, dependencies nothing imports, and the biggest recent additions, plus which dedicated tools (knip, depcheck, ts-prune, vulture, deadcode, jscpd) fit your stack. It only suggests; nothing is deleted unless you ask.
- **Session hook**: in Claude Code, warns when a session has added more than N lines, with a one-line summary.

It is a Claude Code plugin and a plain Node CLI (Node 20+, no dependencies), so it also runs in CI.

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

## License

MIT
