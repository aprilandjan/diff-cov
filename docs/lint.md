# Lint gate

The lint gate answers one question: **does this change touch a line that carries a
lint finding?**

DiffCov reads a lint report, keeps only findings whose source range intersects a
line the change adds or modifies, and applies severity and exit rules. Reading a
report is the core contract. Running a linter is an optional convenience.

```text
diff-cov lint --report-file <path|-> [options]   # input only
diff-cov run <eslint|oxlint|stylelint> [files...] [options]
diff-cov run [options] -- <command...>
```

`lint` never runs a linter; it reads the report and computes the Git diff. `run`
executes a preset or a command, captures the report, and then uses the same filtering
pipeline as `lint`.

## Install

```bash
pnpm add -D @diff-cov/cli
pnpm add -D oxlint        # or: pnpm add -D eslint stylelint
```

`@diff-cov/cli` includes every report parser. You do not install
`@diff-cov/oxlint`, `@diff-cov/eslint` or `@diff-cov/stylelint` separately. The
`run` presets also need the linter binary itself.

## Input mode

```bash
diff-cov lint --report-file eslint.json
diff-cov lint --report-file stylelint.json
diff-cov lint --report-file oxlint.sarif
```

The schema is detected from the content. There is no format flag.

| Payload shape                                               | Parser                | Typical producer                     |
| ----------------------------------------------------------- | --------------------- | ------------------------------------ |
| Array of objects with `filePath` and `messages`             | `@diff-cov/eslint`    | `eslint --format json`               |
| Array of objects with `source` and `warnings`/`parseErrors` | `@diff-cov/stylelint` | `stylelint --formatter json`         |
| Object with `version` and `runs`                            | `@diff-cov/oxlint`    | `oxlint --format sarif`, other SARIF |
| Empty array                                                 | none                  | valid, no findings                   |

`oxlint --format sarif` requires oxlint 1.63 or newer.

A relative `--report-file` is resolved from the working directory (`--cwd`, or the
current directory). `--report-file -` reads the report from stdin:

```bash
pnpm exec eslint . --format json | pnpm exec diff-cov lint --report-file - --base stable
```

A missing, empty, invalid or undetectable report exits `2` and lists the accepted
report shapes. This is deliberate: a malformed report must not look like a clean
change.

Input mode is the primary CI path. It supports sharded lint jobs and reuses a
report another step already produced.

## Run presets

```bash
diff-cov run eslint --base stable --fail-on error
diff-cov run oxlint --base stable --fail-on error
diff-cov run stylelint --base stable --fail-on error
```

Preset commands:

```text
eslint <linter args> <files|.> --format json
stylelint <linter args> <files|default glob> --formatter json --allow-empty-input
oxlint <linter args> <files|.> --format sarif
```

Presets read the linter's natural stream: `stdout` for ESLint and oxlint, `stderr`
for Stylelint. They resolve `node_modules/.bin/<tool>` from the child cwd, then the
repository root, then `PATH`. DiffCov never invokes `npx -y`. If the binary is
missing, install the linter or add it to `PATH`, or use a custom command.

Files are positional. With no files, the preset uses `.` for ESLint and oxlint, and
`**/*.{css,pcss,postcss,scss,sass,less,sss}` for Stylelint.

| Option               | Meaning                                             |
| -------------------- | --------------------------------------------------- |
| `--linter-arg <arg>` | Extra argument for the linter, repeatable           |
| `--run-cwd <dir>`    | Child cwd; relative to `--cwd`; defaults to `--cwd` |

`--report-file` and `--report-stream` are not preset options. Presets already know
where their report goes.

### Worsen-only aggregate rules

Line intersection does not work for rules whose findings describe a whole file or
function. For example, `max-lines` reports the last line of the file, so growing an
oversized file from a middle edit misses the finding; a full-span `complexity`
finding can block an in-place bug fix inside an already complex function.

Presets therefore enable **worsen-only** filtering for a built-in set of aggregate
rules when a base is available:

- File-scoped: `max-lines`, `max-classes-per-file`
- Block-scoped: `complexity`, `sonarjs/cognitive-complexity`,
  `max-lines-per-function`, `max-statements`, `max-depth`, `max-params`

For these rules, DiffCov compares the finding's metric on the changed file with the
same rule's finding on the base version instead of using line intersection:

- A newly introduced violation is reported.
- A worsened metric is reported with its delta, for example
  `File has too many lines (560). [545 → 560 (+15)]`. JSON output includes
  `delta: { before, after }`; GitHub annotations include the same suffix.
