# Diff-Scoped Lint Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `diff-cov oxlint` and `diff-cov eslint` so a change is gated only on the lint findings its own lines cover.

**Architecture:** `@diff-cov/core` keeps the git/diff layer and gains a shared `Finding` model plus range-intersection helpers. `@diff-cov/oxlint` and `@diff-cov/eslint` are thin adapters that spawn the linter and normalize SARIF/JSON into `Finding[]`. `@diff-cov/cli` resolves the base, filters findings, formats output and owns the exit code.

**Tech Stack:** Node 20+, TypeScript (NodeNext), tsup, Vitest 4.1.9, commander.

**Spec:** `docs/rfc/0001-diff-scoped-lint.md`

## Global Constraints

- Node.js `>=20`; package `engines` must stay `>=20`.
- Packages build ESM + CJS via tsup with `target: 'node20'`.
- Every package has `build`, `test`, `typecheck` scripts and is tested with Vitest.
- No new runtime dependencies. Use `node:child_process`, `node:fs`, `node:path`, `node:url`.
- `Finding.file` is always a repository-relative POSIX path.
- Line numbers are 1-based and inclusive.
- Defaults: `base=stable`, `scope=worktree`, `severity=warning`, `failOn=error`.
- Exit codes: `0` clean, `1` blocking findings, `2` usage/git/linter/input error.
- Do not modify `packages/vitest`, `packages/jest`, the coverage report model, or `docs/metric.md`.
- Do not add `--fix` or any command that rewrites source files.
- Code and docs in English; commit messages follow Conventional Commits.
- Prettier config: no semicolons, single quotes, trailing commas, print width 100.

## Review Focus

- A finding whose `endLine` is missing, zero, or lower than `startLine`.
- SARIF results and ESLint messages without a location or without a line.
- Paths containing spaces, percent escapes, `file://`, or absolute paths.
- `--base all` must not disable `--fail-on`.
- `--severity error` must not leave invisible warnings able to block.
- A repository with no remote must fall back to `all`, with a warning, not crash.
- `worktree` must see uncommitted edits; `committed` must not.
- The root `diff-cov` coverage command must keep working after subcommands are added.

---

### Task 1: Core Finding model and changed-line intersection

**Files:**

- Create: `packages/core/src/findings.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/test/findings.test.ts`

**Interfaces:**

- Produces:
  - `type Severity = 'error' | 'warning'`
  - `interface Finding { file: string; startLine: number; endLine: number; startColumn?: number; endColumn?: number; rule: string; severity: Severity; message: string }`
  - `type ChangedLineIndex = Map<string, Set<number>>`
  - `buildChangedLineIndex(files: ChangedFile[]): ChangedLineIndex`
  - `intersectsChangedLines(finding: Finding, index: ChangedLineIndex): boolean`
  - `severityRank(severity: Severity): 1 | 2`
  - `meetsSeverity(finding: Finding, minimum: Severity): boolean`
  - `hasBlockingFindings(findings: Finding[], failOn: Severity | 'none'): boolean`

- [ ] **Step 1: Write the failing test**

Create `packages/core/test/findings.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import {
  buildChangedLineIndex,
  hasBlockingFindings,
  intersectsChangedLines,
  meetsSeverity,
  severityRank,
  type Finding,
} from '../src/findings.js'
import type { ChangedFile } from '../src/types.js'

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    file: 'src/a.ts',
    startLine: 10,
    endLine: 10,
    rule: 'no-console',
    severity: 'error',
    message: 'Unexpected console statement.',
    ...overrides,
  }
}

const changed: ChangedFile[] = [{ path: 'src/a.ts', status: 'modified', added: new Set([10, 11]) }]

describe('findings', () => {
  it('matches a finding whose start line changed', () => {
    expect(intersectsChangedLines(finding(), buildChangedLineIndex(changed))).toBe(true)
  })

  it('matches a multi-line finding when any line in the range changed', () => {
    const index = buildChangedLineIndex([
      { path: 'src/a.ts', status: 'modified', added: new Set([11]) },
    ])
    expect(intersectsChangedLines(finding({ startLine: 8, endLine: 12 }), index)).toBe(true)
  })

  it('does not match a finding on an unchanged line', () => {
    expect(
      intersectsChangedLines(
        finding({ startLine: 20, endLine: 20 }),
        buildChangedLineIndex(changed),
      ),
    ).toBe(false)
  })

  it('does not match a finding in another file', () => {
    expect(
      intersectsChangedLines(finding({ file: 'src/b.ts' }), buildChangedLineIndex(changed)),
    ).toBe(false)
  })

  it('ranks severities and applies thresholds', () => {
    expect(severityRank('error')).toBe(2)
    expect(severityRank('warning')).toBe(1)
    expect(meetsSeverity(finding({ severity: 'warning' }), 'warning')).toBe(true)
    expect(meetsSeverity(finding({ severity: 'warning' }), 'error')).toBe(false)
  })

  it('finds blocking findings according to fail-on', () => {
    const findings = [finding({ severity: 'warning', startLine: 11 })]
    expect(hasBlockingFindings(findings, 'error')).toBe(false)
    expect(hasBlockingFindings(findings, 'warning')).toBe(true)
    expect(hasBlockingFindings(findings, 'none')).toBe(false)
  })
})
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `pnpm --filter @diff-cov/core test`
Expected: FAIL — cannot resolve `../src/findings.js`.

- [ ] **Step 3: Implement `packages/core/src/findings.ts`**

```ts
import type { ChangedFile } from './types.js'

export type Severity = 'error' | 'warning'

export interface Finding {
  file: string
  startLine: number
  endLine: number
  startColumn?: number
  endColumn?: number
  rule: string
  severity: Severity
  message: string
}

export type ChangedLineIndex = Map<string, Set<number>>

export function buildChangedLineIndex(files: ChangedFile[]): ChangedLineIndex {
  const index: ChangedLineIndex = new Map()
  for (const file of files) index.set(file.path, file.added)
  return index
}

export function intersectsChangedLines(finding: Finding, index: ChangedLineIndex): boolean {
  const lines = index.get(finding.file)
  if (!lines?.size) return false
  const start = Math.min(finding.startLine, finding.endLine)
  const end = Math.max(finding.startLine, finding.endLine)
  for (const line of lines) {
    if (line >= start && line <= end) return true
  }
  return false
}

export function severityRank(severity: Severity): 1 | 2 {
  return severity === 'error' ? 2 : 1
}

export function meetsSeverity(finding: Finding, minimum: Severity): boolean {
  return severityRank(finding.severity) >= severityRank(minimum)
}

export function hasBlockingFindings(findings: Finding[], failOn: Severity | 'none'): boolean {
  if (failOn === 'none') return false
  return findings.some((finding) => meetsSeverity(finding, failOn))
}
```

- [ ] **Step 4: Export the new module**

Add to `packages/core/src/index.ts`:

```ts
export {
  buildChangedLineIndex,
  hasBlockingFindings,
  intersectsChangedLines,
  meetsSeverity,
  severityRank,
  type ChangedLineIndex,
  type Finding,
  type Severity,
} from './findings.js'
```

- [ ] **Step 5: Run the test and the package suite**

Run: `pnpm --filter @diff-cov/core test`
Expected: PASS, all tests green.

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/findings.ts packages/core/src/index.ts packages/core/test/findings.test.ts
git commit -m "feat(core): add finding model and changed-line intersection"
```

