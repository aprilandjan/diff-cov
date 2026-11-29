# @diff-cov/cli

Line coverage for the lines a git diff adds or modifies, built for the commit
and push workflow.

```bash
pnpm add -D @diff-cov/cli
pnpm exec diff-cov
```

The package installs a `diff-cov` binary. With no arguments it reads
`coverage/lcov.info`, uses the `auto` base, and applies a 90% threshold.

## Pre-push

Generate coverage with your test runner, then:

```bash
# .husky/pre-push
pnpm exec diff-cov
```

## Direct invocation

```bash
npx @diff-cov/cli
npx @diff-cov/cli --base stable
npx @diff-cov/cli --base origin/main
npx @diff-cov/cli --base auto --threshold 90
```

## Diff-scoped lint

```bash
diff-cov oxlint --base stable --scope worktree --fail-on error
diff-cov eslint --base stable --scope worktree --fail-on error
```

The linter scans the whole project; only findings whose range intersects a
changed line are reported. `--severity` controls the report (`warning` by
default), `--fail-on` controls the exit code (`error` by default, or `warning` /
`none`). `--base all` skips the diff filter and still respects `--fail-on`.

`--input <path>` reads an existing SARIF (oxlint) or ESLint JSON report instead
of spawning the linter.

CI uses `--scope committed` with the pull request base SHA:

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- run: pnpm exec diff-cov oxlint \
    --base "${{ github.event.pull_request.base.sha }}" \
    --scope committed \
    --fail-on error \
    --github
```

## Base modes

- `--base auto` (default): the closest remote-tracking ancestor. This answers
  "what does the remote not have yet".
- `--base stable`: the closest stable trunk (`main`, `master`, `develop`,
  `release/*`). This answers "what did this branch change relative to trunk".
- `--base <ref>`: diff from `merge-base(ref, HEAD)`.

## Exit codes

| Code | Meaning                                                              |
| ---- | -------------------------------------------------------------------- |
| `0`  | Passed, or no measurable changed lines                               |
| `1`  | Below the threshold                                                  |
| `2`  | Configuration, usage, or git error                                   |
| `3`  | Coverage report missing, unreadable, or older than the changed files |

## Coverage report

The report is the source of truth. Only files present in the report are
measured; changed files absent from the report are skipped. Reports can be lcov
or Cobertura.

`--advisory` reports a threshold failure but exits `0`. Use it while rolling
out the gate; keep the blocking check in CI or pre-push.

See the main repository README for configuration and the metric definition.

MIT licensed.