- An unchanged or improved metric is suppressed and counted in the text summary.
- A finding on a newly added file is always reported.
- If the metric cannot be parsed from either message, the finding is kept
  (fail-closed) so a regression is never silently dropped.

The base comparison runs the same preset against the base contents in a temporary
overlay only when a changed file actually has an aggregate finding on a non-added
file. The base scan strips mutating and output flags (`--fix*`, `--cache*`, `-o`,
`--output-file`, `--format`, `--formatter`) and keeps relative repository config
paths in place. If the base scan fails or produces an unreadable report, DiffCov
warns and keeps the head findings.

Use `--worsen-only` to force the default for presets and `--no-worsen-only` to
restore pure line-intersection filtering and skip the base scan. The config key
`worsenOnly` sets the same behavior (`true`, `false`, or an array of rule IDs);
CLI flags override it. Worsen-only applies only to preset runs that compare against
a base. `diff-cov lint`, custom commands after `--`, and `--base all` keep pure
line-intersection or whole-repository behavior.

The aggregate registry is limited to the rules above. Rules must still be enabled
in the linter's own config; DiffCov does not add or configure lint rules. The base
scan uses the current linter configuration, so a change that only edits the linter
config may compare head findings under the new config against base files.

### Fatal exits versus findings

The linter's findings exit is not the gate. A valid report is filtered even when
the command exits non-zero because the full repository has findings.

| Preset    | Fatal exit codes | Findings exit |
| --------- | ---------------- | ------------- |
| ESLint    | `2`              | `1`           |
| Stylelint | `1`, `64`, `78`  | `2`           |
| oxlint    | none             | `1`           |

oxlint uses exit `1` for both findings and configuration errors, so the preset
relies on report validity instead of the exit code.

## Run a custom command

```bash
diff-cov run --scope staged --fail-on error -- pnpm --silent run lint:report
```

Everything after `--` is the command and its arguments; `--` is required for a
custom command. The command is spawned directly as an argv array, without a shell.
File paths containing spaces are passed unchanged.

| Option                                 | Meaning                                                     |
| -------------------------------------- | ----------------------------------------------------------- |
| `--report-stream stdout\|stderr\|auto` | Report stream; defaults to `auto` for a custom command      |
| `--report-file <path>`                 | Read this file after the command; the command must write it |

Resolution order:

1. `--report-file <path>` when provided. A missing or empty file is an error. If the
   file already existed, the command must update it; an unchanged file is rejected so
   a stale report cannot pass the gate.
2. `--report-stream`, defaulting to `auto`. `auto` tries stdout, then stderr, and
   uses the first stream that contains a detectable report.

A relative `--report-file` is resolved from `--run-cwd` (the working directory by
default). The report schema is detected from the content. A non-zero command exit is
ignored when a valid report exists. A spawn failure, missing report, empty report or invalid
report exits `2`.

Custom commands are supported when they produce ESLint JSON, Stylelint JSON or
SARIF. Arbitrary human-readable output is not supported; use input mode with a
report script or add a parser.

## Shared options

Both `lint` and `run` accept:

| Option               | Default    | Meaning                                                             |
| -------------------- | ---------- | ------------------------------------------------------------------- |
| `--base <ref>`       | `stable`   | `stable`, `target`, `auto`, an explicit ref, or `all`               |
| `--scope <scope>`    | `worktree` | `committed`, `worktree`, or `staged`                                |
| `--severity <level>` | `warning`  | Minimum severity printed: `error` or `warning`                      |
| `--fail-on <level>`  | `error`    | Minimum severity that exits non-zero: `error`, `warning`, or `none` |
| `--cwd <dir>`        | cwd        | Working directory used to find the repository                       |
| `--json`             | false      | Print filtered findings as JSON                                     |
| `--github`           | false      | Emit GitHub Actions annotations                                     |
| `--no-color`         | —          | Disable color                                                       |
| `--verbose`          | false      | Print settings, report source and command exit code                 |

Global flags `--cwd`, `--base`, `--scope`, `--json`, `--no-color` and `--verbose`
may appear before or after the subcommand. `--severity`, `--fail-on` and
`--github` are subcommand options and follow the subcommand.

## lint-staged

Preset, one line per task:

