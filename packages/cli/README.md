# @diff-cov/cli

Diff-scoped quality gates for tests and lint.

Run the checks you already use and report only the results that cover the lines a
change adds or modifies. Historical problems outside the diff do not block.

## Install

```bash
pnpm add -D @diff-cov/cli

# the checker you use
pnpm add -D oxlint
# or
pnpm add -D eslint
```

The CLI includes both lint adapters. It does not install `oxlint` or `eslint`
themselves. Requires Node.js 20 or newer.

## Lint gate

```bash
# local: everything since trunk, including uncommitted work
pnpm exec diff-cov oxlint --base stable --scope worktree --fail-on error

# ESLint
pnpm exec diff-cov eslint --base stable --scope worktree --fail-on error
```

Pre-push:

```sh
# .husky/pre-push
pnpm exec diff-cov oxlint --base stable --fail-on error
```

The linter scans the whole project; only findings whose range intersects a changed
line are reported. `--severity` controls the report (`warning` by default),
`--fail-on` controls the exit code (`error` by default; `warning` and `none` are
also valid). `--input` reads an existing SARIF or ESLint JSON report.

Defaults: `base=stable`, `scope=worktree`.

## Coverage gate

```bash
pnpm exec vitest run --coverage   # or: pnpm exec jest --coverage
pnpm exec diff-cov --threshold 90
```

Pre-push:

```sh
# .husky/pre-push
pnpm exec diff-cov
```

Reads lcov or Cobertura. Defaults: `base=auto`, `scope=committed`, threshold 90,
report `coverage/lcov.info`. Add `--scope worktree` to include uncommitted changes.

## CI

Use the pull request base SHA and `--scope committed`:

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

## Documentation

- [Coverage gate](https://github.com/aprilandjan/diff-cov/blob/main/docs/coverage.md)
- [Lint gate](https://github.com/aprilandjan/diff-cov/blob/main/docs/lint.md)
- [CI guide](https://github.com/aprilandjan/diff-cov/blob/main/docs/ci.md)
- [CLI reference](https://github.com/aprilandjan/diff-cov/blob/main/docs/cli.md)
- [Configuration](https://github.com/aprilandjan/diff-cov/blob/main/docs/configuration.md)
- [Troubleshooting](https://github.com/aprilandjan/diff-cov/blob/main/docs/troubleshooting.md)

MIT licensed.
