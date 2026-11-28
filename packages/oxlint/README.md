# @diff-cov/oxlint

Oxlint adapter for [`diff-cov`](https://github.com/aprilandjan/diff-cov).

```bash
pnpm add -D @diff-cov/cli @diff-cov/oxlint
pnpm exec diff-cov oxlint --base stable --fail-on error
```

The adapter runs `oxlint <args> . --format sarif`, parses the SARIF regions, and
returns `Finding[]` with paths relative to the working directory. The CLI turns
those into repository-relative paths and keeps only findings whose range
intersects a changed line.

`parse` and `collect` are exported for programmatic use. `--input report.sarif`
reads an existing report without spawning oxlint.

MIT licensed.
