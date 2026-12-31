import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runGit } from '@diff-cov/core'
import { main } from '../src/cli.js'
import { sanitizeBaseLinterArgs } from '../src/run/base-scan.js'
import { captureStdout, commit, makeRepo, write, writeFakeBin } from './helpers.js'

/**
 * Writes a fake `oxlint` binary that actually reads target files from process.cwd()
 * and emits realistic SARIF findings for:
 *   - `eslint(max-lines)` when line count > 20 (reported on last line)
 *   - `eslint(complexity)` on `function <name>(...) { ... }` when branch count > 3 (full span)
 *   - `sonarjs(cognitive-complexity)` on `function <name>(...) { ... }` when `if` count > 3 (header line only)
 *   - `eslint(no-console)` on lines containing `console.log`
 * Also appends each invocation's `{ cwd, argv }` to `logFile`.
 */
function dynamicOxlintScript(logFile: string): string {
  return `
const { readFileSync, readdirSync, statSync, appendFileSync } = require('node:fs')
const { join, relative, sep } = require('node:path')

const rawArgs = process.argv.slice(2)
appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ cwd: process.cwd(), argv: rawArgs }) + '\\n')

const targets = []
for (let i = 0; i < rawArgs.length; i += 1) {
  const arg = rawArgs[i]
  if (arg === '--format' || arg === '-c' || arg === '--config') {
    i += 1
    continue
  }
  if (arg.startsWith('-')) continue
  targets.push(arg)
}

function walk(entry) {
  const stat = statSync(entry)
  if (stat.isFile()) return entry.endsWith('.ts') ? [entry] : []
  const found = []
  for (const name of readdirSync(entry)) {
    if (name === '.git' || name === 'node_modules') continue
    found.push(...walk(join(entry, name)))
  }
  return found
}

const files = []
for (const target of targets.length ? targets : ['.']) {
  files.push(...walk(target))
}

const results = []
for (const file of files) {
  const content = readFileSync(file, 'utf8')
  const lines = content.split('\\n')
  const lineCount = content.endsWith('\\n') ? lines.length - 1 : lines.length
  const uri = relative(process.cwd(), file).split(sep).join('/')

  if (lineCount > 20) {
    results.push({
      ruleId: 'eslint(max-lines)',
      level: 'error',
      message: { text: \`File has too many lines (\${lineCount}).\` },
      locations: [{ physicalLocation: { artifactLocation: { uri }, region: { startLine: lineCount, endLine: lineCount } } }],
    })
  }

  let fnStart = -1
  let fnName = null
  let branches = 0
  for (let i = 0; i < lineCount; i += 1) {
    const line = lines[i]
    const lineNo = i + 1
    if (line.includes('console.log')) {
      results.push({
        ruleId: 'eslint(no-console)',
        level: 'error',
        message: { text: 'Unexpected console statement.' },
        locations: [{ physicalLocation: { artifactLocation: { uri }, region: { startLine: lineNo, endLine: lineNo } } }],
      })
    }
    const fnMatch = /^export function (\\w+)\\(/.exec(line)
    if (fnMatch) {
      fnStart = lineNo
      fnName = fnMatch[1]
      branches = 1
      continue
    }
    if (fnStart > 0) {
      if (line.includes('if (')) branches += 1
      if (line.trim() === '}') {
        if (branches > 3) {
          results.push({
            ruleId: 'eslint(complexity)',
            level: 'error',
            message: { text: \`function \\\`\${fnName}\\\` has a complexity of \${branches}. Maximum allowed is 3.\` },
            locations: [{ physicalLocation: { artifactLocation: { uri }, region: { startLine: fnStart, endLine: lineNo } } }],
          })
          results.push({
            ruleId: 'sonarjs(cognitive-complexity)',
            level: 'error',
            message: { text: \`Refactor this function to reduce its Cognitive Complexity from \${branches} to the 3 allowed.\` },
            locations: [{ physicalLocation: { artifactLocation: { uri }, region: { startLine: fnStart, endLine: fnStart } } }],
          })
        }
        fnStart = -1
        fnName = null
        branches = 0
      }
    }
  }
}

process.stdout.write(JSON.stringify({ version: '2.1.0', runs: [{ results }] }))
process.exit(results.length > 0 ? 1 : 0)
`
}

