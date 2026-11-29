---
'@diff-cov/core': minor
'@diff-cov/cli': minor
'@diff-cov/oxlint': minor
'@diff-cov/eslint': minor
---

Add diff-scoped lint checks for oxlint and ESLint. The new `diff-cov oxlint` and
`diff-cov eslint` subcommands report only findings whose source range intersects
the lines a change adds or modifies. `--severity` controls the report and
`--fail-on` controls the exit code; `--input` reads an existing SARIF or ESLint
JSON report.
