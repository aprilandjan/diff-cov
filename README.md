# DiffCov

Diff-scoped quality gates for the lines a change adds or modifies.

DiffCov reads the reports your existing checks already produce and reports only the
results that cover the change. Existing problems outside the diff do not block you.

## Two gates, one CLI

| Gate          | Command                                 | Reads                           | Fails when                                        |
| ------------- | --------------------------------------- | ------------------------------- | ------------------------------------------------- |
| Test coverage | `diff-cov`                              | lcov or Cobertura               | changed executable lines fall below the threshold |
| Lint          | `diff-cov lint --report-file <path\|->` | SARIF, ESLint or Stylelint JSON | a finding on a changed line meets `--fail-on`     |

`diff-cov run ...` optionally executes a linter preset or a command and feeds its
report into the same lint pipeline. Reading an existing report is the primary
contract; running the checker is a convenience.

The diff only scopes the report and the exit code. Linters still see the whole
project by default, so parsing, type information and cross-file rules keep working.

## Install

```bash
pnpm add -D @diff-cov/cli

# plus the checker you use, only for `diff-cov run`
pnpm add -D oxlint
# or
pnpm add -D eslint
# or
pnpm add -D stylelint
```

`@diff-cov/cli` includes every report parser. It does not install `oxlint`, `eslint`
or `stylelint` themselves. Requires Node.js 20 or newer.

## Quick start: lint

Input mode reads an existing report and detects its schema:

```bash
pnpm exec eslint . --format json > eslint.json || true
pnpm exec diff-cov lint --report-file eslint.json --base stable --fail-on error

pnpm exec stylelint "**/*.css" --formatter json --output-file stylelint.json || true
pnpm exec diff-cov lint --report-file stylelint.json --base stable --fail-on error

pnpm exec oxlint . --format sarif > oxlint.sarif || true
pnpm exec diff-cov lint --report-file oxlint.sarif --base stable --fail-on error
```

`oxlint --format sarif` requires oxlint 1.63 or newer.

`--report-file -` reads stdin. Missing, empty, invalid or undetectable reports exit
`2` and list the accepted shapes.

Run mode executes the linter for you:

```bash
# local: committed, staged, unstaged and untracked changes since trunk
pnpm exec diff-cov run oxlint --base stable --scope worktree --fail-on error

# ESLint or Stylelint instead of oxlint
pnpm exec diff-cov run eslint --base stable --scope worktree --fail-on error
pnpm exec diff-cov run stylelint --base stable --scope worktree --fail-on error

# CI: use the PR/MR target branch from GITHUB_BASE_REF, GitLab, Jenkins, etc.
pnpm exec diff-cov run oxlint --base target --scope committed --fail-on error
```

`--base target` resolves the target branch from common CI environment variables and
falls back to `stable` with a warning locally. The same mode works for coverage and
`diff-cov lint`.

Presets compare aggregate rules (`max-lines`, `complexity`, cognitive complexity,
and similar file- or function-scoped rules) by metric against the base instead of
by line intersection. New or worsened violations are reported with a delta;
unchanged or improved ones are suppressed. Use `--no-worsen-only` to disable it, or
set `worsenOnly` in `diff-cov.config.*`. See the [lint guide](docs/lint.md).

Pre-commit with lint-staged (`--scope staged` is index-only):

```json
{
  "lint-staged": {
    "*.{js,ts,tsx}": "diff-cov run eslint --scope staged --fail-on error",
    "*.{css,scss}": "diff-cov run stylelint --scope staged --fail-on error"
  }
}
```

Pre-push:

```sh
# .husky/pre-push
pnpm exec diff-cov run oxlint --base stable --fail-on error
```

`--severity` controls what is printed (default `warning`). `--fail-on` controls
the exit code (default `error`; `warning` and `none` are also valid). `--base all`
skips the diff filter but still respects `--fail-on`.

A linter's non-zero findings exit is not the gate: a valid report is filtered even
when the full repository has findings. A spawn failure, missing report or invalid
report exits `2`.

CI uses the pull request base SHA and `--scope committed`. See the
[CI guide](docs/ci.md).

## Quick start: coverage

```bash
# produce the report your coverage tool already knows how to write
pnpm exec vitest run --coverage
# or: pnpm exec jest --coverage

pnpm exec diff-cov --threshold 90
```

Pre-push:

```sh
# .husky/pre-push
pnpm exec diff-cov
```

With no arguments, coverage reads `coverage/lcov.info`, uses the `auto` base, and
applies a 90% threshold. `scope` defaults to `committed`; add `--scope worktree`
to include uncommitted changes. Coverage rejects `--scope staged`.

See the [coverage guide](docs/coverage.md).

## How "diff-scoped" works

- The base is the merge-base between your branch and the selected ref.
- The changed set is the head-side added and modified lines. Deleted lines and
  pure renames contribute nothing.
- A lint finding is reported when its source range intersects a changed line.
  Preset runs instead compare built-in aggregate rules (such as `max-lines` and
  `complexity`) by metric against the base, so only new or worsened violations are
  reported.
- A coverage line is counted when it is executable and changed.
- There is no baseline file and no suppression count: the diff is the baseline.

## Packages

| Package               | Purpose                                                                |
| --------------------- | ---------------------------------------------------------------------- |
| `@diff-cov/cli`       | `diff-cov` binary: coverage gate, `lint` input mode and `run` presets. |
| `@diff-cov/core`      | Git diff, changed-line index, coverage parsers and finding primitives. |
| `@diff-cov/oxlint`    | SARIF parser. Normalizes oxlint and other SARIF reports.               |
| `@diff-cov/eslint`    | ESLint JSON parser.                                                    |
| `@diff-cov/stylelint` | Stylelint JSON parser.                                                 |

The adapter packages only parse reports. Process execution lives in the CLI.

Legacy:

| Package            | Purpose                                                                    |
| ------------------ | -------------------------------------------------------------------------- |
| `@diff-cov/vitest` | Legacy Vitest 4 reporter. New projects should use the CLI coverage gate.   |
| `@diff-cov/jest`   | Legacy Jest 29/30 reporter. New projects should use the CLI coverage gate. |

## Documentation

- [Coverage gate](docs/coverage.md)
- [Lint gate](docs/lint.md)
- [CI guide](docs/ci.md)
- [CLI reference](docs/cli.md)
- [Configuration](docs/configuration.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Coverage metric](docs/metric.md)
- [Legacy reporters](docs/reporters.md)
- [Lint design (RFC 0001)](docs/rfc/0001-diff-scoped-lint.md)

## Legacy reporters

`@diff-cov/vitest` and `@diff-cov/jest` still work for existing setups, but new
projects should use the CLI coverage gate. The reporters are no longer part of the
recommended setup and are not versioned with the active packages. See
[legacy reporters](docs/reporters.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, checks, hooks, and the
changeset policy.

## License

MIT