interface Invocation {
  cwd: string
  argv: string[]
}

async function readInvocations(logFile: string): Promise<Invocation[]> {
  const raw = await readFile(logFile, 'utf8')
  return raw
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Invocation)
}

function makeLargeFile(extraLines: number, middleLine = 'const middle = 1'): string {
  const lines = ['export const header = 0']
  for (let i = 1; i <= 10; i += 1) lines.push(`const a${i} = ${i}`)
  lines.push(middleLine)
  for (let i = 1; i <= 10 + extraLines; i += 1) lines.push(`const b${i} = ${i}`)
  return `${lines.join('\n')}\n`
}

function makeComplexFunction(
  branches: number,
  bodyNote = 'const note = 1',
  prefixLines = 0,
): string {
  const lines: string[] = []
  for (let i = 1; i <= prefixLines; i += 1) lines.push(`const pad${i} = ${i}`)
  lines.push('export function compute(x: number) {')
  lines.push(`  ${bodyNote}`)
  for (let i = 1; i <= branches; i += 1) {
    lines.push(`  if (x === ${i}) return ${i}`)
  }
  lines.push('  return 0')
  lines.push('}')
  return `${lines.join('\n')}\n`
}

describe('sanitizeBaseLinterArgs', () => {
  it('strips mutating and output flags while preserving config and rule flags', () => {
    const root = '/repo'
    const runCwd = '/repo/packages/app'
    expect(
      sanitizeBaseLinterArgs(
        [
          '--fix',
          '--fix-suggestions',
          '--fix-type=suggestion',
          '--cache',
          '--cache-location',
          '.eslintcache',
          '-o',
          'out.json',
          '--format=json',
          '-D',
          'pedantic',
          '-c',
          './.oxlintrc.json',
          '--config',
          '../../../external.json',
        ],
        runCwd,
        root,
      ),
    ).toEqual([
      '-D',
      'pedantic',
      '-c',
      './.oxlintrc.json',
      '--config',
      resolve(runCwd, '../../../external.json'),
    ])
  })
})