---

### Task 2: `@diff-cov/oxlint` package and SARIF parser

**Files:**

- Create: `packages/oxlint/package.json`
- Create: `packages/oxlint/tsup.config.ts`
- Create: `packages/oxlint/tsconfig.json`
- Create: `packages/oxlint/README.md`
- Create: `packages/oxlint/src/sarif.ts`
- Create: `packages/oxlint/src/index.ts`
- Test: `packages/oxlint/test/sarif.test.ts`
- Modify: `tsconfig.base.json` (add `@diff-cov/oxlint` path)

**Interfaces:**

- Produces:
  - `parseOxlintSarif(input: unknown): Finding[]`
  - `normalizeSarifUri(uri: string): string`
  - `name = 'oxlint'`
  - `parse(content: string): Finding[]` (re-exported through `src/index.ts`)

- [ ] **Step 1: Scaffold the package**

Create `packages/oxlint/package.json`:

```json
{
  "name": "@diff-cov/oxlint",
  "version": "0.1.0",
  "description": "Oxlint adapter for diff-scoped lint checks.",
  "type": "module",
  "license": "MIT",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/aprilandjan/diff-cov.git",
    "directory": "packages/oxlint"
  },
  "homepage": "https://github.com/aprilandjan/diff-cov#readme",
  "bugs": {
    "url": "https://github.com/aprilandjan/diff-cov/issues"
  },
  "keywords": ["lint", "diff", "oxlint"],
  "publishConfig": { "access": "public" },
  "main": "./dist/index.cjs",
  "module": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js",
      "require": "./dist/index.cjs"
    }
  },
  "files": ["dist", "README.md"],
  "engines": { "node": ">=20" },
  "scripts": {
    "build": "tsup",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@diff-cov/core": "workspace:*"
  },
  "devDependencies": {
    "tsup": "^9.0.0",
    "typescript": "^5.9.3",
    "vitest": "4.1.9"
  }
}
```

Create `packages/oxlint/tsup.config.ts`:

```ts
import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: true,
  target: 'node20',
  external: ['@diff-cov/core'],
})
```

Create `packages/oxlint/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "dist"
  },
  "include": ["src"]
}
```

Create `packages/oxlint/README.md`:

```markdown
# @diff-cov/oxlint

Oxlint adapter for diff-scoped lint checks.
```

Add the path to `tsconfig.base.json`:

```json
"@diff-cov/oxlint": ["./packages/oxlint/src/index.ts"]
```

Run `pnpm install` so the workspace links the new package.

- [ ] **Step 2: Write the failing parser test**

Create `packages/oxlint/test/sarif.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { normalizeSarifUri, parseOxlintSarif } from '../src/sarif.js'

const sarif = {
  version: '2.1.0',
  runs: [
    {
      results: [
        {
          ruleId: 'eslint(no-console)',
          level: 'error',
          message: { text: 'Unexpected console statement.' },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: 'src/a.ts' },
                region: { startLine: 3, startColumn: 1, endLine: 3, endColumn: 12 },
              },
            },
          ],
        },
        {
          ruleId: 'eslint(no-unused-vars)',
          level: 'warning',
          message: { text: 'unused' },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: 'src/a.ts' },
                region: { startLine: 6, endLine: 7 },
              },
            },
          ],
        },
        {
          ruleId: 'eslint(no-console)',
          message: { text: 'no location' },
          locations: [],
        },
        {
          level: 'error',
          message: { text: 'no rule' },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: 'src/a.ts' },
                region: { startLine: 9 },
              },
            },
          ],
        },
      ],
    },
  ],
}

describe('parseOxlintSarif', () => {
  it('maps results with locations into findings', () => {
    expect(parseOxlintSarif(sarif)).toEqual([
      {
        file: 'src/a.ts',
        startLine: 3,
        endLine: 3,
        startColumn: 1,
        endColumn: 12,
        rule: 'eslint(no-console)',
        severity: 'error',
        message: 'Unexpected console statement.',
      },
      {
        file: 'src/a.ts',
        startLine: 6,
        endLine: 7,
        rule: 'eslint(no-unused-vars)',
        severity: 'warning',
        message: 'unused',
      },
    ])
  })

  it('defaults a missing endLine to startLine', () => {
    const input = {
      runs: [
        {
          results: [
            {
              ruleId: 'r',
              message: { text: 'm' },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: 'a.ts' },
                    region: { startLine: 4 },
                  },
                },
              ],
            },
          ],
        },
      ],
    }
    expect(parseOxlintSarif(input)[0]?.endLine).toBe(4)
  })

  it('treats missing or unknown levels as warnings', () => {
    const input = {
      runs: [
        {
          results: [
            {
              ruleId: 'r',
              level: 'note',
              message: { text: 'm' },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: 'a.ts' },
                    region: { startLine: 1 },
                  },
                },
              ],
            },
          ],
        },
      ],
    }
    expect(parseOxlintSarif(input)[0]?.severity).toBe('warning')
  })

  it('normalizes file URIs and percent escapes', () => {
    expect(normalizeSarifUri('file:///repo/src/a.ts')).toBe('/repo/src/a.ts')
    expect(normalizeSarifUri('src/a%20b.ts')).toBe('src/a b.ts')
  })
})
```

- [ ] **Step 3: Run the test and confirm it fails**

Run: `pnpm --filter @diff-cov/oxlint test`
Expected: FAIL — cannot resolve `../src/sarif.js`.

- [ ] **Step 4: Implement `packages/oxlint/src/sarif.ts`**

```ts
import { fileURLToPath } from 'node:url'
import type { Finding, Severity } from '@diff-cov/core'

interface SarifRegion {
  startLine?: number
  endLine?: number
  startColumn?: number
  endColumn?: number
}

interface SarifLocation {
  physicalLocation?: {
    artifactLocation?: { uri?: string }
    region?: SarifRegion
  }
}

interface SarifResult {
  ruleId?: string
  level?: string
  message?: { text?: string }
  locations?: SarifLocation[]
}

interface SarifLog {
  runs?: Array<{ results?: SarifResult[] }>
}

export function normalizeSarifUri(uri: string): string {
  if (uri.startsWith('file://')) {
    try {
      return fileURLToPath(uri)
    } catch {
      // fall through to the string form
    }
  }
  return decodeURIComponent(uri).replace(/\\/g, '/')
}

export function parseOxlintSarif(input: unknown): Finding[] {
  const runs = (input as SarifLog | null)?.runs
  if (!Array.isArray(runs)) return []

  const findings: Finding[] = []
  for (const run of runs) {
    for (const result of run.results ?? []) {
      const rule = result.ruleId
      if (!rule) continue

      const severity: Severity = result.level === 'error' ? 'error' : 'warning'
      const message = result.message?.text ?? ''

      for (const location of result.locations ?? []) {
        const uri = location.physicalLocation?.artifactLocation?.uri
        const region = location.physicalLocation?.region
        if (!uri || typeof region?.startLine !== 'number') continue

        const finding: Finding = {
          file: normalizeSarifUri(uri),
          startLine: region.startLine,
          endLine: region.endLine ?? region.startLine,
          rule,
          severity,
          message,
        }
        if (typeof region.startColumn === 'number') finding.startColumn = region.startColumn
        if (typeof region.endColumn === 'number') finding.endColumn = region.endColumn
        findings.push(finding)
      }
    }
  }
  return findings
}
```

