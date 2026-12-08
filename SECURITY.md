# Security policy

## Supported versions

Only the latest release receives fixes.

## Reporting a vulnerability

Please don't open a public issue. Use GitHub's [private vulnerability reporting](https://github.com/nolawi/codegrowth/security/advisories/new) instead. You'll hear back within a few days, and we'll credit you in the release notes unless you'd rather we didn't.

## What codegrowth does on your machine

- It runs `git` read-only commands (`log`, `ls-tree`, `cat-file`, `diff`, `ls-files`, `grep`) in the repository you point it at.
- `readme` writes only the markdown file you name (README.md by default) and `.codegrowth/*.svg`. `init` writes `.codegrowth.json`.
- The Claude Code hooks store a small JSON baseline per session in the plugin data directory (`$CLAUDE_PLUGIN_DATA`), or your temp folder outside Claude Code.
- It makes no network requests. `prune` checks whether tools such as knip or vulture are installed, but never runs or installs them.
- The GitHub Action posts PR comments, and in `readme` mode with `commit: true` pushes a commit, using the token you give it.
