# RFC 0001: Diff-scoped lint checks

- Status: Implemented; CLI shape superseded by the 0.4 `lint` / `run` split
- Date: 2026-11-28
- Branch: `feat/diff-scoped-lint`

> Current behavior, including `--scope staged`, the Stylelint parser and the
> input-first `lint` command, lives in the [lint guide](../lint.md). The 0.4
> redesign replaced the `oxlint` / `eslint` / `stylelint` subcommands with
> `diff-cov lint --report-file <path|->` and `diff-cov run <preset> ...`. This RFC
> records the original design.
>
> User documentation: [coverage](../coverage.md), [lint](../lint.md),
> [CI](../ci.md), [CLI](../cli.md).

## Summary

Add diff-scoped lint checks to diff-cov:

```bash
diff-cov oxlint --base stable --scope worktree --fail-on error
diff-cov eslint --base stable --scope worktree --fail-on error
```

Both commands compute the lines a change adds or modifies, run the linter over the whole
project, and report only the diagnostics whose source range intersects those lines. The
linter still sees the whole file, so parsing, type information and cross-file rules keep
working. Only the report and the exit code are scoped to the change.

## Motivation

Legacy repositories usually cannot turn on a strict lint configuration: the first full run
reports thousands of pre-existing violations. Teams then choose between keeping the rules
off, downgrading them to warnings, or adding file-wide disable comments. None of these
options enforces the rules on new code.

`diff-cov` already has the missing primitive: it resolves a base, computes the head-side
added lines of a diff, and handles worktrees, untracked files, renames and monorepos. Lint
checks need the same primitive with a different consumer.

The closest existing tools stop at a different layer:

| Tool                              | Granularity       | Scope                                | Local pre-push                               |
| --------------------------------- | ----------------- | ------------------------------------ | -------------------------------------------- |
| `lint-staged`                     | File              | Staged files                         | Yes                                          |
| oxlint / ESLint bulk suppressions | File + rule count | Whole project                        | Yes, but pruning a fixed error fails the run |
| `reviewdog -filter-mode=added`    | Line              | Pull request comments                | No                                           |
| `eslint-plugin-diff`              | Line              | ESLint only                          | Yes                                          |
| `diff-cov lint`                   | Line / range      | Any tool with positioned diagnostics | Yes, multi-tool                              |

`lint-staged` has been asked for line-level behavior repeatedly (`#366`, `#596`, `#890`)
and the maintainers have explicitly declined: its contract is to pass a list of files to a
command, not to parse command output. This RFC fills that gap without asking linters to
support regions.

## Goals

1. Add `diff-cov oxlint` and `diff-cov eslint` subcommands.
2. Reuse `@diff-cov/core` for base resolution and changed-line collection.
3. Normalize linter output into a common `Finding` model with a line range.
4. Report only findings whose range intersects a changed line.
5. Separate reporting severity from blocking severity:
   - `--severity` controls what is printed.
   - `--fail-on` controls the exit code.
6. Support `--input <path>` so CI or complex pipelines can feed an existing SARIF/JSON
   report instead of spawning the linter.
7. Work in local pre-push (`worktree`) and CI (`committed`) with the same binary.
8. Keep the implementation small enough that adding another adapter is a contained task.

## Non-goals

- No Vitest/Jest reporter changes. The existing reporter packages are out of scope.
- No bulk suppression or baseline file. The diff is the baseline.
- No auto-fix. `--fix` changes the worktree and invalidates the diff; fixing stays a manual
  step or a separate lint-staged task.
- No project-level findings in v1. Findings must have a file and a line or range.
- No editor/LSP integration.
- No config-file section in v1. CLI flags only.
- No optional adapter installation in v1. The CLI depends on both adapters; the linters
  themselves remain user-installed.

## Architecture

```
git diff (core) ──► ChangedFile[] ──► ChangedLineIndex
                                            │
linter ──► adapter ──► Finding[] ───────────┤
                                            ▼
                              range intersection + severity
                                            │
                        text / JSON / GitHub annotations + exit code
```