```json
{
  "lint-staged": {
    "*.{js,jsx,ts,tsx}": "diff-cov run eslint --scope staged --fail-on error",
    "*.{css,scss,less}": "diff-cov run stylelint --scope staged --fail-on error"
  }
}
```

lint-staged appends staged paths to each command. Presets pass them to the linter.
The diff filter still uses all staged lines; findings from other files are ignored by
the linter target list.

Custom package script with clean stdout:

```json
{
  "scripts": {
    "lint:report": "eslint . --format json"
  },
  "lint-staged": {
    "*.{ts,tsx}": "diff-cov run --scope staged --fail-on error -- pnpm --silent run lint:report"
  }
}
```

Custom package script that writes a report file:

```json
{
  "scripts": {
    "lint:report": "eslint . --format json --output-file .diff-cov/eslint.json"
  },
  "lint-staged": {
    "*.{ts,tsx}": "diff-cov run --report-file .diff-cov/eslint.json --scope staged --fail-on error -- pnpm run lint:report"
  }
}
```

The path belongs to the project; DiffCov does not create or clean it. Stream mode is
preferred in lint-staged. A fixed path can be overwritten when multiple tasks write
the same file concurrently, so use separate paths per linter or keep one task per
path.

`--scope staged` compares `HEAD` with the index. It does not resolve a base and works
without a remote. lint-staged stashes unstaged edits before running tasks, so the
linter sees the staged content that the diff describes.

## pre-push

If the gate runs the linter:

```sh
# .husky/pre-push
pnpm exec diff-cov run eslint --base stable --fail-on error
```

If lint already runs and writes a report, do not run it twice:

```sh
# .husky/pre-push
pnpm --silent run lint:report > /tmp/diff-cov-eslint.json || true
pnpm exec diff-cov lint --report-file /tmp/diff-cov-eslint.json \
  --base stable --fail-on error
```

Input mode requires the shell step to continue after the linter's non-zero findings
exit. Use `--output-file`, `|| true`, or a separate CI step with
`continue-on-error`.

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

`run` is also valid when the CI job has no separate lint step:

```yaml
- run: >-
    pnpm exec diff-cov run eslint
    --base "${{ github.event.pull_request.base.sha }}"
    --scope committed
    --fail-on error
```

## Which lines count

The changed set is the head-side added and modified lines. A finding is reported
when its inclusive `[startLine, endLine]` range intersects that set for the same
file.

- Multi-line findings use the full range, not just the start line.
- A missing or invalid `endLine` falls back to `startLine`.
- Findings without a rule id or a location are skipped. Fatal parse errors from
  ESLint and Stylelint are reported as `parse-error`.
- A finding on a line the change touches is reported even if it existed before the
  change. Touching the line makes it yours.

## Severity and exit code

`--severity` and `--fail-on` are independent:

- `--severity error` hides warnings. Hidden findings cannot block.
- `--fail-on warning` blocks warnings that pass the severity filter.
- `--fail-on none` prints findings without failing.

Exit codes:

| Code | Meaning                                              |
| ---- | ---------------------------------------------------- |
| `0`  | No blocking findings, or no changed lines            |
| `1`  | At least one blocking finding                        |
| `2`  | Usage, git, report, spawn, or linter execution error |

A non-zero linter exit with a valid report is not an error. A missing or invalid
report, a stale report file, a missing `--run-cwd`, a spawn failure, or a known fatal
exit code maps to `2`.

When the diff has no changed lines, both commands exit `0` without printing findings.
`run` does not execute its command or read its report in that case; `lint` still
validates its report first, so a bad input file remains an error.

## Base and scope

`--base stable` compares the branch against the closest trunk by merge-base. This
is the "whole change since branching" view, whether or not those commits were
pushed.

`--base auto` uses the closest remote-tracking ancestor; it answers "what does the
remote not have yet". `--base all` skips the diff filter entirely; findings from the
whole repository become candidates. It still respects `--fail-on`.

`--base target` reads the PR/MR target branch from the CI environment and compares
against that branch instead of guessing a trunk. It checks, in order:
`GITHUB_BASE_REF`, `CI_MERGE_REQUEST_TARGET_BRANCH_NAME`, `CHANGE_TARGET`,
`MR_TARGET_BRANCH`, `BITBUCKET_PR_DESTINATION_BRANCH`,
`SYSTEM_PULLREQUEST_TARGETBRANCHNAME`. Values are trimmed and optional
`refs/heads/` or `refs/remotes/` prefixes are removed. DiffCov prefers
`origin/<branch>`, then a unique `<remote>/<branch>`, then an already
remote-prefixed ref, then a local `<branch>`. If the target branch is missing
locally the command exits `2` with a `git fetch` hint. Without a CI target variable
it falls back to `stable` and prints a warning. `--base target` works in a shallow
clone when the target ref and merge-base are already present.

