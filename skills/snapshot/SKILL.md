---
description: Show how this repository's code size grew over git history (source, tests, docs, config, dependencies) and flag growth that outpaces its baseline. Use when the user asks about codebase growth, bloat, code size trends, whether AI coding is growing the repo too fast, or wants the codegrowth README block added or refreshed.
argument-hint: "[readme] [--by ago|day|tag|week|month|commit] [--points N] [--file README.md]"
allowed-tools: Bash(node:*)
---

# codegrowth snapshot

The CLI ships with this plugin. Run it with Node from the repository root:

```sh
node "${CLAUDE_PLUGIN_ROOT}/cli/codegrowth.js" <command> [options]
```

Arguments from the user: `$ARGUMENTS`

## Steps

1. Run `snapshot` with any `--by` / `--points` options the user gave. It reads git history only (no checkout) and prints a table of lines per category at up to 8 points.
2. Run `check --json` with the same options to get growth alerts.
3. Report back briefly:
   - one line with the current size and the change over the window
   - which category grew fastest (for example, tests growing much faster than source)
   - each alert in plain words, naming the directory or files involved
   - if there are alerts, suggest `/codegrowth:prune` to look for what to cut
4. If the arguments include `readme`, or the user asked for the README block, run `readme` (pass `--file <path>` if they named a markdown file, `--no-svg` if they don't want images). It writes a short block between `<!-- codegrowth:start -->` and `<!-- codegrowth:end -->`, and a light/dark growth chart (SVG) in `.codegrowth/`. Show the user the block and list the files it changed. Do not commit unless the user asks.

## Notes

- Thresholds, ignored paths and category overrides live in `.codegrowth.json`. Run `init` to create one if the user wants to tune them, and `config` to print the effective settings.
- Vendored code, build output, lock files, minified bundles, binaries and generated files are skipped automatically.
- If the command fails because the directory is not a git repository or has no commits, say so plainly; don't retry.
