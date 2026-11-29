# Configuration

## Coverage gate

No config is required. The defaults are:

- report: `coverage/lcov.info` (plus Cobertura defaults)
- base: `auto`
- scope: `committed`
- threshold: 90
- advisory: false
- allowStale: false

Optional config lives in one of these files at the working directory, or at the
repository root when the CLI runs from a subdirectory:

- `diff-cov.config.mjs`
- `diff-cov.config.js`
- `diff-cov.config.cjs`
- `package.json#diffCov`

```js
export default {
  base: 'auto',
  scope: 'committed',
  coverage: ['coverage/lcov.info'],
  threshold: 90,
  perFileThreshold: 0,
  allowStale: false,
  includeUntracked: true,
  advisory: false,
  report: null,
}
```

| Key                | Type                      | Meaning                                             |
| ------------------ | ------------------------- | --------------------------------------------------- |
| `base`             | string                    | `auto`, `stable`, or an explicit ref                |
| `scope`            | `committed` \| `worktree` | Which side of the working tree counts               |
| `coverage`         | string[]                  | Report paths or globs                               |
| `threshold`        | number                    | Overall percentage, 0–100                           |
| `perFileThreshold` | number                    | Per-file percentage, 0–100                          |
| `perFile`          | number                    | Deprecated alias for `perFileThreshold`             |
| `allowStale`       | boolean                   | Accept a report older than the changed files        |
| `includeUntracked` | boolean                   | Include untracked files in `worktree` scope         |
| `advisory`         | boolean                   | Print failures but exit `0`                         |
| `report`           | string \| null            | Write the JSON report to this path; `null` disables |

CLI flags override the config file.

## Lint gate

Lint has no `diff-cov` config file. Use flags:

```bash
diff-cov oxlint --base stable --scope worktree --fail-on error
```

Rules, plugins, ignore patterns, parser settings and target directories belong to
the linter's own configuration (`.oxlintrc.json`, `oxlint.config.ts`,
`eslint.config.js`, and so on). DiffCov does not read or merge them.

## Environment

DiffCov does not read environment variables for its own behavior. CI systems pass
the base SHA through the shell, for example:

```bash
diff-cov oxlint --base "$GITHUB_BASE_SHA" --scope committed
```

The linter itself may read its own environment; DiffCov passes the process
environment through unchanged.