- [ ] **Step 5: Create `packages/oxlint/src/index.ts`**

```ts
import type { Finding } from '@diff-cov/core'
import { parseOxlintSarif } from './sarif.js'

export const name = 'oxlint'

export function parse(content: string): Finding[] {
  return parseOxlintSarif(JSON.parse(content))
}

export { normalizeSarifUri, parseOxlintSarif } from './sarif.js'
```

- [ ] **Step 6: Run the parser test**

Run: `pnpm --filter @diff-cov/oxlint test`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add packages/oxlint tsconfig.base.json pnpm-lock.yaml
git commit -m "feat(oxlint): add SARIF parser and package"
```

---

### Task 3: `@diff-cov/oxlint` collect adapter

**Files:**

- Modify: `packages/oxlint/src/index.ts`
- Test: `packages/oxlint/test/collect.test.ts`

**Interfaces:**

- Consumes: `parseOxlintSarif` from Task 2.
- Produces:
  - `interface AdapterCommand { program: string; args: string[] }`
  - `interface CollectOptions { cwd: string; args?: string[]; command?: AdapterCommand }`
  - `collect(options: CollectOptions): Promise<Finding[]>`
  - Errors: `DiffCovError` with code `OXLINT_FAILED` or `OXLINT_BAD_OUTPUT`.

- [ ] **Step 1: Write the failing test**

Create `packages/oxlint/test/collect.test.ts`:

```ts
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collect } from '../src/index.js'

const sarif = JSON.stringify({
  version: '2.1.0',
  runs: [
    {
      results: [
        {
          ruleId: 'eslint(no-console)',
          level: 'error',
          message: { text: 'Unexpected console statement.' },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: 'src/a.ts' },
                region: { startLine: 2 },
              },
            },
          ],
        },
      ],
    },
  ],
})

async function fakeOxlint(body: string): Promise<{ dir: string; script: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'oxlint-adapter-'))
  const script = join(dir, 'fake-oxlint.mjs')
  await writeFile(script, body, 'utf8')
  return { dir, script }
}

describe('collect', () => {
  it('passes SARIF format and user args, then parses stdout', async () => {
    const { dir, script } = await fakeOxlint(`
      const args = process.argv.slice(2)
      if (!args.includes('--type-aware')) process.exit(4)
      const index = args.indexOf('--format')
      if (index < 0 || args[index + 1] !== 'sarif') process.exit(5)
      process.stdout.write(${JSON.stringify(sarif)})
    `)

    const findings = await collect({
      cwd: dir,
      command: { program: process.execPath, args: [script] },
      args: ['--type-aware'],
    })

    expect(findings).toHaveLength(1)
    expect(findings[0]?.file).toBe('src/a.ts')
    expect(findings[0]?.startLine).toBe(2)
  })

  it('raises OXLINT_FAILED when the linter fails', async () => {
    const { dir, script } = await fakeOxlint(`
      process.stderr.write('boom')
      process.exit(1)
    `)

    await expect(
      collect({ cwd: dir, command: { program: process.execPath, args: [script] } }),
    ).rejects.toMatchObject({ code: 'OXLINT_FAILED' })
  })

  it('raises OXLINT_BAD_OUTPUT when stdout is not JSON', async () => {
    const { dir, script } = await fakeOxlint(`
      process.stdout.write('not json')
    `)

    await expect(
      collect({ cwd: dir, command: { program: process.execPath, args: [script] } }),
    ).rejects.toMatchObject({ code: 'OXLINT_BAD_OUTPUT' })
  })
})
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `pnpm --filter @diff-cov/oxlint test`
Expected: FAIL — `collect` is not exported.

- [ ] **Step 3: Implement `collect` in `packages/oxlint/src/index.ts`**

```ts
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DiffCovError, type Finding } from '@diff-cov/core'
import { parseOxlintSarif } from './sarif.js'

export const name = 'oxlint'

export interface AdapterCommand {
  program: string
  args: string[]
}

export interface CollectOptions {
  cwd: string
  args?: string[]
  command?: AdapterCommand
}

export function parse(content: string): Finding[] {
  try {
    return parseOxlintSarif(JSON.parse(content))
  } catch {
    throw new DiffCovError('oxlint did not return valid SARIF JSON.', 'OXLINT_BAD_OUTPUT')
  }
}

export async function collect(options: CollectOptions): Promise<Finding[]> {
  const command = options.command ?? resolveCommand(options.cwd)
  const args = [...command.args, ...(options.args ?? []), '.', '--format', 'sarif']
  const result = spawnSync(command.program, args, {
    cwd: options.cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })

  if (result.error) {
    throw new DiffCovError(`Cannot run oxlint: ${result.error.message}`, 'OXLINT_FAILED')
  }

  const stdout = result.stdout?.trim() ?? ''
  if (!stdout) {
    throw new DiffCovError(
      `oxlint produced no output (exit ${result.status}).\n${result.stderr?.trim() ?? ''}`,
      'OXLINT_FAILED',
    )
  }

  return parse(stdout)
}

function resolveCommand(cwd: string): AdapterCommand {
  const bin = process.platform === 'win32' ? 'oxlint.cmd' : 'oxlint'
  const local = join(cwd, 'node_modules', '.bin', bin)
  if (existsSync(local)) return { program: local, args: [] }

  const probe = spawnSync('oxlint', ['--version'], { cwd, encoding: 'utf8' })
  if (!probe.error && probe.status === 0) return { program: 'oxlint', args: [] }

  return { program: 'npx', args: ['-y', 'oxlint'] }
}

export { normalizeSarifUri, parseOxlintSarif } from './sarif.js'
```

- [ ] **Step 4: Run the adapter tests**

Run: `pnpm --filter @diff-cov/oxlint test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/oxlint/src/index.ts packages/oxlint/test/collect.test.ts
git commit -m "feat(oxlint): spawn oxlint and collect findings"
```

---

### Task 4: `@diff-cov/eslint` package, parser and collect adapter

**Files:**

- Create: `packages/eslint/package.json`
- Create: `packages/eslint/tsup.config.ts`
- Create: `packages/eslint/tsconfig.json`
- Create: `packages/eslint/README.md`
- Create: `packages/eslint/src/json.ts`
- Create: `packages/eslint/src/index.ts`
- Test: `packages/eslint/test/json.test.ts`
- Test: `packages/eslint/test/collect.test.ts`
- Modify: `tsconfig.base.json` (add `@diff-cov/eslint` path)

**Interfaces:**

- Produces:
  - `parseEslintJson(input: unknown, options: { cwd: string }): Finding[]`
  - `name = 'eslint'`
  - `parse(content: string, options: { cwd: string }): Finding[]`
  - `collect(options: CollectOptions): Promise<Finding[]>`
  - Errors: `ESLINT_FAILED`, `ESLINT_BAD_OUTPUT`.

- [ ] **Step 1: Scaffold the package**

Create `packages/eslint/package.json` by copying the oxlint package and changing:

```json
{
  "name": "@diff-cov/eslint",
  "version": "0.1.0",
  "description": "ESLint adapter for diff-scoped lint checks.",
  "repository": { "directory": "packages/eslint" },
  "keywords": ["lint", "diff", "eslint"]
}
```

Create `packages/eslint/tsup.config.ts` with the same content as `packages/oxlint/tsup.config.ts`.

