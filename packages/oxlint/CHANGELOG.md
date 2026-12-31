# @diff-cov/oxlint

## 0.6.0

### Patch Changes

- Updated dependencies [f49205e]
  - @diff-cov/core@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies
  - @diff-cov/core@0.5.0

## 0.4.0

### Minor Changes

- e82c744: BREAKING CHANGE: replace the `oxlint`, `eslint` and `stylelint` subcommands with
  an input-first `lint` command and an optional `run` command.

  - `diff-cov lint --report-file <path|->` reads an existing report and never runs a
    linter. Relative report paths are resolved from `--cwd`. The report schema is
    detected from the content: ESLint JSON,
    Stylelint JSON, SARIF, or an empty array. There is no format flag. Missing, empty,
    invalid or undetectable input exits `2` and lists the accepted shapes.
  - `diff-cov run <eslint|oxlint|stylelint> [files...]` builds the preset command,
    resolves `node_modules/.bin/<tool>` (child cwd, then repo root) then `PATH`,
    captures the natural report stream, and uses the same filtering pipeline as
    `lint`. The child cwd is `--cwd` by default; `--run-cwd` overrides it. The old
    `npx -y` fallback is removed.
  - `diff-cov run [options] -- <command...>` spawns a custom command without a shell,
    reads `--report-stream stdout|stderr|auto` or `--report-file <path>`, and detects
    the report schema from the content. A non-zero command exit is ignored when a
    valid report exists. An existing `--report-file` that the command does not update
    is rejected as stale.
  - The linter's findings exit is not the gate. A valid report is filtered even when
    the linter exits non-zero because the repository has pre-existing findings. Known
    fatal exits (ESLint `2`; Stylelint `1`, `64`, `78`) and missing/invalid reports
    exit `2`.
  - `--scope staged` compares `HEAD` with the index, ignores `--base`, reports a null
    base, and works without a remote. Coverage rejects it.
  - Add the `@diff-cov/stylelint` parser.
  - The adapter packages now only parse reports. `collect()`, `AdapterCommand`,
    `CollectOptions`, binary resolution and process spawning are removed.

### Patch Changes

- Updated dependencies [e82c744]
  - @diff-cov/core@0.4.0

## 0.3.1

### Patch Changes

- 3181412: Refresh the public documentation and package descriptions. The CLI README now
  leads with both gates, new guides cover coverage, lint, CI, configuration and
  troubleshooting, and the legacy reporters are marked as legacy.
- Updated dependencies [3181412]
  - @diff-cov/core@0.3.1

## 0.3.0

### Minor Changes

- 24128f1: Add diff-scoped lint checks for oxlint and ESLint. The new `diff-cov oxlint` and
  `diff-cov eslint` subcommands report only findings whose source range intersects
  the lines a change adds or modifies. `--severity` controls the report and
  `--fail-on` controls the exit code; `--input` reads an existing SARIF or ESLint
  JSON report.

### Patch Changes

- Updated dependencies [24128f1]
- Updated dependencies [b216a75]
  - @diff-cov/core@0.3.0
