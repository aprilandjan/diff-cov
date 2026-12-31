# @diff-cov/cli

Diff-scoped quality gates for tests and lint.

Read the reports your checks already produce and report only the results that cover
the lines a change adds or modifies. Historical problems outside the diff do not
block.

## Install

```bash
pnpm add -D @diff-cov/cli

# the checker you use, for `diff-cov run`
pnpm add -D oxlint
# or
pnpm add -D eslint
# or
pnpm add -D stylelint
```

The CLI includes every report parser. It does not install `oxlint`, `eslint` or
`stylelint` themselves. Requires Node.js 20 or newer.

## Lint: input mode

`lint` reads a report and never runs a linter. The schema is detected from the
content, so there is no format flag.

```bash
pnpm exec eslint . --format json > eslint.json || true
pnpm exec diff-cov lint --report-file eslint.json --base stable --fail-on error

pnpm exec stylelint "**/*.css" --formatter json --output-file stylelint.json || true
pnpm exec diff-cov lint --report-file stylelint.json --base stable --fail-on error

pnpm exec oxlint . --format sarif > oxlint.sarif || true
pnpm exec diff-cov lint --report-file oxlint.sarif --base stable --fail-on error
```

The oxlint preset needs oxlint 1.63 or newer for SARIF output.

`--report-file -` reads stdin. A missing, empty, invalid or undetectable report exits
`2` and lists the accepted report shapes.

## Lint: run presets

```bash
# local: everything since trunk, including uncommitted work
pnpm exec diff-cov run oxlint --base stable --scope worktree --fail-on error

# ESLint or Stylelint
pnpm exec diff-cov run eslint --base stable --scope worktree --fail-on error
pnpm exec diff-cov run stylelint --base stable --scope worktree --fail-on error
```

Presets build `eslint ... --format json`, `stylelint ... --formatter json
--allow-empty-input`, or `oxlint ... --format sarif`. They resolve
`node_modules/.bin/<tool>` from the child cwd, then the repository root, then `PATH`,
and never use `npx -y`.

Pre-commit with lint-staged:

```json
{
  "lint-staged": {
    "*.{ts,tsx}": "diff-cov run eslint --scope staged --fail-on error",
    "*.{css,scss}": "diff-cov run stylelint --scope staged --fail-on error"
  }
}
```

`--scope staged` compares `HEAD` with the index and ignores unstaged edits.
lint-staged appends staged paths, which DiffCov forwards to the linter.

Pre-push:

```sh
# .husky/pre-push
pnpm exec diff-cov run oxlint --base stable --fail-on error
```

The linter scans the whole project by default; only findings whose range intersects
a changed line are reported. `--severity` controls the report (`warning` by default),
`--fail-on` controls the exit code (`error` by default; `warning` and `none` are
also valid).

Presets also compare aggregate rules (`max-lines`, `complexity`, cognitive
complexity, and similar file- or function-scoped rules) by metric against the base
version. New or worsened violations are reported with a delta; unchanged or
improved ones are suppressed. Use `--no-worsen-only` to disable this, or set
`worsenOnly` in `diff-cov.config.*`. See the
[lint guide](https://github.com/aprilandjan/diff-cov/blob/main/docs/lint.md#worsen-only-aggregate-rules).

## Run a custom command

```bash
pnpm exec diff-cov run --scope staged --fail-on error -- pnpm --silent run lint:report
```

Everything after `--` is spawned without a shell. `--report-stream
stdout|stderr|auto` selects the report stream (`auto` tries stdout, then stderr).
`--report-file <path>` reads a file the command writes. The schema is detected from
the content, and a non-zero command exit is ignored when the report is valid.

Defaults for presets: `base=stable`, `scope=worktree`. Use `--base target` to read
the PR/MR target branch from common CI environment variables (GitHub Actions,
GitLab, Jenkins, CODING, Bitbucket, Azure Pipelines); locally it falls back to
`stable` with a warning. `lint` and `run` also honor `base` from
`diff-cov.config.*` or `package.json#diffCov` when `--base` is omitted.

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
Coverage rejects `--scope staged`.

## CI

Input mode is the primary CI path because it supports sharding and existing report
jobs:

```yaml
- run: pnpm exec eslint . --format json --output-file eslint.json || true
- run: >-
    pnpm exec diff-cov lint --report-file eslint.json
    --base "${{ github.event.pull_request.base.sha }}"
    --scope committed
    --fail-on error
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