Create `packages/eslint/tsconfig.json` with the same content as `packages/oxlint/tsconfig.json`.

Create `packages/eslint/README.md`:

```markdown
# @diff-cov/eslint

ESLint adapter for diff-scoped lint checks.
```

Add to `tsconfig.base.json`:

```json
"@diff-cov/eslint": ["./packages/eslint/src/index.ts"]
```

Run `pnpm install`.

- [ ] **Step 2: Write the failing parser test**

Create `packages/eslint/test/json.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { parseEslintJson } from '../src/json.js'

const input = [
  {
    filePath: '/repo/src/a.ts',
    messages: [
      {
        ruleId: 'no-console',
        severity: 2,
        message: 'Unexpected console statement.',
        line: 3,
        endLine: 3,
        column: 1,
        endColumn: 12,
      },
      {
        ruleId: 'no-unused-vars',
        severity: 1,
        message: 'unused',
        line: 7,
        column: 7,
      },
      {
        ruleId: null,
        fatal: true,
        severity: 2,
        message: 'Parsing error: Unexpected token',
        line: 9,
        column: 1,
      },
      {
        ruleId: 'no-console',
        severity: 2,
        message: 'no line',
      },
    ],
  },
]

describe('parseEslintJson', () => {
  it('maps ESLint messages into findings', () => {
    expect(parseEslintJson(input, { cwd: '/repo' })).toEqual([
      {
        file: 'src/a.ts',
        startLine: 3,
        endLine: 3,
        startColumn: 1,
        endColumn: 12,
        rule: 'no-console',
        severity: 'error',
        message: 'Unexpected console statement.',
      },
      {
        file: 'src/a.ts',
        startLine: 7,
        endLine: 7,
        startColumn: 7,
        rule: 'no-unused-vars',
        severity: 'warning',
        message: 'unused',
      },
      {
        file: 'src/a.ts',
        startLine: 9,
        endLine: 9,
        startColumn: 1,
        rule: 'parse-error',
        severity: 'error',
        message: 'Parsing error: Unexpected token',
      },
    ])
  })

  it('returns an empty list for a non-array payload', () => {
    expect(parseEslintJson({}, { cwd: '/repo' })).toEqual([])
  })
})
```

- [ ] **Step 3: Run the test and confirm it fails**

Run: `pnpm --filter @diff-cov/eslint test`
Expected: FAIL — cannot resolve `../src/json.js`.

- [ ] **Step 4: Implement `packages/eslint/src/json.ts`**

```ts
import { relative, sep } from 'node:path'
import type { Finding, Severity } from '@diff-cov/core'

interface EslintMessage {
  ruleId?: string | null
  severity?: number
  message?: string
  line?: number
  endLine?: number
  column?: number
  endColumn?: number
  fatal?: boolean
}

interface EslintResult {
  filePath?: string
  messages?: EslintMessage[]
}

export function parseEslintJson(input: unknown, options: { cwd: string }): Finding[] {
  if (!Array.isArray(input)) return []

  const findings: Finding[] = []
  for (const result of input as EslintResult[]) {
    if (!result.filePath) continue
    const file = relative(options.cwd, result.filePath).split(sep).join('/')

    for (const message of result.messages ?? []) {
      const line = message.line
      if (typeof line !== 'number' || line <= 0) continue

      const rule = message.ruleId ?? (message.fatal ? 'parse-error' : null)
      if (!rule) continue

      const severity: Severity = message.severity === 2 ? 'error' : 'warning'
      const finding: Finding = {
        file,
        startLine: line,
        endLine: message.endLine ?? line,
        rule,
        severity,
        message: message.message ?? '',
      }
      if (typeof message.column === 'number') finding.startColumn = message.column
      if (typeof message.endColumn === 'number') finding.endColumn = message.endColumn
      findings.push(finding)
    }
  }
  return findings
}
```

- [ ] **Step 5: Run the parser test**

Run: `pnpm --filter @diff-cov/eslint test`
Expected: PASS.

- [ ] **Step 6: Write the failing collect test**

Create `packages/eslint/test/collect.test.ts`:

```ts
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collect } from '../src/index.js'

const json = JSON.stringify([
  {
    filePath: '/repo/src/a.ts',
    messages: [
      {
        ruleId: 'no-console',
        severity: 2,
        message: 'Unexpected console statement.',
        line: 2,
        column: 1,
      },
    ],
  },
])

async function fakeEslint(body: string): Promise<{ dir: string; script: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'eslint-adapter-'))
  const script = join(dir, 'fake-eslint.mjs')
  await writeFile(script, body, 'utf8')
  return { dir, script }
}

describe('collect', () => {
  it('passes JSON format and user args, then parses stdout', async () => {
    const { dir, script } = await fakeEslint(`
      const args = process.argv.slice(2)
      if (!args.includes('--max-warnings=0')) process.exit(4)
      const index = args.indexOf('--format')
      if (index < 0 || args[index + 1] !== 'json') process.exit(5)
      process.stdout.write(${JSON.stringify(json)})
    `)

    const findings = await collect({
      cwd: dir,
      command: { program: process.execPath, args: [script] },
      args: ['--max-warnings=0'],
    })

    expect(findings).toHaveLength(1)
    expect(findings[0]?.file).toBe('src/a.ts')
  })

  it('raises ESLINT_FAILED when the linter fails', async () => {
    const { dir, script } = await fakeEslint(`
      process.stderr.write('boom')
      process.exit(1)
    `)

    await expect(
      collect({ cwd: dir, command: { program: process.execPath, args: [script] } }),
    ).rejects.toMatchObject({ code: 'ESLINT_FAILED' })
  })

  it('raises ESLINT_BAD_OUTPUT when stdout is not JSON', async () => {
    const { dir, script } = await fakeEslint(`
      process.stdout.write('not json')
    `)

    await expect(
      collect({ cwd: dir, command: { program: process.execPath, args: [script] } }),
    ).rejects.toMatchObject({ code: 'ESLINT_BAD_OUTPUT' })
  })
})
```

- [ ] **Step 7: Run the test and confirm it fails**

Run: `pnpm --filter @diff-cov/eslint test`
Expected: FAIL — `collect` is not exported.

- [ ] **Step 8: Implement `packages/eslint/src/index.ts`**

```ts
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DiffCovError, type Finding } from '@diff-cov/core'
import { parseEslintJson } from './json.js'

export const name = 'eslint'

export interface AdapterCommand {
  program: string
  args: string[]
}

export interface CollectOptions {
  cwd: string
  args?: string[]
  command?: AdapterCommand
}

export function parse(content: string, options: { cwd: string }): Finding[] {
  try {
    return parseEslintJson(JSON.parse(content), options)
  } catch {
    throw new DiffCovError('ESLint did not return valid JSON.', 'ESLINT_BAD_OUTPUT')
  }
}

export async function collect(options: CollectOptions): Promise<Finding[]> {
  const command = options.command ?? resolveCommand(options.cwd)
  const args = [...command.args, ...(options.args ?? []), '.', '--format', 'json']
  const result = spawnSync(command.program, args, {
    cwd: options.cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })

  if (result.error) {
    throw new DiffCovError(`Cannot run ESLint: ${result.error.message}`, 'ESLINT_FAILED')
  }

  const stdout = result.stdout?.trim() ?? ''
  if (!stdout) {
    throw new DiffCovError(
      `ESLint produced no output (exit ${result.status}).\n${result.stderr?.trim() ?? ''}`,
      'ESLINT_FAILED',
    )
  }

  return parse(stdout, { cwd: options.cwd })
}

function resolveCommand(cwd: string): AdapterCommand {
  const bin = process.platform === 'win32' ? 'eslint.cmd' : 'eslint'
  const local = join(cwd, 'node_modules', '.bin', bin)
  if (existsSync(local)) return { program: local, args: [] }

  const probe = spawnSync('eslint', ['--version'], { cwd, encoding: 'utf8' })
  if (!probe.error && probe.status === 0) return { program: 'eslint', args: [] }

  return { program: 'npx', args: ['-y', 'eslint'] }
}

export { parseEslintJson } from './json.js'
```