Layers:

- `@diff-cov/core`: unchanged git/diff layer, plus the shared `Finding` model and
  intersection helpers.
- `@diff-cov/oxlint`: spawn oxlint with `--format sarif`, parse SARIF into `Finding[]`.
- `@diff-cov/eslint`: spawn ESLint with `--format json`, parse its JSON into `Finding[]`.
- `@diff-cov/cli`: `oxlint` / `eslint` subcommands, base/scope resolution, filtering,
  output and exit codes.

The adapters do not know about git. The CLI does not know about SARIF or ESLint JSON. The
boundary is `Finding[]`.

## Data model

```ts
export type Severity = 'error' | 'warning'

export interface Finding {
  /** Repository-relative POSIX path. */
  file: string
  /** 1-based, inclusive. */
  startLine: number
  /** 1-based, inclusive; equal to startLine for single-line findings. */
  endLine: number
  startColumn?: number
  endColumn?: number
  /** Full rule id, including the plugin prefix when the tool provides one. */
  rule: string
  severity: Severity
  message: string
}

export type ChangedLineIndex = Map<string, Set<number>>
```

Core exports:

```ts
export function buildChangedLineIndex(files: ChangedFile[]): ChangedLineIndex
export function intersectsChangedLines(finding: Finding, index: ChangedLineIndex): boolean
export function severityRank(severity: Severity): 1 | 2
export function meetsSeverity(finding: Finding, minimum: Severity): boolean
export function hasBlockingFindings(findings: Finding[], failOn: Severity | 'none'): boolean
```

Intersection is inclusive and range-based. Iterating the changed lines of one file is
cheaper than iterating a potentially large finding range:

```ts
const lines = index.get(finding.file)
if (!lines) return false
const start = Math.min(finding.startLine, finding.endLine)
const end = Math.max(finding.startLine, finding.endLine)
for (const line of lines) {
  if (line >= start && line <= end) return true
}
return false
```

## Semantics

### Base resolution

| `--base`           | Behavior                                                                      |
| ------------------ | ----------------------------------------------------------------------------- |
| `stable` (default) | Closest trunk branch (`main`, `master`, `develop`, `release/*`) by merge-base |
| `auto`             | Closest remote-tracking branch by merge-base; useful for pre-push coverage    |
| `<ref>`            | Explicit ref or commit; merge-base with `HEAD`                                |
| `all`              | No diff. Every finding is a candidate.                                        |

When `stable`/`auto` fail with `NO_REMOTE_REFS` (a repository without a remote), the command
falls back to `all` and prints a warning. An explicit ref that cannot be resolved is an
error.

`all` does not mean "do not block". It only removes the diff filter. `--fail-on` still
decides the exit code.

### Scope

- `worktree` (default): `git diff <mergeBase>` plus untracked files. Includes committed,
  staged and unstaged changes.
- `committed`: `git diff <mergeBase> <head>`. Includes committed changes only.

Local pre-push uses `worktree`. CI uses `committed`, because the checkout is clean and
generated files should not leak into the diff.

### Changed lines

- Head-side added and modified lines count.
- A modified line is a `-old` / `+new` pair; the `+new` line counts.
- Deleted lines have no head-side line number and do not count.
- A renamed file counts under its new path; a pure rename with identical content has no
  added lines and contributes nothing.
- Untracked files count as fully added in `worktree`.
- Binary files, submodules and mode-only changes contribute no lines.

### Hit rule

A finding is reported when its inclusive `[startLine, endLine]` range intersects the
changed-line set of the same file.

- `endLine` missing or less than `startLine`: use `startLine`.
- A linter finding with multiple locations produces one `Finding` per location; each is
  filtered independently.
- A finding without a rule id or without a location is skipped. ESLint fatal parse errors
  are the exception and are mapped to `rule: "parse-error"`.

