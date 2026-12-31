# Coverage gate

The coverage gate answers one question: **are the executable lines this change adds
or modifies covered by tests?**

It reads the coverage report your test runner already produces. It does not run the
tests and it does not measure a repository-wide percentage.

## What counts

- Added and modified lines on the head side of the diff.
- A modified line is a `-old` / `+new` pair; the `+new` line counts.
- Deleted lines, context lines, comments, type-only declarations and lines the
  coverage tool does not instrument do not count.
- A file absent from the coverage report is skipped, not failed.

The full metric is in [metric.md](metric.md).

## Set up the report

The report is the source of truth. Configure the coverage tool to include every
source file, including files no test imports yet; they appear with zero hits.

### Vitest

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      reporter: ['lcov'],
    },
  },
})
```

```bash
pnpm exec vitest run --coverage
```

### Jest

```js
// jest.config.js
module.exports = {
  collectCoverageFrom: ['src/**/*.{js,ts,tsx}'],
  coverageReporters: ['text', 'lcov'],
}
```

```bash
pnpm exec jest --coverage
```

## Run the gate

```bash
pnpm exec diff-cov
```

Defaults:

- report: `coverage/lcov.info` (lcov or Cobertura)
- base: `auto`
- scope: `committed`
- threshold: 90

Common invocations:

```bash
# include uncommitted and untracked changes
pnpm exec diff-cov --scope worktree

# branch against trunk instead of the closest remote ancestor
pnpm exec diff-cov --base stable

# CI: use the PR/MR target branch from GITHUB_BASE_REF, GitLab, Jenkins, etc.
pnpm exec diff-cov --base target --scope committed

# a specific comparison point
pnpm exec diff-cov --base origin/main

# strict: every changed executable line must be covered
pnpm exec diff-cov --threshold 100 --per-file-threshold 100
```

## Thresholds

`--threshold` is the overall percentage for the change. `--per-file-threshold`
applies to each changed file. Both are exact ratios, not rounded display values.

Use `--advisory` while rolling out the gate: it prints a failure but exits `0`.
Keep the blocking check in CI or pre-push.

## Report

```text
Diff coverage 87.5% (28/32)  FAIL
Threshold: 90% total
Base: origin/main (merge-base 4f2a1c9, 3 commit(s) behind)
Scope: committed · coverage coverage/lcov.info

src/features/cart/total.ts
  12/14  85.7%  missing 42, 57

src/api/client.ts
  8/8  100.0%

2 file(s) · 32 measured line(s) · 28 covered · 4 uncovered · 3 uninstrumented
```

`--json` prints the same model as JSON. `--report <path>` writes it to a file.

## The report is the source of truth

Only files present in the coverage report are measured. A changed file absent from
the report is skipped, not failed. If you want an untested new file to be measured,
make the coverage run include it with zero hits (`coverage.include` for Vitest,
`collectCoverageFrom` for Jest).

A file that **is** in the report but whose changed lines have zero hits counts as
uncovered and can fail the threshold.

## Configuration file

The coverage command reads `diff-cov.config.mjs`, `diff-cov.config.js`,
`diff-cov.config.cjs`, or `package.json#diffCov`:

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

CLI flags override the config file. See [configuration](configuration.md).

## Exit codes

| Code | Meaning                                                              |
| ---- | -------------------------------------------------------------------- |
| `0`  | Passed, or no measurable changed lines                               |
| `1`  | Below the threshold                                                  |
| `2`  | Configuration, usage, or git error                                   |
| `3`  | Coverage report missing, unreadable, or older than the changed files |

## Monorepos

The CLI measures changes under its working directory. In a monorepo,
`cd packages/app && pnpm exec diff-cov` checks that package, not its siblings.
The coverage report must use paths the CLI can resolve from that directory.

## Limitations

- Line coverage only. Branch coverage of changed lines is a separate metric.
- Multi-line statements are attributed to their opening line by the coverage tool.
  A change that only touches a continuation line may be counted as uninstrumented.
- The coverage report must refer to the same source revision as the diff. The CLI
  checks report freshness; `--allow-stale` bypasses it.
- Generated bundles and source maps are not resolved. The report must contain source
  paths.
- A changed file absent from the report is skipped. Configure the coverage run to
  include it if you want it measured.