- [ ] **Step 9: Run the ESLint tests**

Run: `pnpm --filter @diff-cov/eslint test`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add packages/eslint tsconfig.base.json pnpm-lock.yaml
git commit -m "feat(eslint): add JSON parser and collect adapter"
```

---

### Task 5: CLI `runLint` orchestration

**Files:**

- Create: `packages/cli/src/lint/run.ts`
- Create: `packages/cli/src/lint/format.ts`
- Modify: `packages/cli/package.json` (add adapter dependencies)
- Test: `packages/cli/test/lint-run.test.ts`

**Interfaces:**

- Produces:
  - `interface LintAdapter { name: string; collect(options: { cwd: string; args?: string[] }): Promise<Finding[]>; parse(content: string, options: { cwd: string }): Finding[] }`
  - `interface LintRunOptions { cwd: string; adapter: LintAdapter; base?: BaseSpec | 'all'; scope?: Scope; severity?: Severity; failOn?: Severity | 'none'; input?: string; args?: string[]; json?: boolean; github?: boolean; color: boolean }`
  - `runLint(options: LintRunOptions): Promise<number>`

- [ ] **Step 1: Add adapter dependencies**

In `packages/cli/package.json`, add to `dependencies`:

```json
"@diff-cov/eslint": "workspace:*",
"@diff-cov/oxlint": "workspace:*"
```

Run `pnpm install`.

- [ ] **Step 2: Write the failing test**

Create `packages/cli/test/lint-run.test.ts`:

```ts
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runGit, type Finding } from '@diff-cov/core'
import { runLint, type LintAdapter } from '../src/lint/run.js'

async function makeRepo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'diff-cov-lint-'))
  await runGit(root, ['init', '-b', 'main'])
  await runGit(root, ['config', 'user.email', 'test@example.com'])
  await runGit(root, ['config', 'user.name', 'DiffCov Test'])
  await runGit(root, ['config', 'commit.gpgsign', 'false'])
  await write(root, 'src/a.ts', 'line1\n')
  await commit(root, 'init')
  return root
}

async function write(root: string, path: string, content: string): Promise<void> {
  const full = join(root, path)
  await mkdir(dirname(full), { recursive: true })
  await writeFile(full, content, 'utf8')
}

async function commit(root: string, message: string): Promise<void> {
  await runGit(root, ['add', '-A'])
  await runGit(root, ['commit', '-m', message])
}

function captureStdout(): { write: ReturnType<typeof vi.spyOn>; output: () => string } {
  let text = ''
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
    text += String(chunk)
    return true
  }) as never)
  return { write, output: () => text }
}

function finding(line: number, severity: Finding['severity'] = 'error'): Finding {
  return {
    file: 'src/a.ts',
    startLine: line,
    endLine: line,
    rule: 'no-console',
    severity,
    message: `problem ${line}`,
  }
}

function fakeAdapter(findings: Finding[], calls: string[] = []): LintAdapter {
  return {
    name: 'fake',
    async collect() {
      calls.push('collect')
      return findings
    },
    parse() {
      calls.push('parse')
      return findings
    },
  }
}

