---
'@diff-cov/core': minor
'@diff-cov/cli': minor
---

Add `--base target` to resolve the CI PR/MR target branch automatically.

- `detectCiTargetBranch` reads `GITHUB_BASE_REF`, GitLab, Jenkins, CODING,
  Bitbucket and Azure Pipelines target branch variables, stripping optional
  `refs/heads/` or `refs/remotes/` prefixes.
- `resolveBase(..., 'target')` prefers `origin/<branch>`, then a unique remote ref,
  then a remote-prefixed ref, then a local branch. A missing target branch exits `2`
  with a `git fetch` hint; locally it falls back to `stable` with a warning.
  Shallow clones work when the target ref and merge-base are present.
- `diff-cov lint` and `diff-cov run` now honor `base` from `diff-cov.config.*` or
  `package.json#diffCov` when `--base` is omitted (CLI flag, then config, then
  `stable`). The target fallback warning appears in text output, JSON
  `summary.warning`, and GitHub annotation stderr.
