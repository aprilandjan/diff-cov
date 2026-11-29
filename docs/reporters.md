# Legacy reporters

> **Legacy.** The reporter packages are kept for existing setups. New projects
> should use the CLI coverage gate: run the tests with coverage, then
> `diff-cov`. See [coverage](coverage.md).

The reporters read the runner's in-memory coverage map instead of an lcov file and
diff the **worktree** against the base. Committed, staged, unstaged and untracked
changes all count. They are report-only by default.

## Vitest 4

```bash
pnpm add -D @diff-cov/vitest
```

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config'
import DiffCovReporter from '@diff-cov/vitest'

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      reporter: ['lcov'],
    },
    reporters: ['default', new DiffCovReporter()],
  },
})
```

To enforce the threshold:

```ts
new DiffCovReporter({ threshold: 90, failOnError: true })
```

The string form also works because Vitest instantiates the reporter:

```ts
reporters: ['default', ['@diff-cov/vitest', { threshold: 90, failOnError: true }]]
```

Options: `base`, `threshold`, `perFileThreshold`, `failOnError`, `enabledInWatch`,
`config`, `report`.

Requires Vitest 4. Uses the `auto` base by default.

## Jest 29/30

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

Jest instantiates the reporter from the package name, so there is no `new`.
`collectCoverageFrom` makes untested files appear with zero hits.

Options: `base`, `threshold`, `perFileThreshold`, `failOnError`, `enabledInWatch`,
`config`, `report`.

## Why they are legacy

The reports duplicate the coverage metric and only work inside the runner. The CLI
reads the same lcov/Cobertura report, works with any runner that can produce one,
and keeps a single gate implementation. The reporter packages are no longer part of
the active version group and are not published with new releases.