describe('runLint', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reports and blocks findings only on changed lines', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\nline2\nline3\n')
    const stdout = captureStdout()

    const code = await runLint({
      cwd: root,
      adapter: fakeAdapter([finding(1), finding(2, 'warning'), finding(3)]),
      base: 'HEAD',
      scope: 'worktree',
      color: false,
    })

    expect(code).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:2')
    expect(stdout.output()).toContain('src/a.ts:3')
    expect(stdout.output()).not.toContain('src/a.ts:1')
  })

  it('filters the report by severity without leaving invisible blockers', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\nline2\nline3\n')
    const stdout = captureStdout()

    const code = await runLint({
      cwd: root,
      adapter: fakeAdapter([finding(2, 'warning'), finding(3)]),
      base: 'HEAD',
      scope: 'worktree',
      severity: 'error',
      failOn: 'warning',
      color: false,
    })

    expect(code).toBe(1)
    expect(stdout.output()).not.toContain('src/a.ts:2')
    expect(stdout.output()).toContain('src/a.ts:3')
  })

  it('does not fail with failOn none', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\nline2\n')
    const stdout = captureStdout()

    const code = await runLint({
      cwd: root,
      adapter: fakeAdapter([finding(2)]),
      base: 'HEAD',
      scope: 'worktree',
      failOn: 'none',
      color: false,
    })

    expect(code).toBe(0)
    expect(stdout.output()).toContain('src/a.ts:2')
  })

  it('reports every finding with base all', async () => {
    const root = await makeRepo()
    const stdout = captureStdout()

    const code = await runLint({
      cwd: root,
      adapter: fakeAdapter([finding(1)]),
      base: 'all',
      color: false,
    })

    expect(code).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:1')
  })

  it('skips the adapter when there are no changed lines', async () => {
    const root = await makeRepo()
    const calls: string[] = []
    const stdout = captureStdout()

    const code = await runLint({
      cwd: root,
      adapter: fakeAdapter([finding(1)], calls),
      base: 'HEAD',
      scope: 'worktree',
      color: false,
    })

    expect(code).toBe(0)
    expect(calls).toEqual([])
    expect(stdout.output()).toContain('no problems')
  })

  it('reads findings from --input instead of spawning', async () => {
    const root = await makeRepo()
    const input = join(root, 'findings.json')
    await writeFile(input, '[]', 'utf8')
    const calls: string[] = []
    const stdout = captureStdout()

    const code = await runLint({
      cwd: root,
      adapter: fakeAdapter([finding(1)], calls),
      base: 'all',
      input,
      color: false,
    })

    expect(code).toBe(1)
    expect(calls).toEqual(['parse'])
    expect(stdout.output()).toContain('src/a.ts:1')
  })

  it('falls back to all findings when the repository has no remote', async () => {
    const root = await makeRepo()
    const stdout = captureStdout()

    const code = await runLint({
      cwd: root,
      adapter: fakeAdapter([finding(1)]),
      color: false,
    })

    expect(code).toBe(1)
    expect(stdout.output()).toContain('falling back to all')
    expect(stdout.output()).toContain('src/a.ts:1')
  })
})
```

- [ ] **Step 3: Run the test and confirm it fails**

Run: `pnpm --filter @diff-cov/cli test`
Expected: FAIL — cannot resolve `../src/lint/run.js`.

- [ ] **Step 4: Implement `packages/cli/src/lint/run.ts`**

```ts
import { readFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import {
  DiffCovError,
  buildChangedLineIndex,
  collectChanges,
  hasBlockingFindings,
  intersectsChangedLines,
  meetsSeverity,
  resolveBase,
  type BaseSpec,
  type ChangedFile,
  type Finding,
  type Scope,
  type Severity,
} from '@diff-cov/core'
import { formatGithub, formatJson, formatText } from './format.js'

export interface LintAdapter {
  name: string
  collect(options: { cwd: string; args?: string[] }): Promise<Finding[]>
  parse(content: string, options: { cwd: string }): Finding[]
}

export interface LintRunOptions {
  cwd: string
  adapter: LintAdapter
  base?: BaseSpec | 'all'
  scope?: Scope
  severity?: Severity
  failOn?: Severity | 'none'
  input?: string
  args?: string[]
  json?: boolean
  github?: boolean
  color: boolean
}

export async function runLint(options: LintRunOptions): Promise<number> {
  const startCwd = resolve(options.cwd)
  const root = (await import('@diff-cov/core')).getRepoRoot(startCwd)
  const scope = options.scope ?? 'worktree'
  const severity = options.severity ?? 'warning'
  const failOn = options.failOn ?? 'error'

  let effectiveBase: BaseSpec | 'all' = options.base ?? 'stable'
  let changedFiles: ChangedFile[] = []
  let resolvedBase = null
  let fallbackWarning: string | null = null

  if (effectiveBase !== 'all') {
    try {
      resolvedBase = await resolveBase(root, effectiveBase)
      changedFiles = await collectChanges(root, resolvedBase, { scope })
    } catch (error) {
      const canFallback =
        error instanceof DiffCovError &&
        error.code === 'NO_REMOTE_REFS' &&
        (effectiveBase === 'stable' || effectiveBase === 'auto')
      if (!canFallback) throw error
      effectiveBase = 'all'
      fallbackWarning = 'No remote-tracking refs found; falling back to all findings.'
    }
  }

  if (effectiveBase !== 'all' && changedFiles.length === 0) {
    if (!options.json && !options.github) {
      process.stdout.write('\n✔ no changed lines; nothing to check.\n')
    }
    return 0
  }

  let findings: Finding[]
  if (options.input) {
    const inputPath = isAbsolute(options.input) ? options.input : resolve(startCwd, options.input)
    const content = await readFile(inputPath, 'utf8')
    findings = options.adapter.parse(content, { cwd: root })
  } else {
    findings = await options.adapter.collect({ cwd: root, args: options.args })
  }

  findings = findings.map((finding) => ({
    ...finding,
    file: toRepoPath(root, finding.file),
  }))

  const index = buildChangedLineIndex(changedFiles)
  const scoped =
    effectiveBase === 'all'
      ? findings
      : findings.filter((finding) => intersectsChangedLines(finding, index))
  const reported = scoped.filter((finding) => meetsSeverity(finding, severity))
  const blocking =
    failOn === 'none' ? [] : reported.filter((finding) => meetsSeverity(finding, failOn))

  reported.sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.startLine - b.startLine ||
      (a.startColumn ?? 0) - (b.startColumn ?? 0),
  )

  const summary = {
    base: resolvedBase?.ref ?? null,
    mergeBase: resolvedBase?.mergeBase ?? null,
    commits: resolvedBase?.distance ?? 0,
    scope: effectiveBase === 'all' ? ('all' as const) : scope,
    changedFiles: changedFiles.length,
    findings: reported.length,
    blocking: blocking.length,
    warning: fallbackWarning,
  }

  if (options.json) {
    process.stdout.write(`${formatJson(reported, summary)}\n`)
  } else if (options.github) {
    process.stdout.write(formatGithub(reported))
  } else {
    process.stdout.write(
      formatText(reported, summary, {
        color: options.color,
        changedFiles: changedFiles.length,
        suppressed: findings.length - scoped.length,
      }),
    )
  }

  return hasBlockingFindings(reported, failOn) ? 1 : 0
}

function toRepoPath(root: string, file: string): string {
  const absolute = isAbsolute(file) ? file : resolve(root, file)
  return relative(root, absolute).split(sep).join('/')
}
```

The dynamic import of `getRepoRoot` is unnecessary; import it statically from `@diff-cov/core`. Replace:

```ts
import { getRepoRoot, ... } from '@diff-cov/core'
const root = getRepoRoot(startCwd)
```

`getRepoRoot` is async. Use `const root = await getRepoRoot(startCwd)`.

- [ ] **Step 5: Implement `packages/cli/src/lint/format.ts`**

```ts
import type { Finding } from '@diff-cov/core'

export interface LintSummary {
  base: string | null
  mergeBase: string | null
  commits: number
  scope: 'worktree' | 'committed' | 'all'
  changedFiles: number
  findings: number
  blocking: number
  warning: string | null
}

export function formatJson(findings: Finding[], summary: LintSummary): string {
  return JSON.stringify({ findings, summary }, null, 2)
}

export function formatGithub(findings: Finding[]): string {
  return findings
    .map((finding) => {
      const level = finding.severity === 'error' ? 'error' : 'warning'
      const endLine = finding.endLine ?? finding.startLine
      const column = finding.startColumn ?? 1
      const endColumn = finding.endColumn ?? column
      return `::${level} file=${finding.file},line=${finding.startLine},endLine=${endLine},col=${column},endColumn=${endColumn}::${finding.message} (${finding.rule})`
    })
    .join('\n')
}

export function formatText(
  findings: Finding[],
  summary: LintSummary,
  options: { color: boolean; changedFiles: number; suppressed: number },
): string {
  const lines: string[] = []
  for (const finding of findings) {
    const location = `${finding.file}:${finding.startLine}:${finding.startColumn ?? 1}`
    lines.push(`${location}  ${finding.severity}  ${finding.message}  ${finding.rule}`)
  }

  const errors = findings.filter((finding) => finding.severity === 'error').length
  const warnings = findings.length - errors
  const scope = summary.base
    ? `base: ${summary.base} @ ${summary.mergeBase?.slice(0, 7) ?? '-'} (${summary.commits} commit(s)), scope: ${summary.scope}`
    : `base: none, scope: ${summary.scope}`

  if (findings.length === 0) {
    lines.push('✔ no problems on changed lines')
  } else {
    lines.push(
      `✖ ${findings.length} problem(s) (${errors} error, ${warnings} warning) on changed lines`,
    )
  }
  lines.push(`  ${scope}, ${options.changedFiles} changed file(s)`)

  if (summary.warning) lines.push(`  warning: ${summary.warning}`)
  if (options.suppressed > 0) {
    lines.push(`  ${options.suppressed} pre-existing finding(s) not on changed lines`)
  }
  return `${lines.join('\n')}\n`
}
```

Note: `formatText` mentions "changed lines" even for `base all`; adjust wording:

```ts
const label = summary.scope === 'all' ? 'repository' : 'changed lines'
```

Use `on the repository` for all. Keep simple.

- [ ] **Step 6: Run the tests**

Run: `pnpm --filter @diff-cov/cli test`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add packages/cli/src/lint packages/cli/test/lint-run.test.ts packages/cli/package.json pnpm-lock.yaml
git commit -m "feat(cli): add diff-scoped lint runner"
```

---

### Task 6: CLI `oxlint` and `eslint` subcommands

**Files:**

- Create: `packages/cli/src/lint/adapters.ts`
- Modify: `packages/cli/src/cli.ts`
- Test: `packages/cli/test/lint-cli.test.ts`

**Interfaces:**

