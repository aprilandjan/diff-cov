# @diff-cov/cli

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