This is the "touched line owns its problems" semantic: a pre-existing finding on a line
the change touches is reported, even if the finding predates the change.

### Reporting and blocking

| Flag         | Default   | Meaning                                        |
| ------------ | --------- | ---------------------------------------------- |
| `--severity` | `warning` | Minimum severity printed                       |
| `--fail-on`  | `error`   | Minimum severity that makes the process exit 1 |

`--fail-on none` reports without failing. `--fail-on warning` blocks warnings too.
`--fail-on` is applied to the reported set, so a finding hidden by `--severity`
cannot block the process.

Exit codes:

- `0`: no blocking findings.
- `1`: at least one blocking finding.
- `2`: usage, git, linter, or input-file error.

## Adapters

### oxlint

Command:

```bash
oxlint <linter args> . --format sarif
```

The adapter appends `--format sarif` last so it wins over a user-supplied format flag.
`--linter-arg` values are inserted before the path.

SARIF mapping:

| SARIF                                   | Finding                                        |
| --------------------------------------- | ---------------------------------------------- |
| `result.ruleId`                         | `rule`                                         |
| `result.level`                          | `error` → `error`; everything else → `warning` |
| `result.message.text`                   | `message`                                      |
| `physicalLocation.artifactLocation.uri` | `file`                                         |
| `region.startLine`                      | `startLine`                                    |
| `region.endLine ?? startLine`           | `endLine`                                      |
| `region.startColumn`                    | `startColumn`                                  |
| `region.endColumn`                      | `endColumn`                                    |

URI normalization: decode percent escapes, strip a `file://` prefix, and convert
backslashes to `/`. Paths stay relative to the linter's working directory; the CLI makes
them repository-relative.

### ESLint

Command:

```bash
eslint <linter args> . --format json
```

JSON mapping:

| ESLint                    | Finding                                   |
| ------------------------- | ----------------------------------------- |
| `message.ruleId`          | `rule` (`null` + `fatal` → `parse-error`) |
| `message.severity`        | `2` → `error`; `1` → `warning`            |
| `message.message`         | `message`                                 |
| `message.line`            | `startLine`                               |
| `message.endLine ?? line` | `endLine`                                 |
| `message.column`          | `startColumn`                             |
| `message.endColumn`       | `endColumn`                               |
| `result.filePath`         | `file`, made relative to `cwd`            |

Messages without a line are skipped.

Both adapters expose:

```ts
export const name: string
export function parse(content: string, options: { cwd: string }): Finding[]
export function collect(options: {
  cwd: string
  args?: string[]
  command?: { program: string; args: string[] }
}): Promise<Finding[]>
```

`command` exists for tests and for projects that wrap the linter binary. When omitted, the
adapter resolves `node_modules/.bin/<tool>`, then the tool on `PATH`, then `npx -y <tool>`.

### `--input`

`diff-cov oxlint --input report.sarif` and `diff-cov eslint --input report.json` skip
spawning and call the adapter's `parse()`. This is the escape hatch for sharded lint jobs
and a way to test the full pipeline without installing the linter.

## CLI

```text
diff-cov oxlint [options]
diff-cov eslint [options]

Options:
  --base <ref>        stable (default), auto, a ref, or all
  --scope <scope>     committed | worktree (default: worktree)
  --severity <level>  error | warning (default: warning)
  --fail-on <level>   error | warning | none (default: error)
  --input <path>      read an existing report instead of spawning the linter
  --linter-arg <arg>  extra argument for the linter (repeatable)
  --cwd <dir>         working directory
  --json              print filtered findings as JSON
  --github            emit GitHub Actions annotations
  --verbose           print extra diagnostics
  --no-color          disable color
```

`--linter-arg` is repeatable and avoids commander's `--` handling:

```bash
diff-cov oxlint --base stable --linter-arg=--type-aware
```

The existing `diff-cov` root command remains the coverage command. Subcommands are additive.

Text output:

```text
src/order/calc.ts:42:9  error  Unexpected console statement.  eslint(no-console)
src/order/calc.ts:50:3  warning  ...  eslint(no-unused-vars)

✖ 2 problem(s) (1 error, 1 warning) on changed lines
  base: origin/main @ a1b2c3d (3 commits), scope: worktree, 2 changed file(s)
```

JSON output:

```json
{
  "findings": [],
  "summary": {
    "base": "origin/main",
    "mergeBase": "a1b2c3d",
    "commits": 3,
    "scope": "worktree",
    "changedFiles": 2,
    "findings": 2,
    "blocking": 1
  }
}
```

GitHub output uses the annotation format:

```text
::error file=src/a.ts,line=42,endLine=42,col=9,endColumn=20::Unexpected console statement. (eslint(no-console))
```

## CI integration

CI does not run a full-project report. It uses the pull request base commit and
`--scope committed`; the diff is the change under review.

GitHub pull request:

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

GitHub push to `main`:

```yaml
- run: pnpm exec diff-cov oxlint \
    --base "${{ github.event.before }}" \
    --scope committed \
    --fail-on error
```

GitLab merge request:

```yaml
variables:
  GIT_DEPTH: '0'
script:
  - pnpm exec diff-cov oxlint \
    --base "$CI_MERGE_REQUEST_DIFF_BASE_SHA" \
    --scope committed \
    --fail-on error
```

Scheduled inventory runs use `all` and report-only mode:

```bash
diff-cov oxlint --base all --fail-on none --json > lint-full.json
```

## Edge cases

- **Shallow clone**: `stable`/`auto` need shared history. CI must use `fetch-depth: 0`.
- **No remote**: fall back to `all` with a warning. `--fail-on` still applies.
- **Partial staging**: `worktree` uses the worktree, not the index. A strict index mode is
  future work.
- **Formatting**: running a formatter before lint makes the whole file a change. Formatting
  belongs in its own commit.
- **`--fix`**: do not combine with the diff gate; the fix changes line numbers after the
  diff is computed.
- **Renames**: the new path is used. A pure rename has no changed lines.
- **Deleted files**: no head-side lines, so they cannot trigger a finding.
- **Large ranges**: intersection iterates changed lines, not the finding range.
- **Monorepo**: run from the repository root. A `--cwd` below the root still produces
  repository-relative paths; path-prefix filtering is future work.
- **Multi-line findings**: range intersection, not start-line only.
- **Generated files**: keep them out of the linter's target set; the adapter does not
  filter them.

## Testing strategy

- Unit tests for `Finding` intersection and severity thresholds.
- Fixture tests for SARIF and ESLint JSON parsing, including multi-line ranges, missing
  `endLine`, `file://` URIs, percent-encoded paths, and fatal ESLint messages.
- Adapter tests with a fake executable script that prints a fixture and asserts the
  arguments the adapter passes.
- CLI tests for diff filtering, `all`, `--severity`, `--fail-on`, `--input`, and exit codes
  using a temporary git repository and an injected fake adapter.
- One full-pipeline test per adapter: temp git repository + `--input` fixture + real
  adapter parser + real CLI, asserting only changed-line findings are printed.
- The suite must not require oxlint or ESLint to be installed.

## Rollout

1. Core `Finding` model and intersection helpers.
2. `@diff-cov/oxlint` parser and adapter.
3. `@diff-cov/eslint` parser and adapter.
4. CLI `runLint` orchestration.
5. CLI subcommands and `--input`.
6. Full-pipeline tests.
7. Documentation, changeset and CI examples.

## Open questions

- ESLint 8 flat/legacy config support: the adapter only depends on `--format json`, so both
  should work, but only ESLint 9 is tested initially.
- Optional adapter installation: v1 depends on both adapters from the CLI. Making them
  optional peer dependencies is a follow-up once the pnpm resolution behavior is verified.
- Project-level checks: dependency-cruiser rules without a location need file-level or
  dual-version comparison semantics. Deferred.
