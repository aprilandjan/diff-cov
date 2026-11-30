# Lint input-first CLI with an optional runner

> **For agentic workers:** implement the tasks in order. Keep the input path as the
> contract and the execution path as a separate, optional layer.

**Goal:** Make `diff-cov` consume lint reports as its primary interface, while still
offering a first-class `run` mode for pre-push, lint-staged and common linters.

**Architecture:** `lint` reads an existing report and only owns diff filtering.
`run` optionally executes a preset or a user command, captures a report, and delegates
to the same filtering pipeline. Adapter packages parse reports; they do not spawn
processes. Process execution lives in the CLI.

**Tech stack:** Node 20+, TypeScript (NodeNext), tsup, Vitest 4.1.9, commander.

**Status:** Plan for the 0.4 redesign. It supersedes the CLI shape in RFC 0001 and the
current `.changeset/staged-scope-and-stylelint.md`.

---

## Decisions

1. **Input is the core contract.** `diff-cov lint --report-file <path|->` never runs
   a linter. The report schema is detected from the content; there is no user-facing
   format flag.
2. **Execution is optional and explicit.** `diff-cov run ...` executes a linter preset
   or a user command. It is not the default mental model.
3. **Adapters parse, the CLI runs.** Remove `collect()` and binary resolution from
   `@diff-cov/eslint`, `@diff-cov/stylelint` and `@diff-cov/oxlint`.
4. **No `npx -y` fallback.** Presets resolve `node_modules/.bin/<tool>`, then `PATH`.
   If the binary is missing, print an actionable error. Users with custom wrappers use
   `run -- <command>`.
5. **Reports are stream-first, file-optional.** Default to the linter's natural stream
   (`stdout`, or `stderr` for Stylelint). A report file is an escape hatch for package
   managers and wrappers with noisy output.
6. **The linter's non-zero exit is not the gate.** A valid report is filtered even when
   the command exits non-zero because the full repository has findings. Only a missing
   or invalid report is an execution error.
7. **`--scope staged` is index-only** and ignores `--base`. Coverage rejects it.
8. **No old aliases.** The tool subcommands are replaced by `lint` and `run` in this
   breaking release. Migration is documented.
9. **No shell interpolation of file paths.** Commands are spawned as argv arrays.
   Users who need shell syntax invoke `sh -c` explicitly.

---

## User-facing commands

```text
diff-cov lint --report-file <path|-> [options]

diff-cov run <eslint|oxlint|stylelint> [files...] [options]

diff-cov run [options] -- <command...>
```

The root `diff-cov` command remains the coverage gate.

### Report format detection

`--report-file` points at the report to import: a file path or `-` for stdin. The CLI
reads the content and detects the schema. There is no format flag.

| Payload shape                                               | Parser                | Typical producer                     |
| ----------------------------------------------------------- | --------------------- | ------------------------------------ |
| Array of objects with `filePath` and `messages`             | `@diff-cov/eslint`    | `eslint --format json`               |
| Array of objects with `source` and `warnings`/`parseErrors` | `@diff-cov/stylelint` | `stylelint --formatter json`         |
| Object with `version` and `runs`                            | `@diff-cov/oxlint`    | `oxlint --format sarif`, other SARIF |
| Empty array                                                 | none                  | valid, no findings                   |

Tool names belong to the `run` presets. `run oxlint` builds an oxlint command and reads
SARIF. Tool names never appear in an input format enum.

If detection fails, exit `2` and list the accepted report shapes. This keeps normal
usage to:

```bash
diff-cov lint --report-file eslint.json
diff-cov lint --report-file stylelint.json
diff-cov lint --report-file oxlint.sarif
```

For generic `run`, detection applies to the report content. The runner reads the
selected stream or `--report-file`, detects the schema, then parses. Presets already
know their format and do not auto-detect.

### Shared filter options

Both `lint` and `run` accept:

