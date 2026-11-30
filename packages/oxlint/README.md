# @diff-cov/oxlint

SARIF parser for [diff-cov](https://github.com/aprilandjan/diff-cov).

The package only parses reports. It does not spawn oxlint. `@diff-cov/cli` includes
it; you do not add it separately.

```bash
pnpm add -D @diff-cov/cli oxlint
pnpm exec oxlint . --format sarif > oxlint.sarif || true
pnpm exec diff-cov lint --report-file oxlint.sarif --base stable --fail-on error
```

SARIF output requires oxlint 1.63 or newer.

The parser reads standard SARIF from oxlint or any other SARIF producer. It returns
`Finding[]` for results that have a rule id and a physical location, normalizing
`file://` URIs and percent escapes. The CLI makes paths repository-relative and keeps
only findings whose range intersects a changed line.

Exports:

- `format = 'sarif'`
- `defaultReportStream = 'stdout'`
- `parse(content)`
- `parseOxlintSarif(input)`
- `normalizeSarifUri(uri)`

There are no fatal exit codes: oxlint uses exit `1` for both findings and
configuration errors, so the `run` preset relies on report validity.

See the [lint guide](https://github.com/aprilandjan/diff-cov/blob/main/docs/lint.md).

MIT licensed.