`lint` and `run` use `base` from `diff-cov.config.*` when `--base` is omitted;
precedence is CLI `--base`, then `config.base`, then `stable`. `--scope staged`
ignores both the flag and the config key.

`--scope worktree` (local default) includes committed, staged, unstaged and
untracked changes. `--scope committed` (recommended in CI) includes only committed
changes. `--scope staged` includes only the index, which is the pre-commit and
lint-staged view. It ignores `--base` and reports a null base.

If the repository has no remote and the base is `stable`, `auto`, or `target`
without a CI target variable, the command falls back to `all` and prints a warning.
`--scope staged` never needs a remote.

Coverage rejects `--scope staged`; use it only with `lint` or `run`.

## Stylelint

```bash
pnpm exec diff-cov run stylelint --base stable --fail-on error

# explicit targets
pnpm exec diff-cov run stylelint "src/**/*.{css,scss}"

# custom syntax for Vue, Svelte, CSS modules, and so on
pnpm exec diff-cov run stylelint --linter-arg=--custom-syntax=postcss-html
```

Without targets the preset uses
`**/*.{css,pcss,postcss,scss,sass,less,sss}` and passes `--allow-empty-input`, so a
repository with no matching styles exits cleanly. Stylelint's own config, ignore
files and overrides still decide which files are linted and which rules apply.

Stylelint writes its JSON report to stderr; the preset reads it from there. Each
`warnings[]` entry becomes a finding with its `rule`, `severity` (`error` by
default), `text`, and inclusive line range. `parseErrors[]` entries become
`parse-error` findings. Results marked `ignored: true` are skipped.

To read an existing report:

```bash
pnpm exec stylelint "**/*.css" --formatter json --output-file stylelint.json || true
pnpm exec diff-cov lint --report-file stylelint.json --base origin/main
```

## Migration from 0.3.x

| Old                                    | New                                        |
| -------------------------------------- | ------------------------------------------ |
| `diff-cov eslint --input report.json`  | `diff-cov lint --report-file report.json`  |
| `diff-cov oxlint --input report.sarif` | `diff-cov lint --report-file report.sarif` |
| `diff-cov eslint --base stable`        | `diff-cov run eslint --base stable`        |
| `diff-cov oxlint --base stable`        | `diff-cov run oxlint --base stable`        |

Report format is detected from content; there is no format flag. `--linter-arg`
stays with presets. Custom commands put their arguments after `--`.

## The linter still owns its config

DiffCov does not define rules, ignore patterns or target directories. A finding
DiffCov never sees cannot be reported. Keep the linter configuration exhaustive:

- source directories must be in the linter's target set;
- ignore patterns should cover generated files and vendor code, not source;
- the parser/plugin for each source extension must be configured.

A changed file with no findings may be clean, or it may have been ignored by the
linter. DiffCov cannot distinguish those cases from the linter output.

## Limitations

- A problem caused elsewhere (renamed export, changed signature) may be reported on
  an unchanged line and is therefore not shown.
- Formatting a file makes every line a change. Keep formatter runs in their own
  commit.
- DiffCov does not auto-fix. `--fix` rewrites the worktree and invalidates the diff.
- Findings are matched by source range. A finding that starts outside the changed
  lines but spans them is still reported.
- A file that the linter ignores is invisible to this gate.
- `--scope staged` builds the diff from the index, but the linter still reads the
  worktree. Run it through lint-staged (which stashes unstaged edits) or stash them
  yourself; otherwise a finding's line numbers can refer to content that is not
  staged.
- Stylelint's default target covers CSS-family extensions. Vue, Svelte and other
  non-standard syntaxes need positional targets and a `--custom-syntax` argument.
- `lint` resolves relative finding paths from the working directory (`--cwd`). A
  report produced elsewhere should contain absolute paths, or be read with the
  matching `--cwd`. `run` resolves report paths from its child cwd (`--run-cwd`).
  If every finding resolves to a file missing from the repository, DiffCov prints a
  warning so a path mismatch does not look like a clean change.

For CI setup, see the [CI guide](ci.md). For the full flag list, see the
[CLI reference](cli.md).