| Option               | Default    | Meaning                                                             |
| -------------------- | ---------- | ------------------------------------------------------------------- |
| `--base <ref>`       | `stable`   | `stable`, `auto`, an explicit ref, or `all`                         |
| `--scope <scope>`    | `worktree` | `committed`, `worktree`, or `staged`                                |
| `--severity <level>` | `warning`  | Minimum severity printed: `error` or `warning`                      |
| `--fail-on <level>`  | `error`    | Minimum severity that exits non-zero: `error`, `warning`, or `none` |
| `--cwd <dir>`        | cwd        | Working directory used to find the repository                       |
| `--json`             | false      | Print filtered findings as JSON                                     |
| `--github`           | false      | Emit GitHub Actions annotations                                     |
| `--no-color`         | —          | Disable color                                                       |
| `--verbose`          | false      | Print effective settings, report source and command exit code       |

`--scope staged` uses `HEAD ↔ index`, never resolves a base, and works without a
remote.

### `lint`

| Option          | Meaning                                       |
| --------------- | --------------------------------------------- |
| `--report-file` | Required. A report path, or `-` to read stdin |

`lint` never runs a linter. Empty, missing or invalid input exits `2`.

### `run` presets

```bash
diff-cov run eslint --base stable --fail-on error
diff-cov run stylelint --base stable --fail-on error
diff-cov run oxlint --base stable --fail-on error
```

| Option               | Meaning                                             |
| -------------------- | --------------------------------------------------- |
| `--linter-arg <arg>` | Extra argument for the linter, repeatable           |
| `--run-cwd <dir>`    | Child cwd; relative to `--cwd`; defaults to `--cwd` |

Files are positional. With no files, the preset uses its project default:
`.` for ESLint and oxlint, and `**/*.{css,pcss,postcss,scss,sass,less,sss}` for
Stylelint. The child cwd is `--cwd` by default; a relative `--run-cwd` is resolved
from `--cwd`.

Preset commands:

```text
eslint <linter args> <files|.> --format json
stylelint <linter args> <files|default glob> --formatter json --allow-empty-input
oxlint <linter args> <files|.> --format sarif
```

Presets read their natural stream: `stdout` for ESLint and oxlint, `stderr` for
Stylelint. `--report-file` and `--report-stream` are not preset options.

### `run` with a custom command

```bash
diff-cov run --scope staged --fail-on error -- pnpm --silent run lint:report
```

- The report is auto-detected from the content.
- Everything after `--` is the command and its arguments; `--` is required.
- The command is spawned without a shell.
- `--run-cwd` applies; a relative path is resolved from `--cwd`.
- `--report-stream <stdout|stderr|auto>` defaults to `auto` for a custom command.
  `auto` tries stdout, then stderr, and uses the first stream that contains a
  detectable report.
- `--report-file <path>` reads that file after the command; the command must write it.

Resolution order:

1. `--report-file <path>` if provided (missing/empty is an error).
2. `--report-stream`, defaulting to `auto` and trying stdout, then stderr.

File mode uses a path the user owns. Prefer stream mode in lint-staged; if multiple
tasks write the same fixed path concurrently, they can overwrite each other.

---

## Usage patterns

### 1. lint-staged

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

The path belongs to the project; diff-cov does not create or clean it. Stream mode is
preferred in lint-staged. A fixed path can be overwritten when multiple tasks write the
same file concurrently, so use separate paths per linter or keep one task per path.

### 2. oxlint, ESLint and Stylelint

```bash
# Run mode
diff-cov run oxlint --base stable --fail-on error
diff-cov run eslint --base stable --fail-on error
diff-cov run stylelint --base stable --fail-on error

# Input mode: the report schema is detected from the payload
oxlint . --format sarif > oxlint.sarif
diff-cov lint --report-file oxlint.sarif --base stable --fail-on error

eslint . --format json > eslint.json || true
diff-cov lint --report-file eslint.json --base stable --fail-on error

stylelint "**/*.css" --formatter json --output-file stylelint.json || true
diff-cov lint --report-file stylelint.json --base stable --fail-on error
```

Any SARIF producer works, not only oxlint. The `run oxlint` preset is a convenience
wrapper around `oxlint --format sarif`.

### 3. Run modes

- **Preset**: `diff-cov run eslint` builds the command, resolves the binary, appends
  files and reads the natural stream.
- **Custom command**: `diff-cov run -- <command...>` runs a package script or wrapper.
  The command must emit a supported report; the schema is auto-detected.
- **Input**: `diff-cov lint --report-file ...` runs no external process at all.

Custom commands are covered when they produce ESLint JSON, Stylelint JSON or SARIF.
Arbitrary human-readable output is not supported; use input mode with a report script
or add a parser.

