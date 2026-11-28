import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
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

function sarifFor(file: string, lines: number[]): string {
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
                artifactLocation: { uri: file },
                region: { startLine: line },
              },
            },
          ],
        })),
      },
    ],
  })
}

function sarif(lines: number[]): string {
  return sarifFor('src/a.ts', lines)
}

function sarifForFileUri(file: string, lines: number[]): string {
  return sarifFor(pathToFileURL(file).href, lines)
}

function eslintJson(root: string, lines: number[]): string {
  return JSON.stringify([
    {
      filePath: join(root, 'src/a.ts'),
      messages: lines.map((line) => ({
        ruleId: 'no-console',
        severity: 2,
        message: `problem ${line}`,
        line,
        column: 1,
      })),
    },
  ])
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
      '--cwd',
      root,
      '--input',
      input,
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:3')
    expect(stdout.output()).not.toContain('src/a.ts:1')
  })

  it('filters ESLint JSON findings through the same pipeline', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\nline2\nline3\n')
    const input = join(root, 'report.json')
    await writeFile(input, eslintJson(root, [1, 3]), 'utf8')
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'eslint',
      '--base',
      'HEAD',
      '--scope',
      'worktree',
      '--cwd',
      root,
      '--input',
      input,
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:3')
    expect(stdout.output()).not.toContain('src/a.ts:1')
  })

  it('matches findings in a path containing spaces', async () => {
    const root = await makeRepo()
    await write(root, 'src dir/a b.ts', 'line1\n')
    await runGit(root, ['add', '-A'])
    await runGit(root, ['commit', '-m', 'add spaced file'])
    await write(root, 'src dir/a b.ts', 'line1\nline2\n')
    const input = join(root, 'report.sarif')
    await writeFile(input, sarifFor('src dir/a b.ts', [2]), 'utf8')
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'oxlint',
      '--base',
      'HEAD',
      '--scope',
      'worktree',
      '--cwd',
      root,
      '--input',
      input,
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src dir/a b.ts:2')
  })

  it('matches an absolute file URI for the changed file', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\nline2\nline3\n')
    const input = join(root, 'report.sarif')
    await writeFile(input, sarifForFileUri(join(root, 'src/a.ts'), [3]), 'utf8')
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'oxlint',
      '--base',
      'HEAD',
      '--scope',
      'worktree',
      '--cwd',
      root,
      '--input',
      input,
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:3')
  })

  it('reports every finding with base all', async () => {
    const root = await makeRepo()
    const input = join(root, 'report.sarif')
    await writeFile(input, sarif([1, 2]), 'utf8')
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'oxlint', '--base', 'all', '--cwd', root, '--input', input])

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
      '--cwd',
      root,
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
      '--cwd',
      root,
      '--input',
      input,
    ])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).not.toContain('src/a.ts:3')
  })
})
