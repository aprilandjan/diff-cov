# CLI reference

The `diff-cov` binary has three commands:

```text
diff-cov [coverage options]             # test coverage gate
diff-cov lint --report-file <path|->    # filter an existing lint report
diff-cov run <preset> [files...]        # run a linter preset, then filter
diff-cov run [options] -- <command...>  # run a command, then filter
```

Running `diff-cov` with no subcommand is the coverage gate.

## Coverage gate

```bash
diff-cov [options]
```

| Option                           | Default                                     | Meaning                                        |
| -------------------------------- | ------------------------------------------- | ---------------------------------------------- |
| `--base <ref>`                   | `auto`                                      | `auto`, `stable`, `target`, or an explicit ref |
| `--scope <scope>`                | `committed`                                 | `committed` or `worktree`                      |
| `--coverage <path>`              | `coverage/lcov.info` and Cobertura defaults | Report path or glob, repeatable                |
| `--threshold <percent>`          | `90`                                        | Overall diff coverage threshold                |
| `--per-file-threshold <percent>` | —                                           | Per-file threshold                             |
| `--allow-stale`                  | false                                       | Accept a report older than the changed files   |
| `--advisory`                     | false                                       | Print failures but exit `0`                    |
| `--json`                         | false                                       | Print the report as JSON                       |
| `--report <path>`                | —                                           | Write the report to a file                     |
| `--config <path>`                | auto-discovered                             | Config file                                    |
| `--cwd <dir>`                    | current directory                           | Working directory                              |
| `--no-color`                     | —                                           | Disable color                                  |
| `--verbose`                      | false                                       | Print extra diagnostics                        |

`--per-file` is a deprecated alias for `--per-file-threshold` and is hidden from
help. Coverage rejects `--scope staged`.

## `lint`

```bash
diff-cov lint --report-file <path|-> [shared options]
```

`--report-file` is required. Pass a path (relative paths resolve from `--cwd`), or
`-` to read stdin. The report schema is detected from the content:

- ESLint JSON: an array of results with `filePath` and `messages`;
- Stylelint JSON: an array of results with `source` and `warnings` or `parseErrors`;
- SARIF: an object with `version` and `runs`;
- an empty array: valid, no findings.

A missing, empty, invalid or undetectable report exits `2` and lists the accepted
shapes. `lint` never runs a linter; it only reads the report and the Git diff.

```bash
diff-cov lint --report-file eslint.json
pnpm exec eslint . --format json | pnpm exec diff-cov lint --report-file - --base stable
```

## `run`

```bash
diff-cov run <eslint|oxlint|stylelint> [files...] [options]
diff-cov run [options] -- <command...>
```

### Presets

| Option               | Meaning                                                      |
| -------------------- | ------------------------------------------------------------ |
| `--linter-arg <arg>` | Extra argument for the linter, repeatable                    |
| `--run-cwd <dir>`    | Child cwd; relative to `--cwd`; defaults to `--cwd`          |
| `--worsen-only`      | Compare aggregate rules by metric against the base (default) |
| `--no-worsen-only`   | Disable worsen-only filtering and skip the base scan         |

Worsen-only applies to `max-lines`, `max-classes-per-file`, `complexity`,
`sonarjs/cognitive-complexity`, `max-lines-per-function`, `max-statements`,
`max-depth` and `max-params` on changed files. It reports new or worsened findings,
suppresses unchanged or improved ones, and adds `[before → after (+diff)]` to text and
GitHub output plus a `delta` object to JSON. `worsenOnly` in `diff-cov.config.*`
(`true`, `false`, or an array of rule IDs) controls the same behavior for presets;
CLI flags override it. `lint`, custom commands and `--base all` do not run the
worsen-only comparison.

Preset commands:

```text
eslint <linter args> <files|.> --format json
stylelint <linter args> <files|default glob> --formatter json --allow-empty-input
oxlint <linter args> <files|.> --format sarif
```

Files are positional. Without files the target is `.` for ESLint and oxlint, and
`**/*.{css,pcss,postcss,scss,sass,less,sss}` for Stylelint. Presets resolve
`node_modules/.bin/<tool>` from the child cwd, then the repository root, then `PATH`.
They never use `npx -y`.

Presets read their natural stream: `stdout` for ESLint and oxlint, `stderr` for
Stylelint. `--report-file` and `--report-stream` are not preset options.

### Custom commands

Everything after `--` is the command and its arguments; `--` is required. DiffCov
spawns it without a shell.

| Option                                 | Meaning                                                     |
| -------------------------------------- | ----------------------------------------------------------- |
| `--report-stream stdout\|stderr\|auto` | Report stream; defaults to `auto` for a custom command      |
| `--report-file <path>`                 | Read this file after the command; the command must write it |

