# @diff-cov/core

Git diff and changed-line primitives for diff-scoped quality checks.

This is the library behind `@diff-cov/cli`, `@diff-cov/oxlint`,
`@diff-cov/eslint`, `@diff-cov/stylelint` and the legacy reporters. It resolves a
base, collects the head-side added and modified lines, parses lcov/Cobertura
reports, and exposes a shared `Finding` model plus range intersection for lint
results.

## Changed lines

```ts
import { collectChanges, resolveBase, runGit } from '@diff-cov/core'

const base = await resolveBase(process.cwd(), 'stable')
const changes = await collectChanges(process.cwd(), base, { scope: 'worktree' })

for (const file of changes) {
  console.log(file.path, [...file.added])
}
```

## Coverage

```ts
import { collectDiffCoverage, parseLcov } from '@diff-cov/core'
import { readFile } from 'node:fs/promises'

const coverage = parseLcov(await readFile('coverage/lcov.info', 'utf8'), {
  root: process.cwd(),
  projectRoot: process.cwd(),
  reportDir: 'coverage',
})

const report = await collectDiffCoverage({
  cwd: process.cwd(),
  base: 'origin/main',
  scope: 'committed',
  coverage,
})

console.log(report.totals)
```

## Lint findings

```ts
import { buildChangedLineIndex, intersectsChangedLines, type Finding } from '@diff-cov/core'

const changed = buildChangedLineIndex(changes)
const findings: Finding[] = [
  {
    file: 'src/a.ts',
    startLine: 10,
    endLine: 10,
    rule: 'no-console',
    severity: 'error',
    message: 'Unexpected console statement.',
  },
]

console.log(findings.filter((finding) => intersectsChangedLines(finding, changed)))
```

The coverage metric is defined in
[docs/metric.md](https://github.com/aprilandjan/diff-cov/blob/main/docs/metric.md).

MIT licensed.
