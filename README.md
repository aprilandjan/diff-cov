# DiffCov

Diff-scoped quality gates for the lines a change adds or modifies.

DiffCov runs the checks your project already uses and reports only the results that
cover the change. Existing problems outside the diff do not block you.

## Two gates, one CLI

| Gate          | Command                               | Reads                | Fails when                                        |
| ------------- | ------------------------------------- | -------------------- | ------------------------------------------------- |
| Test coverage | `diff-cov`                            | lcov or Cobertura    | changed executable lines fall below the threshold |
| Lint          | `diff-cov oxlint` / `diff-cov eslint` | SARIF or ESLint JSON | a finding on a changed line meets `--fail-on`     |

Both scan the whole project. The diff only scopes the report and the exit code, so
parsing, type information and cross-file rules keep working.

## Install

```bash
pnpm add -D @diff-cov/cli

# plus the checker you use
pnpm add -D oxlint
# or
pnpm add -D eslint
```

`@diff-cov/cli` includes both lint adapters. It does not install `oxlint` or
`eslint` themselves; the adapter resolves `node_modules/.bin/<tool>`, then the
tool on `PATH`, then `npx`. Requires Node.js 20 or newer.

## Quick start: lint

```bash
# local: committed, staged, unstaged and untracked changes since trunk
pnpm exec diff-cov oxlint --base stable --scope worktree --fail-on error

# ESLint instead of oxlint
pnpm exec diff-cov eslint --base stable --scope worktree --fail-on error
```

Pre-push:

```sh
# .husky/pre-push
pnpm exec diff-cov oxlint --base stable --fail-on error
```

`--severity` controls what is printed (default `warning`). `--fail-on` controls
the exit code (default `error`; `warning` and `none` are also valid). `--base all`
skips the diff filter but still respects `--fail-on`. `--input` reads an existing
SARIF or ESLint JSON report instead of spawning the linter.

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
to include uncommitted changes.

See the [coverage guide](docs/coverage.md).

## How "diff-scoped" works

- The base is the merge-base between your branch and the selected ref.
- The changed set is the head-side added and modified lines. Deleted lines and
  pure renames contribute nothing.
- A lint finding is reported when its source range intersects a changed line.
- A coverage line is counted when it is executable and changed.
- There is no baseline file and no suppression count: the diff is the baseline.

## Packages

| Package            | Purpose                                                                  |
| ------------------ | ------------------------------------------------------------------------ |
| `@diff-cov/cli`    | `diff-cov` binary: coverage gate plus `oxlint` and `eslint` subcommands. |
| `@diff-cov/core`   | Git diff, changed-line index, coverage parsers and finding primitives.   |
| `@diff-cov/oxlint` | Oxlint adapter. Runs `oxlint --format sarif` and normalizes findings.    |
| `@diff-cov/eslint` | ESLint adapter. Runs `eslint --format json` and normalizes findings.     |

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
