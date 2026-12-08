---
description: Find what could be cut from this codebase ("tree shake"): duplicate files and copy-pasted blocks, files nothing imports, dependencies nothing imports, and the biggest recent additions. Suggests only. Use when the user asks to prune, slim down, de-bloat or clean up the repo, find dead code or unused dependencies, or after codegrowth warns that code grew fast.
argument-hint: "[--limit N] [--by ago|day|tag|week|month|commit]"
allowed-tools: Bash(node:*)
---

# codegrowth prune

The CLI ships with this plugin. Run it from the repository root:

```sh
node "${CLAUDE_PLUGIN_ROOT}/cli/codegrowth.js" prune --json $ARGUMENTS
```

**Never delete, move or edit files in this skill unless the user explicitly asks for a specific change.** The output is a list of candidates, and the heuristics have false positives.

## Steps

1. Run `prune --json`. It reads the working tree (uncommitted files included) and returns:
   - `biggestAdditions`: files that grew most over the snapshot window (`since` names the start)
   - `duplicateFiles`: identical files, with `wasted` lines
   - `duplicateBlocks`: copy-pasted runs of code with file and line ranges
   - `unreferencedFiles`: JS/TS/Python source files nothing seems to import
   - `unusedDependencies`: declared npm/Python dependencies nothing seems to import
   - `tools`: dedicated analyzers that fit this stack and whether they're installed
2. For each tool with `installed: true`, run its `command` and fold its findings in. These are read-only analyzers. If a tool isn't installed, don't install it; mention its `install` command once at the end.
3. Before you call something dead, check it: search for the file name, export or package name (dynamic imports, config files, scripts, framework conventions such as routes or plugins). Drop anything you find a use for. When there are more than about five candidates, hand the list to the `codegrowth:prune-checker` agent instead, so the searching happens in its own context, and use its verdicts.
4. Report a short, prioritized list, biggest likely savings first. For each item give the path or package, about how many lines it would save, why it looks removable, and how confident you are. Group copy-pasted blocks that share a helper you could extract.
5. End by offering concrete next steps the user can pick from, such as "remove these 3 files", "extract the duplicated retry logic into one helper" or "drop these 2 dependencies". Wait for their choice before changing anything.