Resolution order: `--report-file`, then `--report-stream` (`auto` tries stdout, then
stderr). A relative `--report-file` is resolved from `--run-cwd` (the working
directory by default). An existing report file must be updated by the command, so a
stale file is rejected. The schema is detected from the content. A non-zero command
exit is ignored when a valid report exists.

```bash
diff-cov run --scope staged --fail-on error -- pnpm --silent run lint:report
diff-cov run --report-file .diff-cov/eslint.json -- pnpm run lint:report
```

## Shared lint options

| Option               | Default           | Meaning                                                             |
| -------------------- | ----------------- | ------------------------------------------------------------------- |
| `--base <ref>`       | `stable`          | `stable`, `target`, `auto`, an explicit ref, or `all`               |
| `--scope <scope>`    | `worktree`        | `committed`, `worktree`, or `staged`                                |
| `--severity <level>` | `warning`         | Minimum severity printed: `error` or `warning`                      |
| `--fail-on <level>`  | `error`           | Minimum severity that exits non-zero: `error`, `warning`, or `none` |
| `--cwd <dir>`        | current directory | Working directory                                                   |
| `--json`             | false             | Print filtered findings as JSON                                     |
| `--github`           | false             | Emit GitHub Actions annotations                                     |
| `--no-color`         | —                 | Disable color                                                       |
| `--verbose`          | false             | Print settings, report source and command exit code                 |

Shared flags such as `--cwd`, `--base`, `--scope`, `--json`, `--no-color` and
`--verbose` may appear before or after the subcommand.

`--scope staged` compares `HEAD` with the index, never resolves a base, and reports
a null base. It works without a remote. Coverage rejects it.

Positional files after a preset are passed to the linter. lint-staged appends staged
paths automatically.

`lint` and `run` read `base` and (for presets) `worsenOnly` from
`diff-cov.config.*` or `package.json#diffCov` when the matching flag is omitted.
Precedence for `base` is CLI `--base`, then config `base`, then `stable`. Other lint
behavior stays with flags, and rules, ignore patterns and target directories belong
to the linter's own config.

`--base target` resolves the CI PR/MR target branch from `GITHUB_BASE_REF`,
`CI_MERGE_REQUEST_TARGET_BRANCH_NAME`, `CHANGE_TARGET`, `MR_TARGET_BRANCH`,
`BITBUCKET_PR_DESTINATION_BRANCH`, or `SYSTEM_PULLREQUEST_TARGETBRANCHNAME`. It
prefers `origin/<branch>`, then a unique remote ref, then a remote-prefixed ref, then
a local branch. A missing target branch exits `2` with a `git fetch` hint; without a
CI target variable it falls back to `stable` with a warning. The mode also works in
a shallow clone when the target ref and merge-base exist locally.

## Exit codes

Coverage:

| Code | Meaning                                                              |
| ---- | -------------------------------------------------------------------- |
| `0`  | Passed, or no measurable changed lines                               |
| `1`  | Below the threshold                                                  |
| `2`  | Configuration, usage, or git error                                   |
| `3`  | Coverage report missing, unreadable, or older than the changed files |

Lint and run:

| Code | Meaning                                              |
| ---- | ---------------------------------------------------- |
| `0`  | No blocking findings, or no changed lines            |
| `1`  | At least one blocking finding                        |
| `2`  | Usage, git, report, spawn, or linter execution error |

A linter's non-zero findings exit is not propagated. A missing or invalid report, a
stale report file, a missing `--run-cwd`, a spawn failure, or a known fatal exit code
maps to `2`. With no changed lines, `run` skips the command and report entirely;
`lint` still validates its report.

## Examples

```bash
# Coverage against the closest trunk, including uncommitted work
diff-cov --base stable --scope worktree --threshold 90

# Strict coverage for a change
diff-cov --base origin/main --threshold 100 --per-file-threshold 100

# Input mode: detect the schema from the report content
diff-cov lint --report-file eslint.json --base stable --fail-on error
pnpm exec stylelint "**/*.css" --formatter json --output-file stylelint.json || true
diff-cov lint --report-file stylelint.json --base stable --fail-on error

# Run mode: use the linter preset
diff-cov run oxlint --base stable --scope worktree --fail-on error

# Pre-commit: the index only, with paths lint-staged appends
diff-cov run eslint --scope staged --fail-on error

# CI: pull request base SHA, committed changes only
diff-cov lint --report-file eslint.json \
  --base "$BASE_SHA" --scope committed --fail-on error --github

# Inventory the whole repository without blocking
diff-cov lint --report-file lint.sarif --base all --fail-on none --json
```

See [coverage](coverage.md), [lint](lint.md), and [CI](ci.md) for the task guides.