### 4. pre-push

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

Input mode requires the shell/CI step to continue after the linter's non-zero findings
exit. Use `--output-file`, `|| true`, or a separate CI step with `continue-on-error`.

### 5. CI

Input is the primary CI path because it supports sharding and existing report jobs:

```yaml
- run: eslint . --format json --output-file eslint.json || true
- run: >-
    pnpm exec diff-cov lint --report-file eslint.json
    --base "${{ github.event.pull_request.base.sha }}"
    --scope committed
    --fail-on error
    --github
```

`run` is also valid when the CI job has no separate lint step. Use `--scope committed`.

---

## Exit and error semantics

| Source       | Condition                                    | Result                                    |
| ------------ | -------------------------------------------- | ----------------------------------------- |
| `lint`       | Valid input                                  | Filter; exit `0`/`1` by findings          |
| `lint`       | Missing/empty/invalid input                  | Exit `2`                                  |
| `run` preset | Spawn error                                  | Exit `2`                                  |
| `run` preset | Valid report, exit `0` or lint-findings exit | Filter; do not propagate the command exit |
| `run` preset | Known fatal exit code                        | Exit `2`                                  |
| `run` preset | Missing/invalid report                       | Exit `2`                                  |
| `run` custom | Any exit code with a valid report            | Filter; do not propagate the command exit |
| `run` custom | Missing/empty/invalid report                 | Exit `2`                                  |

Preset fatal codes:

- ESLint: `2` is a configuration or internal error.
- Stylelint: `1`, `64`, `78` are fatal/usage/configuration errors; `2` means lint
  findings.
- oxlint: `1` is used for both findings and configuration errors. A valid SARIF report
  means findings; text on stdout or invalid JSON is an execution error.

`--verbose` prints the command exit code and the report source. The command's exit code
is never copied to the process exit code.

Adapters keep their existing parse error codes (`ESLINT_BAD_OUTPUT`,
`STYLELINT_BAD_OUTPUT`, `OXLINT_BAD_OUTPUT`). The CLI maps report and process failures
to exit `2`.

---

## Migration from 0.3.x

| Old                                    | New                                        |
| -------------------------------------- | ------------------------------------------ |
| `diff-cov eslint --input report.json`  | `diff-cov lint --report-file report.json`  |
| `diff-cov oxlint --input report.sarif` | `diff-cov lint --report-file report.sarif` |
| `diff-cov eslint --base stable`        | `diff-cov run eslint --base stable`        |
| `diff-cov oxlint --base stable`        | `diff-cov run oxlint --base stable`        |

Report format is detected from content; there is no format flag.
`--linter-arg` stays with presets. Custom commands put their arguments after `--`.

---

## Package and module changes

### `packages/core`

Already present: `collectStagedChanges()` and `staged` lint scope support. Keep them.

Add or update only what the shared filter needs. No process execution in core.

### `packages/eslint`

- Keep `format = 'eslint-json'`, `parse()`, `parseEslintJson()`.
- Export `defaultReportStream = 'stdout'`.
- Export `fatalExitCodes = [2]` for the preset runner.
- Remove `collect()`, `AdapterCommand`, `CollectOptions`, binary resolution and
  `spawnSync`.
- Remove collect tests. Keep parser tests.

### `packages/stylelint`

- Keep `format = 'stylelint-json'`, `parse()`, `parseStylelintJson()`.
- Export `defaultReportStream = 'stderr'`.
- Export `fatalExitCodes = [1, 64, 78]`.
- Remove `collect()`, binary resolution and `spawnSync`.
- Remove collect tests. Keep parser tests.

### `packages/oxlint`

- Keep `format = 'sarif'`, `parse()`, `parseOxlintSarif()`, `normalizeSarifUri()`.
- Export `defaultReportStream = 'stdout'`.
- Export no `fatalExitCodes`; the preset relies on report validity because oxlint uses
  exit `1` for both findings and configuration errors.
- Remove `collect()`, binary resolution and `spawnSync`.
- Remove collect tests. Keep SARIF tests.

### `packages/cli`

New modules:

- `src/lint/input.ts`: read a report from a path or stdin.
- `src/lint/filter.ts`: shared base/scope resolution, changed-line filtering,
  severity/output and exit code.
