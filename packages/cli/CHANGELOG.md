# @diff-cov/cli

## 0.6.0

### Minor Changes

- f49205e: Add `--base target` to resolve the CI PR/MR target branch automatically.

  - `detectCiTargetBranch` reads `GITHUB_BASE_REF`, GitLab, Jenkins, CODING,
    Bitbucket and Azure Pipelines target branch variables, stripping optional
    `refs/heads/` or `refs/remotes/` prefixes.
  - `resolveBase(..., 'target')` prefers `origin/<branch>`, then a unique remote ref,
    then a remote-prefixed ref, then a local branch. A missing target branch exits `2`
    with a `git fetch` hint; locally it falls back to `stable` with a warning.
    Shallow clones work when the target ref and merge-base are present.
  - `diff-cov lint` and `diff-cov run` now honor `base` from `diff-cov.config.*` or
    `package.json#diffCov` when `--base` is omitted (CLI flag, then config, then
    `stable`). The target fallback warning appears in text output, JSON
    `summary.warning`, and GitHub annotation stderr.

### Patch Changes

- Updated dependencies [f49205e]
  - @diff-cov/core@0.6.0
  - @diff-cov/eslint@0.6.0
  - @diff-cov/oxlint@0.6.0
  - @diff-cov/stylelint@0.6.0

## 0.5.0

### Minor Changes

- Add worsen-only filtering for aggregate lint rules in `diff-cov run` presets.

  - Compare `max-lines`, `max-classes-per-file`, `complexity`,
    `sonarjs/cognitive-complexity`, `max-lines-per-function`, `max-statements`,
    `max-depth` and `max-params` metrics against the base version instead of using
    line intersection. New or worsened findings are reported with a delta; unchanged
    or improved findings are suppressed.
  - Lazily scan the base contents in a temporary overlay, preserving relative linter
    configs and paths and stripping mutating or output flags.
  - Add `--worsen-only` / `--no-worsen-only` and the `worsenOnly` config option
    (`true`, `false`, or an array of rule IDs). Presets default to enabled.
  - Record diff hunks in `parseDiff`, add `mapHeadSpanToBase`, and expose the
    aggregate rule registry and finding filter from `@diff-cov/core`.

### Patch Changes

- Updated dependencies
  - @diff-cov/core@0.5.0
  - @diff-cov/eslint@0.5.0
  - @diff-cov/oxlint@0.5.0
  - @diff-cov/stylelint@0.5.0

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
  - @diff-cov/eslint@0.4.0
  - @diff-cov/oxlint@0.4.0
  - @diff-cov/stylelint@0.4.0

## 0.3.1

### Patch Changes

- 3181412: Refresh the public documentation and package descriptions. The CLI README now
  leads with both gates, new guides cover coverage, lint, CI, configuration and
  troubleshooting, and the legacy reporters are marked as legacy.
- Updated dependencies [3181412]
  - @diff-cov/core@0.3.1
  - @diff-cov/oxlint@0.3.1
  - @diff-cov/eslint@0.3.1

## 0.3.0

### Minor Changes

- 24128f1: Add diff-scoped lint checks for oxlint and ESLint. The new `diff-cov oxlint` and
  `diff-cov eslint` subcommands report only findings whose source range intersects
  the lines a change adds or modifies. `--severity` controls the report and
  `--fail-on` controls the exit code; `--input` reads an existing SARIF or ESLint
  JSON report.

### Patch Changes

- b216a75: Align the published versions with the Node 20 floor. The CLI now uses
  commander 14, which supports Node 20.
- Updated dependencies [24128f1]
- Updated dependencies [b216a75]
  - @diff-cov/core@0.3.0
  - @diff-cov/oxlint@0.3.0
  - @diff-cov/eslint@0.3.0

## 0.2.0

### Minor Changes

- f2c4570: The coverage report is now the source of truth. Changed files absent from the
  report are skipped instead of failing, and `missing`, `include`, and `exclude`
  are removed from the public config and CLI. Base modes are now `auto` (default),
  `stable`, or an explicit ref; `new` and `--push` are removed.

### Patch Changes

- Updated dependencies [f2c4570]
  - @diff-cov/core@0.2.0

## 0.1.1

### Patch Changes

- ad8978c: Validate the trusted publishing release workflow.
- Updated dependencies [ad8978c]
  - @diff-cov/core@0.1.1
