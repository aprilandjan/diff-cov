# @diff-cov/stylelint

Stylelint JSON parser for [diff-cov](https://github.com/aprilandjan/diff-cov).

The package only parses reports. It does not spawn Stylelint. `@diff-cov/cli`
includes it; you do not add it separately.

```bash
pnpm add -D @diff-cov/cli stylelint
pnpm exec stylelint "**/*.css" --formatter json --output-file stylelint.json || true
pnpm exec diff-cov lint --report-file stylelint.json --base stable --fail-on error
```

Stylelint writes its JSON report to stderr, but `lint` reads the content from a file
or stdin and detects the schema, so the origin does not matter. The parser maps
`warnings[]` to findings with their rule, severity and inclusive line range, and
`parseErrors[]` to `parse-error` findings. Results marked `ignored: true` are
skipped.

Exports:

- `format = 'stylelint-json'`
- `defaultReportStream = 'stderr'`
- `fatalExitCodes = [1, 64, 78]`
- `parse(content, { cwd })`
- `parseStylelintJson(input, { cwd })`

See the [lint guide](https://github.com/aprilandjan/diff-cov/blob/main/docs/lint.md).

MIT licensed.