- Consumes: `runLint` from Task 5, adapters from Tasks 3/4.
- Produces:
  - `lintAdapters: Record<'oxlint' | 'eslint', LintAdapter>`
  - `createProgram()` now registers `oxlint` and `eslint` commands.
  - `main(argv)` dispatches by subcommand and preserves the root coverage command.

- [ ] **Step 1: Create the adapter registry**

Create `packages/cli/src/lint/adapters.ts`:

```ts
import * as eslint from '@diff-cov/eslint'
import * as oxlint from '@diff-cov/oxlint'
import type { LintAdapter } from './run.js'

export const lintAdapters = {
  oxlint: oxlint as LintAdapter,
  eslint: eslint as LintAdapter,
} satisfies Record<'oxlint' | 'eslint', LintAdapter>
```

- [ ] **Step 2: Write the failing CLI test**

Create `packages/cli/test/lint-cli.test.ts`:

```ts
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runGit } from '@diff-cov/core'
import { createProgram, main } from '../src/cli.js'

async function makeRepo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'diff-cov-cli-lint-'))
  await runGit(root, ['init', '-b', 'main'])
  await runGit(root, ['config', 'user.email', 'test@example.com'])
  await runGit(root, ['config', 'user.name', 'DiffCov Test'])
  await runGit(root, ['config', 'commit.gpgsign', 'false'])
  await write(root, 'src/a.ts', 'line1\n')
  await runGit(root, ['add', '-A'])
  await runGit(root, ['commit', '-m', 'init'])
  return root
}

async function write(root: string, path: string, content: string): Promise<void> {
  const full = join(root, path)
  await mkdir(dirname(full), { recursive: true })
  await writeFile(full, content, 'utf8')
}

function captureStdout(): { write: ReturnType<typeof vi.spyOn>; output: () => string } {
  let text = ''
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
    text += String(chunk)
    return true
  }) as never)
  return { write, output: () => text }
}

const sarif = JSON.stringify({
  version: '2.1.0',
  runs: [
    {
      results: [
        {
          ruleId: 'eslint(no-console)',
          level: 'error',
          message: { text: 'Unexpected console statement.' },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: 'src/a.ts' },
                region: { startLine: 3, startColumn: 1, endColumn: 12 },
              },
            },
          ],
        },
      ],
    },
  ],
})

const eslintJson = JSON.stringify([
  {
    filePath: '/repo/src/a.ts',
    messages: [
      {
        ruleId: 'no-console',
        severity: 2,
        message: 'Unexpected console statement.',
        line: 3,
        column: 1,
      },
    ],
  },
])

describe('lint subcommands', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = undefined
  })

  it('registers oxlint and eslint subcommands', () => {
    const program = createProgram()
    expect(program.commands.map((command) => command.name())).toEqual(
      expect.arrayContaining(['oxlint', 'eslint']),
    )
  })

  it('runs the oxlint subcommand from an input file', async () => {
    const root = await makeRepo()
    const input = join(root, 'report.sarif')
    await writeFile(input, sarif, 'utf8')
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'oxlint', '--base', 'all', '--input', input])
    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:3:1')
  })

  it('runs the eslint subcommand without failing in advisory mode', async () => {
    const root = await makeRepo()
    const input = join(root, 'report.json')
    await writeFile(input, eslintJson, 'utf8')
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'eslint',
      '--base',
      'all',
      '--input',
      input,
      '--fail-on',
      'none',
    ])
    expect(process.exitCode).toBe(0)
    expect(stdout.output()).toContain('src/a.ts:3:1')
  })

  it('exits 2 when the input file is missing', async () => {
    const root = await makeRepo()
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)

    await main([
      'node',
      'diff-cov',
      'oxlint',
      '--base',
      'all',
      '--input',
      join(root, 'missing.sarif'),
    ])

    expect(process.exitCode).toBe(2)
    expect(stderr).toHaveBeenCalled()
  })
})
```

- [ ] **Step 3: Run the test and confirm it fails**

Run: `pnpm --filter @diff-cov/cli test`
Expected: FAIL — subcommands are not registered.

- [ ] **Step 4: Refactor `packages/cli/src/cli.ts`**

Keep `createProgram` for coverage options. Add:

```ts
import { lintAdapters } from './lint/adapters.js'
import { runLint } from './lint/run.js'
import type { Severity } from '@diff-cov/core'

function collect(value: string, previous: string[]): string[] {
  return [...previous, value]
}

function addLintCommand(program: Command, name: 'oxlint' | 'eslint'): void {
  program
    .command(name)
    .description(`Report ${name} findings on changed lines.`)
    .option('--base <ref>', 'base ref, "stable" (default), "auto", a ref, or "all"')
    .addOption(new Option('--scope <scope>', 'diff scope').choices(['committed', 'worktree']))
    .addOption(
      new Option('--severity <level>', 'minimum reported severity').choices(['error', 'warning']),
    )
    .addOption(
      new Option('--fail-on <level>', 'minimum blocking severity').choices([
        'error',
        'warning',
        'none',
      ]),
    )
    .option('--input <path>', 'read an existing report instead of running the linter')
    .option('--linter-arg <arg>', 'extra linter argument (repeatable)', collect, [])
    .option('--cwd <dir>', 'working directory', process.cwd())
    .option('--json', 'print JSON instead of text')
    .option('--github', 'emit GitHub Actions annotations')
    .option('--no-color', 'disable color')
    .option('--verbose', 'print extra diagnostics')
    .action(async (options: LintCliOptions) => {
      try {
        process.exitCode = await runLint({
          cwd: options.cwd,
          adapter: lintAdapters[name],
          base: options.base as BaseSpec | 'all' | undefined,
          scope: options.scope as Scope | undefined,
          severity: options.severity as Severity | undefined,
          failOn: options.failOn as Severity | 'none' | undefined,
          input: options.input,
          args: options.linterArg,
          json: options.json,
          github: options.github,
          color: options.color,
        })
      } catch (error) {
        handleError(error, options.verbose)
      }
    })
}
```

Refactor the root coverage command to an action:

```ts
export function createProgram(): Command {
  const program = new Command()
  program
    .name('diff-cov')
    .description('Diff-scoped quality checks.')
    .version(__DIFF_COV_VERSION__)
    .option('--cwd <dir>', 'working directory', process.cwd())
    // ... existing coverage options unchanged ...
    .action(async () => {
      const options = program.opts<CliOptions>()
      try {
        process.exitCode = await run(options)
      } catch (error) {
        handleError(error, options.verbose)
      }
    })

  addLintCommand(program, 'oxlint')
  addLintCommand(program, 'eslint')
  return program
}

export async function main(argv: string[] = process.argv): Promise<void> {
  process.exitCode = undefined
  const program = createProgram()
  await program.parseAsync(argv)
}

function handleError(error: unknown, verbose: boolean | undefined): void {
  const code = exitCodeFor(error)
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(`diff-cov: ${message}\n`)
  if (verbose && error instanceof Error && error.stack) {
    process.stderr.write(`${error.stack}\n`)
  }
  process.exitCode = code
}
```

Define `LintCliOptions` near `CliOptions`:

```ts
interface LintCliOptions {
  base?: string
  scope?: string
  severity?: string
  failOn?: string
  input?: string
  linterArg: string[]
  cwd: string
  json?: boolean
  github?: boolean
  color: boolean
  verbose?: boolean
}
```

