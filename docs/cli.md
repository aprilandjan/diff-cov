# CLI reference

The `diff-cov` binary has three commands:

```text
diff-cov [coverage options]        # test coverage gate
diff-cov oxlint [options]          # lint gate, oxlint adapter
diff-cov eslint [options]          # lint gate, ESLint adapter
```

Running `diff-cov` with no subcommand is the coverage gate.

## Coverage gate

```bash
diff-cov [options]
```

| Option                           | Default                                     | Meaning                                      |
| -------------------------------- | ------------------------------------------- | -------------------------------------------- |
| `--base <ref>`                   | `auto`                                      | `auto`, `stable`, or an explicit ref         |
| `--scope <scope>`                | `committed`                                 | `committed` or `worktree`                    |
| `--coverage <path>`              | `coverage/lcov.info` and Cobertura defaults | Report path or glob, repeatable              |
| `--threshold <percent>`          | `90`                                        | Overall diff coverage threshold              |
| `--per-file-threshold <percent>` | —                                           | Per-file threshold                           |
| `--allow-stale`                  | false                                       | Accept a report older than the changed files |
| `--advisory`                     | false                                       | Print failures but exit `0`                  |
| `--json`                         | false                                       | Print the report as JSON                     |
| `--report <path>`                | —                                           | Write the report to a file                   |
| `--config <path>`                | auto-discovered                             | Config file                                  |
| `--cwd <dir>`                    | current directory                           | Working directory                            |
| `--no-color`                     | —                                           | Disable color                                |
| `--verbose`                      | false                                       | Print extra diagnostics                      |

`--per-file` is a deprecated alias for `--per-file-threshold` and is hidden from
help.

## Lint gate

```bash
diff-cov oxlint [options]
diff-cov eslint [options]
```

| Option               | Default           | Meaning                                                             |
| -------------------- | ----------------- | ------------------------------------------------------------------- |
| `--base <ref>`       | `stable`          | `stable`, `auto`, an explicit ref, or `all`                         |
| `--scope <scope>`    | `worktree`        | `committed` or `worktree`                                           |
| `--severity <level>` | `warning`         | Minimum severity printed: `error` or `warning`                      |
| `--fail-on <level>`  | `error`           | Minimum severity that exits non-zero: `error`, `warning`, or `none` |
| `--input <path>`     | —                 | Read an existing SARIF or ESLint JSON report                        |
| `--linter-arg <arg>` | —                 | Extra linter argument, repeatable                                   |
| `--cwd <dir>`        | current directory | Working directory                                                   |
| `--json`             | false             | Print filtered findings as JSON                                     |
| `--github`           | false             | Emit GitHub Actions annotations                                     |
| `--no-color`         | —                 | Disable color                                                       |
| `--verbose`          | false             | Print effective settings and base warnings                          |

Shared flags such as `--cwd`, `--base`, `--scope`, `--json`, `--no-color` and
`--verbose` may appear before or after the subcommand.

Lint does not read `diff-cov.config.*`. Its behavior is controlled by flags; rules,
ignore patterns and target directories belong to the linter's own config.

### Passing linter flags

Use `--linter-arg` rather than `--`:

```bash
diff-cov oxlint --base stable --linter-arg=--type-aware
diff-cov eslint --base stable --linter-arg=--max-warnings=0
```

### Existing reports

```bash
diff-cov oxlint --base origin/main --input lint.sarif
diff-cov eslint --base origin/main --input eslint.json
```

`oxlint` expects SARIF; `eslint` expects `eslint --format json` output.

## Exit codes

Coverage:

| Code | Meaning                                                              |
| ---- | -------------------------------------------------------------------- |
| `0`  | Passed, or no measurable changed lines                               |
| `1`  | Below the threshold                                                  |
| `2`  | Configuration, usage, or git error                                   |
| `3`  | Coverage report missing, unreadable, or older than the changed files |

Lint:

| Code | Meaning                                 |
| ---- | --------------------------------------- |
| `0`  | No blocking findings                    |
| `1`  | At least one blocking finding           |
| `2`  | Usage, git, linter, or input-file error |

## Examples

```bash
# Coverage against the closest trunk, including uncommitted work
diff-cov --base stable --scope worktree --threshold 90

# Strict coverage for a change
diff-cov --base origin/main --threshold 100 --per-file-threshold 100

# Lint the whole branch since it diverged from trunk
diff-cov oxlint --base stable --scope worktree --fail-on error

# CI: pull request base SHA, committed changes only
diff-cov oxlint --base "$BASE_SHA" --scope committed --fail-on error --github

# Inventory the whole repository without blocking
diff-cov oxlint --base all --fail-on none --json
```

See [coverage](coverage.md), [lint](lint.md), and [CI](ci.md) for the task guides.