- `src/lint/adapters.ts`: map `eslint-json | stylelint-json | sarif` to parser
  metadata.
- `src/run/execute.ts`: spawn a command, capture the report, apply the exit semantics.
- `src/run/presets.ts`: build preset commands, resolve local binaries, append files.
- `src/run/report.ts`: stream selection, optional report-file reading and schema
  detection.
- `src/cli.ts`: register `lint` and `run`; remove `oxlint`, `eslint`, `stylelint`.

The shared filter stops duplicating logic between `lint` and `run`. `run` collects
findings, then calls the same function as `lint`.

---

## Implementation tasks

### Task 1: Freeze the adapter API

- Update the three adapter packages as described above.
- Update `tsconfig.base.json` only if exports change.
- Remove `collect` tests; add metadata assertions to parser tests.
- Run `pnpm --filter @diff-cov/eslint --filter @diff-cov/stylelint --filter @diff-cov/oxlint test`.

### Task 2: Extract the shared lint filter

- Move base/scope resolution, changed-line filtering, severity, output and exit code
  out of `runLint` into `src/lint/filter.ts`.
- Keep `--scope staged` behavior: no base resolution, `base: null`, `scope: staged`.
- Keep `--base all`: no diff filter, but `--fail-on` still applies.
- Add tests asserting both `lint` and `run` use the same summary/filter path.

### Task 3: Add format detection and `lint`

- Add `src/lint/detect.ts`:
  - `eslint-json`: array of objects with `filePath` and `messages`.
  - `stylelint-json`: array of objects with `source` and `warnings` or `parseErrors`.
  - `sarif`: object with `version` and `runs`.
  - `[]`: valid, no findings.
  - Anything else: `null`.
- Add `--report-file <path|->`.
- Read stdin when `--report-file -`.
- Reject empty input, missing files and invalid JSON with exit `2`.
- An undetectable report exits `2` and lists the accepted report shapes.
- Keep `--json`, `--github`, severity and fail-on behavior.
- Tests:
  - ESLint, Stylelint and SARIF reports from files, with no format flag.
  - empty array.
  - stdin for all three formats.
  - staged scope.
  - missing/invalid/undetectable input.
  - no adapter spawn.

### Task 4: Add `run` presets

- Add preset command builders for ESLint, Stylelint and oxlint.
- Resolve `node_modules/.bin/<tool>` then `PATH`; remove `npx -y`.
- Append `--linter-arg` values and positional files.
- Set the natural report stream per preset.
- Add `--run-cwd`; default the child cwd to `--cwd`.
- Apply preset fatal exit codes; ignore findings exit codes.
- Tests with fake executables:
  - argument order, format flags, files, linter args.
  - stdout/stderr capture.
  - non-zero findings exit with valid report.
  - fatal exit with no report.
  - missing binary error.
  - no npx fallback.

### Task 5: Add `run -- <command...>`

- Parse everything after `--` as the command argv.
- Spawn without a shell.
- Support `--report-stream stdout|stderr|auto` and `--report-file <path>`.
- Detect the report schema from the selected content.
- Resolution order: explicit file, then stream.
- Reject a pre-existing report file that the command did not update.
- Ignore command exit code when the report is valid.
- Return exit `2` for spawn errors, missing files and invalid reports, with the
  command exit code and an output excerpt.
- Tests:
  - `pnpm`-style command with appended files.
  - clean stdout and `--silent`.
  - Stylelint stderr.
  - explicit report file.
  - auto-detected format from stdout and stderr.
  - non-zero findings exit.
  - missing/invalid report.
  - undetectable report error.
  - paths containing spaces.

### Task 6: Rewire the CLI

- Remove `oxlint`, `eslint` and `stylelint` subcommands.
- Register `lint` and `run`.
- Keep shared flag parsing for `--cwd`, `--base`, `--scope`, `--json`, `--no-color`,
  `--verbose` before or after the subcommand.
- Reject `--scope staged` for coverage.
- Update `--help` examples.

### Task 7: Documentation and migration

- Rewrite `docs/lint.md` around input first, run second.
- Update `docs/cli.md`, `docs/ci.md`, `docs/configuration.md`,
  `docs/troubleshooting.md`, `README.md`, `packages/cli/README.md` and adapter READMEs.