Imports: `BaseSpec`, `Scope`, `Severity` from `@diff-cov/core`.

- [ ] **Step 5: Run the CLI tests**

Run: `pnpm --filter @diff-cov/cli test`
Expected: PASS, including the existing coverage e2e tests.

- [ ] **Step 6: Commit**

```bash
git add packages/cli/src/cli.ts packages/cli/src/lint/adapters.ts packages/cli/test/lint-cli.test.ts
git commit -m "feat(cli): add oxlint and eslint subcommands"
```

---

### Task 7: Full-pipeline diff test

**Files:**

- Test: `packages/cli/test/lint-pipeline.test.ts`

**Interfaces:**

- Consumes: `main` and the real `@diff-cov/oxlint` adapter through `--input`.

- [ ] **Step 1: Write the failing test**

Create `packages/cli/test/lint-pipeline.test.ts`:

```ts
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runGit } from '@diff-cov/core'
import { main } from '../src/cli.js'

async function makeRepo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'diff-cov-pipeline-'))
  await runGit(root, ['init', '-b', 'main'])
  await runGit(root, ['config', 'user.email', 'test@example.com'])
  await runGit(root, ['config', 'user.name', 'DiffCov Test'])
  await runGit(root, ['config', 'commit.gpgsign', 'false'])
  await write(root, 'src/a.ts', 'line1\nline2\n')
  await runGit(root, ['add', '-A'])
  await runGit(root, ['commit', '-m', 'init'])
  return root
}

async function write(root: string, path: string, content: string): Promise<void> {
  const full = join(root, path)
  await mkdir(dirname(full), { recursive: true })
  await writeFile(full, content, 'utf8')
}

function captureStdout(): { write: ReturnType<typeof vi.spyOn>; output: () => string } {
  let text = ''
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
    text += String(chunk)
    return true
  }) as never)
  return { write, output: () => text }
}

function sarif(lines: number[]): string {
  return JSON.stringify({
    version: '2.1.0',
    runs: [
      {
        results: lines.map((line) => ({
          ruleId: 'eslint(no-console)',
          level: 'error',
          message: { text: `problem ${line}` },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: 'src/a.ts' },
                region: { startLine: line },
              },
            },
          ],
        })),
      },
    ],
  })
}

describe('lint pipeline', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = undefined
  })

  it('reports only findings on lines added in the worktree', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\nline2\nline3\n')
    const input = join(root, 'report.sarif')
    await writeFile(input, sarif([1, 3]), 'utf8')
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'oxlint',
      '--base',
      'HEAD',
      '--scope',
      'worktree',
      '--input',
      input,
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:3')
    expect(stdout.output()).not.toContain('src/a.ts:1')
  })

  it('reports every finding with base all', async () => {
    const root = await makeRepo()
    const input = join(root, 'report.sarif')
    await writeFile(input, sarif([1, 2]), 'utf8')
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'oxlint', '--base', 'all', '--input', input])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:1')
    expect(stdout.output()).toContain('src/a.ts:2')
  })

  it('does not block with fail-on none', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\nline2\nline3\n')
    const input = join(root, 'report.sarif')
    await writeFile(input, sarif([3]), 'utf8')
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'oxlint',
      '--base',
      'HEAD',
      '--scope',
      'worktree',
      '--fail-on',
      'none',
      '--input',
      input,
    ])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).toContain('src/a.ts:3')
  })

  it('does not see uncommitted lines with committed scope', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\nline2\nline3\n')
    const input = join(root, 'report.sarif')
    await writeFile(input, sarif([3]), 'utf8')
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'oxlint',
      '--base',
      'HEAD',
      '--scope',
      'committed',
      '--input',
      input,
    ])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).not.toContain('src/a.ts:3')
  })
})
```

- [ ] **Step 2: Run the test and confirm it fails or exposes a bug**

Run: `pnpm --filter @diff-cov/cli test`
Expected: PASS if Tasks 1–6 are correct. If it fails, fix the implementation, not the test.

- [ ] **Step 3: Run the full CLI suite**

Run: `pnpm --filter @diff-cov/cli test`
Expected: PASS, including coverage e2e.

- [ ] **Step 4: Commit**

```bash
git add packages/cli/test/lint-pipeline.test.ts
git commit -m "test(cli): cover diff-scoped lint pipeline"
```

---

### Task 8: Documentation, changeset and verification

**Files:**

- Modify: `README.md`
- Modify: `packages/cli/README.md`
- Create: `packages/oxlint/README.md` (expand stub)
- Create: `packages/eslint/README.md` (expand stub)
- Create: `.changeset/diff-scoped-lint.md`

- [ ] **Step 1: Update the root README**

Add the two packages to the package table and add a section:

````markdown
## Diff-scoped lint

Gate a change on the lint findings its own lines cover:

```bash
diff-cov oxlint --base stable --scope worktree --fail-on error
diff-cov eslint --base stable --scope worktree --fail-on error
```
````

The linter still scans the whole project; only findings whose range intersects the changed
lines are reported. See [RFC 0001](../../rfc/0001-diff-scoped-lint.md).

````

Add the CI examples from the RFC under a `### CI` subsection.

- [ ] **Step 2: Update the package READMEs**

`packages/oxlint/README.md`:

```markdown
# @diff-cov/oxlint

Oxlint adapter for [`diff-cov`](https://github.com/aprilandjan/diff-cov).

```bash
diff-cov oxlint --base stable --fail-on error
````

It runs `oxlint --format sarif` and normalizes the result into `Finding[]`.

````

`packages/eslint/README.md`:

```markdown
# @diff-cov/eslint

ESLint adapter for [`diff-cov`](https://github.com/aprilandjan/diff-cov).

```bash
diff-cov eslint --base stable --fail-on error
````

It runs `eslint --format json` and normalizes the result into `Finding[]`.

````

`packages/cli/README.md`: add the two subcommands and their flags.

- [ ] **Step 3: Add the changeset**

Create `.changeset/diff-scoped-lint.md`:

```markdown
---
'@diff-cov/core': minor
'@diff-cov/cli': minor
'@diff-cov/oxlint': minor
'@diff-cov/eslint': minor
---

Add diff-scoped lint checks for oxlint and ESLint. The new subcommands report only
findings whose source range intersects the lines a change adds or modifies.
````

- [ ] **Step 4: Format, build and verify**

Run:

```bash
pnpm format
pnpm build
pnpm test
pnpm typecheck
```

Expected: all green. If `pnpm format` rewrites files, include those changes in the commit.

- [ ] **Step 5: Commit**

```bash
git add README.md packages/cli/README.md packages/oxlint/README.md packages/eslint/README.md .changeset/diff-scoped-lint.md
git commit -m "docs: document diff-scoped lint checks"
```

---

## Final verification

- [ ] `pnpm test` passes from a clean checkout.
- [ ] `pnpm typecheck` passes.
- [ ] `pnpm build` produces `dist` for all packages.
- [ ] `diff-cov oxlint --base all --input <sarif>` prints findings and exits 1.
- [ ] `diff-cov eslint --base all --input <json>` prints findings and exits 1.
- [ ] `diff-cov oxlint --base HEAD --scope worktree --input <sarif>` ignores unchanged lines.
- [ ] `diff-cov` with no subcommand still runs the coverage command.
- [ ] No changes to `packages/vitest`, `packages/jest`, or the coverage report model.
