# @diff-cov/oxlint

Oxlint adapter for [diff-cov](https://github.com/aprilandjan/diff-cov).

This package is installed with `@diff-cov/cli`; you do not add it separately. The
project still needs its own `oxlint` binary.

```bash
pnpm add -D @diff-cov/cli oxlint
pnpm exec diff-cov oxlint --base stable --fail-on error
```

The adapter runs `oxlint <args> . --format sarif`, parses the SARIF regions, and
returns `Finding[]` with paths relative to the working directory. The CLI makes
them repository-relative and keeps only findings whose range intersects a changed
line.

`parse` and `collect` are exported for programmatic use. `--input report.sarif`
reads an existing report without spawning oxlint.

See the [lint guide](https://github.com/aprilandjan/diff-cov/blob/main/docs/lint.md).

MIT licensed.
