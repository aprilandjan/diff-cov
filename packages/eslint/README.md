# @diff-cov/eslint

ESLint JSON parser for [diff-cov](https://github.com/aprilandjan/diff-cov).

The package only parses reports. It does not spawn ESLint. `@diff-cov/cli` includes
it; you do not add it separately.

```bash
pnpm add -D @diff-cov/cli eslint
pnpm exec eslint . --format json > eslint.json || true
pnpm exec diff-cov lint --report-file eslint.json --base stable --fail-on error
```

`parse(content, { cwd })` returns `Finding[]` with paths relative to `cwd`. The CLI
makes them repository-relative and keeps only findings whose range intersects a
changed line. The parser understands `eslint --format json`, including fatal parse
errors (`ruleId: null`, `fatal: true`) and plugin rule ids.

Exports:

- `format = 'eslint-json'`
- `defaultReportStream = 'stdout'`
- `fatalExitCodes = [2]`
- `parse(content, { cwd })`
- `parseEslintJson(input, { cwd })`

See the [lint guide](https://github.com/aprilandjan/diff-cov/blob/main/docs/lint.md).

MIT licensed.
