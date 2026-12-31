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
| `base`             | string                    | `auto`, `stable`, `target`, or an explicit ref      |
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

`lint` and `run` read `base` from the same config files, and preset runs also read
`worsenOnly`:

```js
export default {
  base: 'target', // CLI --base, then config.base, then "stable" for lint/run
  worsenOnly: true, // default for presets; false disables, or list rule IDs
}
```

| Key          | Type                | Meaning                                                 |
| ------------ | ------------------- | ------------------------------------------------------- |
| `base`       | string              | `auto`, `stable`, `target`, or an explicit ref          |
| `worsenOnly` | boolean \| string[] | Compare aggregate lint rules against the base by metric |

`base: 'target'` reads the PR/MR target branch from common CI environment variables
and falls back to `stable` with a warning locally. `worsenOnly: ['max-lines',
'complexity']` limits the comparison to those built-in rules. The default for
presets is `true`. Explicit `--base`, `--worsen-only` and `--no-worsen-only` flags
override the config file. Other config keys do not affect the lint gate.

```bash
diff-cov run eslint --base stable --scope worktree --fail-on error
diff-cov run stylelint --scope staged --fail-on error
diff-cov lint --report-file eslint.json --scope staged --fail-on error
```

`--scope staged` is index-only and ignores `--base`; it is what lint-staged should
use. Coverage does not accept it. See the [lint guide](lint.md#worsen-only-aggregate-rules)
for which rules are aggregate and how comparison works.

Report input is content-detected; there is no format key or format flag. Rules,
plugins, ignore patterns, parser settings and target directories belong to the
linter's own configuration (`.oxlintrc.json`, `oxlint.config.ts`,
`eslint.config.js`, `stylelint.config.js`, and so on). DiffCov does not read or
merge them.

## Environment

DiffCov does not read environment variables for its own behavior. CI systems pass
the base SHA through the shell, for example:

```bash
diff-cov run oxlint --base "$GITHUB_BASE_SHA" --scope committed
```

The linter itself may read its own environment; `run` passes the process environment
through unchanged, and `lint` reads only the report file or stdin.
