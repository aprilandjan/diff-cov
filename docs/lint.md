# Lint gate

The lint gate answers one question: **does this change touch a line that carries a
lint finding?**

It runs the linter over the whole project, then reports only findings whose source
range intersects a line the change adds or modifies. Parsing, type information and
cross-file rules keep working because the linter still sees the whole project.

## Install

```bash
pnpm add -D @diff-cov/cli
pnpm add -D oxlint        # or: pnpm add -D eslint
```

`@diff-cov/cli` includes both adapters. You do not install `@diff-cov/oxlint` or
`@diff-cov/eslint` separately.

## Run the gate

```bash
# oxlint
pnpm exec diff-cov oxlint --base stable --fail-on error

# ESLint
pnpm exec diff-cov eslint --base stable --fail-on error
```

Defaults:

- base: `stable` (the closest trunk)
- scope: `worktree`
- severity: `warning`
- fail-on: `error`

## Options

| Option               | Meaning                                                          |
| -------------------- | ---------------------------------------------------------------- |
| `--base <ref>`       | `stable` (default), `auto`, a ref, or `all`                      |
| `--scope <scope>`    | `committed` or `worktree` (default)                              |
| `--severity <level>` | Minimum severity printed: `error` or `warning`                   |
| `--fail-on <level>`  | Minimum severity that exits non-zero: `error`, `warning`, `none` |
| `--input <path>`     | Read an existing SARIF or ESLint JSON report instead of spawning |
| `--linter-arg <arg>` | Extra linter argument, repeatable                                |
| `--cwd <dir>`        | Working directory                                                |
| `--json`             | Print filtered findings as JSON                                  |
| `--github`           | Emit GitHub Actions annotations                                  |
| `--verbose`          | Print effective settings and base warnings                       |
| `--no-color`         | Disable color                                                    |

Example with a linter flag:

```bash
pnpm exec diff-cov oxlint --base stable --linter-arg=--type-aware
```

## Which lines count

The changed set is the head-side added and modified lines. A finding is reported
when its inclusive `[startLine, endLine]` range intersects that set for the same
file.

- Multi-line findings use the full range, not just the start line.
- A missing or invalid `endLine` falls back to `startLine`.
- Findings without a rule id or a location are skipped. ESLint fatal parse errors
  are reported as `parse-error`.
- A finding on a line the change touches is reported even if it existed before the
  change. Touching the line makes it yours.

## Severity and exit code

`--severity` and `--fail-on` are independent:

- `--severity error` hides warnings. Hidden findings cannot block.
- `--fail-on warning` blocks warnings that pass the severity filter.
- `--fail-on none` prints findings without failing.

Exit codes:

| Code | Meaning                                 |
| ---- | --------------------------------------- |
| `0`  | No blocking findings                    |
| `1`  | At least one blocking finding           |
| `2`  | Usage, git, linter, or input-file error |

## Base and scope

`--base stable` compares the branch against the closest trunk by merge-base. This
is the "whole change since branching" view, whether or not those commits were
pushed.

`--base auto` uses the closest remote-tracking ancestor; it answers "what does the
remote not have yet". `--base all` skips the diff filter entirely; findings from the
whole repository become candidates. It still respects `--fail-on`.

`--scope worktree` (local default) includes committed, staged, unstaged and
untracked changes. `--scope committed` (recommended in CI) includes only committed
changes.

If the repository has no remote and the base is `stable` or `auto`, the command
falls back to `all` and prints a warning.

## The linter still owns its config

DiffCov does not define rules, ignore patterns or target directories. A finding
DiffCov never sees cannot be reported. Keep the linter configuration exhaustive:

- source directories must be in the linter's target set;
- ignore patterns should cover generated files and vendor code, not source;
- the parser/plugin for each source extension must be configured.

A changed file with no findings may be clean, or it may have been ignored by the
linter. DiffCov cannot distinguish those cases from the linter output.

## Existing reports

For sharded CI jobs or custom pipelines, generate a report and pass it in:

```bash
pnpm exec diff-cov oxlint --base origin/main --input lint.sarif
pnpm exec diff-cov eslint --base origin/main --input eslint.json
```

`--input` expects SARIF for `oxlint` and ESLint's `--format json` output for
`eslint`.

## Limitations

- A problem caused elsewhere (renamed export, changed signature) may be reported on
  an unchanged line and is therefore not shown.
- Formatting a file makes every line a change. Keep formatter runs in their own
  commit.
- DiffCov does not auto-fix. `--fix` rewrites the worktree and invalidates the diff.
- Findings are matched by source range. A finding that starts outside the changed
  lines but spans them is still reported.
- A file that the linter ignores is invisible to this gate.

For CI setup, see the [CI guide](ci.md). For the full flag list, see the
[CLI reference](cli.md).
