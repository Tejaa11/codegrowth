# Evals

Checks that Claude reaches for the right codegrowth skill, and leaves it alone otherwise. Run from the repo root:

```sh
claude plugin eval . --runs 3
```

These call the model with your Claude Code credentials, so they count toward your usage. The graders are free (`tool_used` only, no judge model). Results go to `evals/results/`, which is git-ignored.