describe('diff-cov run worsen-only', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = undefined
  })

  it('blocks a pre-existing max-lines file when an edit in the middle increases total lines', async () => {
    const root = await makeRepo()
    const logFile = join(root, '.invocations.jsonl')
    await write(root, 'src/big.ts', makeLargeFile(5)) // 27 lines (> 20)
    await commit(root, 'init')
    await write(root, 'src/big.ts', makeLargeFile(8)) // 30 lines, diff is in middle, max-lines reported on line 30
    await writeFakeBin(root, 'oxlint', dynamicOxlintScript(logFile))
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'run', 'oxlint', '--base', 'HEAD', '--cwd', root])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('File has too many lines (30). [27 → 30 (+3)]')
    const calls = await readInvocations(logFile)
    expect(calls).toHaveLength(2)
  })

  it('emits delta in JSON output when an aggregate rule worsens', async () => {
    const root = await makeRepo()
    const logFile = join(root, '.invocations.jsonl')
    await write(root, 'src/big.ts', makeLargeFile(5))
    await commit(root, 'init')
    await write(root, 'src/big.ts', makeLargeFile(7))
    await writeFakeBin(root, 'oxlint', dynamicOxlintScript(logFile))
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'run', 'oxlint', '--json', '--base', 'HEAD', '--cwd', root])

    expect(process.exitCode).toBe(1)
    const parsed = JSON.parse(stdout.output()) as {
      findings: Array<{ rule: string; delta?: { before: number; after: number } }>
    }
    expect(parsed.findings).toHaveLength(1)
    expect(parsed.findings[0]?.rule).toBe('eslint(max-lines)')
    expect(parsed.findings[0]?.delta).toEqual({ before: 27, after: 29 })
  })

  it('allows an in-place bug fix in an oversized file when total lines stay unchanged', async () => {
    const root = await makeRepo()
    const logFile = join(root, '.invocations.jsonl')
    await write(root, 'src/big.ts', makeLargeFile(5, 'const middle = 1'))
    await commit(root, 'init')
    await write(root, 'src/big.ts', makeLargeFile(5, 'const middle = 2'))
    await writeFakeBin(root, 'oxlint', dynamicOxlintScript(logFile))
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'run', 'oxlint', '--base', 'HEAD', '--cwd', root])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).toContain('no problems on changed lines')
    expect(stdout.output()).toContain('1 pre-existing aggregate finding(s) unchanged or improved')
  })

  it('allows an edit inside an already complex function when complexity does not increase', async () => {
    const root = await makeRepo()
    const logFile = join(root, '.invocations.jsonl')
    await write(root, 'src/complex.ts', makeComplexFunction(4, 'const note = 1'))
    await commit(root, 'init')
    await write(root, 'src/complex.ts', makeComplexFunction(4, 'const note = 2'))
    await writeFakeBin(root, 'oxlint', dynamicOxlintScript(logFile))
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'run', 'oxlint', '--base', 'HEAD', '--cwd', root])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).toContain('2 pre-existing aggregate finding(s) unchanged or improved')
  })

  it('blocks when complexity and header-only cognitive-complexity worsen even after line shifts', async () => {
    const root = await makeRepo()
    const logFile = join(root, '.invocations.jsonl')
    await write(root, 'src/complex.ts', makeComplexFunction(4, 'const note = 1', 0))
    await commit(root, 'init')
    // Insert 4 lines above function AND add a branch inside -> header shifts from line 1 to line 5, complexity 5 -> 6.
    await write(root, 'src/complex.ts', makeComplexFunction(5, 'const note = 1', 4))
    await writeFakeBin(root, 'oxlint', dynamicOxlintScript(logFile))
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'run', 'oxlint', '--base', 'HEAD', '--cwd', root])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('eslint(complexity)')
    expect(stdout.output()).toContain('sonarjs(cognitive-complexity)')
    expect(stdout.output()).toContain('[5 → 6 (+1)]')
  })

  it('compares against HEAD in --scope staged mode', async () => {
    const root = await makeRepo()
    const logFile = join(root, '.invocations.jsonl')
    await write(root, 'src/big.ts', makeLargeFile(5))
    await commit(root, 'init')
    await write(root, 'src/big.ts', makeLargeFile(5, 'const middle = 99'))
    await runGit(root, ['add', 'src/big.ts'])
    await writeFakeBin(root, 'oxlint', dynamicOxlintScript(logFile))
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'run', 'oxlint', '--scope', 'staged', '--cwd', root])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).toContain('1 pre-existing aggregate finding(s) unchanged or improved')
  })

  it('falls back to line-intersection behavior and skips base scan with --no-worsen-only', async () => {
    const root = await makeRepo()
    const logFile = join(root, '.invocations.jsonl')
    await write(root, 'src/complex.ts', makeComplexFunction(4, 'const note = 1'))
    await commit(root, 'init')
    await write(root, 'src/complex.ts', makeComplexFunction(4, 'const note = 2'))
    await writeFakeBin(root, 'oxlint', dynamicOxlintScript(logFile))
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'run',
      'oxlint',
      '--no-worsen-only',
      '--base',
      'HEAD',
      '--cwd',
      root,
    ])

    // Full-span complexity intersects changed line 2 so it blocks, while header-only cognitive-complexity on line 1 is missed.
    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('eslint(complexity)')
    expect(stdout.output()).not.toContain('sonarjs(cognitive-complexity)')
    const calls = await readInvocations(logFile)
    expect(calls).toHaveLength(1)
  })

  it('does not trigger a base scan when no aggregate rules fire', async () => {
    const root = await makeRepo()
    const logFile = join(root, '.invocations.jsonl')
    await write(root, 'src/small.ts', 'export const a = 1\n')
    await commit(root, 'init')
    await write(root, 'src/small.ts', 'export const a = 1\nconsole.log(a)\n')
    await writeFakeBin(root, 'oxlint', dynamicOxlintScript(logFile))
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'run', 'oxlint', '--base', 'HEAD', '--cwd', root])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('eslint(no-console)')
    const calls = await readInvocations(logFile)
    expect(calls).toHaveLength(1)
  })

  it('does not trigger a base scan for newly added files and blocks their aggregate findings', async () => {
    const root = await makeRepo()
    const logFile = join(root, '.invocations.jsonl')
    await write(root, 'src/init.ts', 'export const ok = true\n')
    await commit(root, 'init')
    await write(root, 'src/fresh.ts', makeLargeFile(5))
    await writeFakeBin(root, 'oxlint', dynamicOxlintScript(logFile))
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'run', 'oxlint', '--base', 'HEAD', '--cwd', root])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/fresh.ts')
    expect(stdout.output()).toContain('eslint(max-lines)')
    const calls = await readInvocations(logFile)
    expect(calls).toHaveLength(1)
  })

  it('strips --fix during the base scan', async () => {
    const root = await makeRepo()
    const logFile = join(root, '.invocations.jsonl')
    await write(root, 'src/big.ts', makeLargeFile(5))
    await commit(root, 'init')
    await write(root, 'src/big.ts', makeLargeFile(5, 'const middle = 2'))
    await writeFakeBin(root, 'oxlint', dynamicOxlintScript(logFile))
    captureStdout()

    await main([
      'node',
      'diff-cov',
      'run',
      'oxlint',
      '--base',
      'HEAD',
      '--cwd',
      root,
      '--linter-arg=--fix',
    ])

    expect(process.exitCode).toBe(0)
    const calls = await readInvocations(logFile)
    expect(calls).toHaveLength(2)
    expect(calls[0]?.argv).toContain('--fix')
    expect(calls[1]?.argv).not.toContain('--fix')
  })

  it('handles renamed files by restoring oldPath in base scan', async () => {
    const root = await makeRepo()
    const logFile = join(root, '.invocations.jsonl')
    await write(root, 'src/old.ts', makeLargeFile(5, 'const middle = 1'))
    await commit(root, 'init')
    await runGit(root, ['mv', 'src/old.ts', 'src/renamed.ts'])
    await write(root, 'src/renamed.ts', makeLargeFile(5, 'const middle = 2'))
    await runGit(root, ['add', 'src/renamed.ts'])
    await writeFakeBin(root, 'oxlint', dynamicOxlintScript(logFile))
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'run', 'oxlint', '--scope', 'staged', '--cwd', root])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).toContain('1 pre-existing aggregate finding(s) unchanged or improved')
  })

  it('reads worsenOnly from diff-cov.config.mjs and allows CLI --worsen-only to override it', async () => {
    const root = await makeRepo()
    const logFile = join(root, '.invocations.jsonl')
    await write(root, 'diff-cov.config.mjs', 'export default { worsenOnly: false }\n')
    await write(root, 'src/complex.ts', makeComplexFunction(4, 'const note = 1'))
    await commit(root, 'init')
    await write(root, 'src/complex.ts', makeComplexFunction(4, 'const note = 2'))
    await writeFakeBin(root, 'oxlint', dynamicOxlintScript(logFile))

    // With config worsenOnly: false, no base scan runs and full-span complexity blocks.
    captureStdout()
    await main(['node', 'diff-cov', 'run', 'oxlint', '--base', 'HEAD', '--cwd', root])
    expect(process.exitCode).toBe(1)
    expect(await readInvocations(logFile)).toHaveLength(1)

    vi.restoreAllMocks()
    process.exitCode = undefined

    // Explicit --worsen-only overrides config and suppresses unchanged complexity.
    captureStdout()
    await main([
      'node',
      'diff-cov',
      'run',
      'oxlint',
      '--worsen-only',
      '--base',
      'HEAD',
      '--cwd',
      root,
    ])
    expect(process.exitCode).toBe(0)
    expect(await readInvocations(logFile)).toHaveLength(3)
  })
})
