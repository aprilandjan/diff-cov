# @diff-cov/eslint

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