- Add lint-staged, pre-push, CI and package-script examples from this plan.
- Document the report contract, autodetection, stream/file precedence and the
  "linter non-zero is not the gate" rule.
- Add a migration table.
- Update RFC 0001's status note to point at the new CLI.

### Task 8: Changeset

- Replace `.changeset/staged-scope-and-stylelint.md` with one changeset covering:
  - `lint` / `run` split.
  - input-first contract.
  - staged scope.
  - Stylelint adapter.
  - removal of the old subcommands and `collect()`.
- Use the repository's 0.x convention: minor bump for the fixed group, with a
  `BREAKING CHANGE` note in the changeset body.

---

## Test matrix

| Scenario                                        | Expected                                               |
| ----------------------------------------------- | ------------------------------------------------------ |
| `lint --report-file eslint.json`                | Auto-detects ESLint; filters changed lines             |
| `lint --report-file stylelint.json`             | Auto-detects Stylelint; filters changed lines          |
| `lint --report-file report.sarif`               | Auto-detects SARIF; filters changed lines              |
| `lint --report-file empty.json` (`[]`)          | Valid, no findings                                     |
| `lint --report-file -`                          | Reads stdin and auto-detects                           |
| `lint --report-file missing`                    | Exit 2                                                 |
| `lint --report-file invalid`                    | Exit 2 with supported formats                          |
| `lint --report-file undetectable.json`          | Exit 2 with supported formats                          |
| `lint` with no changed lines and a bad report   | Exit 2; input is validated first                       |
| `run` with no changed lines                     | Exit 0; command and report are skipped                 |
| `run eslint`                                    | Builds `eslint ... --format json`, parses stdout       |
| `run stylelint`                                 | Builds `stylelint ... --formatter json`, parses stderr |
| `run oxlint`                                    | Builds `oxlint ... --format sarif`, parses stdout      |
| `run eslint` with full-repo findings            | Filters unchanged lines; does not propagate exit 1     |
| `run eslint` with config error (exit 2)         | Exit 2                                                 |
| `run stylelint` with config error (exit 78)     | Exit 2                                                 |
| `run -- pnpm run lint:report`                   | Auto-detects from stdout or stderr                     |
| `run --report-file report.json -- <command>`    | Reads the report file after the command                |
| Existing report file, command writes nothing    | Exit 2; stale report rejected                          |
| Custom command failure with output              | Exit 2; output excerpt is shown                        |
| Missing `--run-cwd`                             | Exit 2; working directory error                        |
| `run` from `--cwd packages/app`                 | Child cwd is the package; root binary fallback works   |
| Custom command exits non-zero with valid report | Filtered normally                                      |
| Custom command exits non-zero without report    | Exit 2                                                 |
| lint-staged appends files to preset             | Files reach the linter                                 |
| lint-staged appends files to custom command     | Files reach the command                                |
| Paths with spaces                               | Passed as argv, no shell                               |
| `--scope staged` with no remote                 | Works; base is null                                    |
| `--scope staged` with `--base all`              | Staged still filters                                   |
| Coverage `--scope staged`                       | Exit 2                                                 |

---

## Acceptance criteria

- `diff-cov lint` never runs a linter.
- A normal input user never has to know what SARIF is: `lint --report-file report` detects
  the schema.
- `diff-cov run` supports all three presets and arbitrary commands after `--`.
- lint-staged works with presets and with package scripts.
- pre-push works with either run mode or input mode.
- CI works with input mode and sharding.
- A full-repository lint failure caused by findings does not fail the gate when no
  changed line intersects a finding.
- A real linter/command failure exits `2`.
- No `npx -y` fallback remains.
- Existing coverage behavior is unchanged, except that `--scope staged` is rejected.
- Documentation contains runnable examples for every usage pattern.

---

## Out of scope

- Multiple reports in one invocation. Run `lint` once per report.
- Custom text parsers. Use a supported report format or add an adapter.
- Auto-fix. `run` does not pass `--fix`; users can add it through `--linter-arg`, but
  the diff is computed before the linter rewrites files, so it is intentionally not
  recommended.
- Remote report fetching.
- Renaming `@diff-cov/oxlint` to `@diff-cov/sarif`. SARIF is detected by content, but
  the package rename is deferred.
