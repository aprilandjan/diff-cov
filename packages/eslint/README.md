# @diff-cov/eslint

ESLint adapter for [`diff-cov`](https://github.com/aprilandjan/diff-cov).

```bash
pnpm add -D @diff-cov/cli @diff-cov/eslint
pnpm exec diff-cov eslint --base stable --fail-on error
```

The adapter runs `eslint <args> . --format json`, parses the messages, and
returns `Finding[]` with paths relative to the working directory. The CLI turns
those into repository-relative paths and keeps only findings whose range
intersects a changed line.

`parse` and `collect` are exported for programmatic use. `--input report.json`
reads an existing report without spawning ESLint. Plugins such as
`eslint-plugin-boundaries` are covered automatically because their diagnostics
travel through ESLint's JSON output.

MIT licensed.
