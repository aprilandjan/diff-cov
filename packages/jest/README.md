# @diff-cov/jest

Jest reporter for diff coverage.

```bash
pnpm add -D @diff-cov/jest
```

```js
// jest.config.js
module.exports = {
  collectCoverageFrom: ['src/**/*.{js,ts,tsx}'],
  reporters: ['default', ['@diff-cov/jest', { threshold: 90, failOnError: true }]],
}
```

The reporter reads Jest's in-memory `coverageMap`, not the lcov file. It diffs
the worktree against the base, so committed, staged, unstaged, and untracked
changes all count.

It is report-only by default. `failOnError: true` sets a non-zero exit code when
the threshold fails.

Options: `base`, `threshold`, `perFileThreshold`, `failOnError`,
`enabledInWatch`, `config`, `report`.

The coverage map is the source of truth: changed files that Jest did not
instrument are skipped. Use `collectCoverageFrom` to include untested source
files with zero hits.

Supports Jest 29 and 30.

MIT licensed.
