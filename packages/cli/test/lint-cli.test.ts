import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runGit } from '@diff-cov/core'
import { createProgram, main } from '../src/cli.js'
import {
  captureStderr,
  captureStdout,
  commit,
  eslintJson,
  makeRepo,
  sarif,
  stylelintJson,
  write,
} from './helpers.js'

describe('lint command', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = undefined
  })

  it('registers lint and run instead of the old tool subcommands', () => {
    const program = createProgram()
    const names = program.commands.map((command) => command.name())
    expect(names).toEqual(['lint', 'run'])
    expect(names).not.toContain('oxlint')
    expect(names).not.toContain('eslint')
    expect(names).not.toContain('stylelint')
  })

  it('auto-detects ESLint JSON from a report file', async () => {
    const root = await makeRepo()
    const input = await write(root, 'report.json', eslintJson(join(root, 'src/a.ts'), [1]))
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'lint', '--base', 'all', '--cwd', root, '--report-file', input])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:1:1')
  })

  it.each([
    ['ESLint JSON', (root: string) => eslintJson(join(root, 'src/a.ts'), [1])],
    ['Stylelint JSON', (root: string) => stylelintJson(join(root, 'src/a.css'), [1])],
    ['SARIF', (root: string) => sarif(join(root, 'src/a.ts'), [1])],
  ])('reads %s from stdin', async (_label, fixture) => {
    const root = await makeRepo()
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'lint', '--base', 'all', '--cwd', root, '--report-file', '-'], {
      stdin: async () => fixture(root),
    })

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain(':1:1')
  })

  it('accepts an empty array as a valid report with no findings', async () => {
    const root = await makeRepo()
    const input = await write(root, 'empty.json', '[]')
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'lint', '--base', 'all', '--cwd', root, '--report-file', input])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).toContain('no problems on the repository')
  })

  it('exits 2 when the report file is missing', async () => {
    const root = await makeRepo()
    const stderr = captureStderr()

    await main([
      'node',
      'diff-cov',
      'lint',
      '--base',
      'all',
      '--cwd',
      root,
      '--report-file',
      join(root, 'missing.json'),
    ])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('Report file not found')
  })

  it('exits 2 for an empty report', async () => {
    const root = await makeRepo()
    const input = await write(root, 'empty.txt', '')
    const stderr = captureStderr()

    await main(['node', 'diff-cov', 'lint', '--base', 'all', '--cwd', root, '--report-file', input])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('report is empty')
  })

  it('exits 2 and lists accepted shapes for invalid JSON', async () => {
    const root = await makeRepo()
    const input = await write(root, 'bad.json', 'not json')
    const stderr = captureStderr()

    await main(['node', 'diff-cov', 'lint', '--base', 'all', '--cwd', root, '--report-file', input])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('not valid JSON')
    expect(stderr.output()).toContain('ESLint JSON')
    expect(stderr.output()).toContain('SARIF')
  })

  it('exits 2 and lists accepted shapes for an undetectable report', async () => {
    const root = await makeRepo()
    const input = await write(root, 'unknown.json', JSON.stringify({ files: [] }))
    const stderr = captureStderr()

    await main(['node', 'diff-cov', 'lint', '--base', 'all', '--cwd', root, '--report-file', input])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('Unrecognized report format')
    expect(stderr.output()).toContain('Stylelint JSON')
  })

  it('emits GitHub annotations with a trailing newline', async () => {
    const root = await makeRepo()
    const input = await write(root, 'report.sarif', sarif(join(root, 'src/a.ts'), [1]))
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'lint',
      '--base',
      'all',
      '--cwd',
      root,
      '--report-file',
      input,
      '--github',
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toMatch(/::error .*\n$/)
  })

  it('honors shared flags placed before the subcommand', async () => {
    const root = await makeRepo()
    const input = await write(root, 'report.sarif', sarif(join(root, 'src/a.ts'), [1]))
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      '--json',
      '--base',
      'all',
      '--cwd',
      root,
      'lint',
      '--report-file',
      input,
    ])

    expect(process.exitCode).toBe(1)
    const output = JSON.parse(stdout.output()) as {
      findings: Array<{ file: string; startLine: number }>
    }
    expect(output.findings[0]).toMatchObject({ file: 'src/a.ts', startLine: 1 })
  })

  it('exits 2 for an invalid option value', async () => {
    const stderr = captureStderr()

    await main(['node', 'diff-cov', 'lint', '--report-file', 'x.json', '--severity', 'bogus'])

    expect(process.exitCode).toBe(2)
    expect(stderr.write).toHaveBeenCalled()
  })

  it('validates the report before the no-changed-lines shortcut', async () => {
    const root = await makeRepo()
    const input = await write(root, 'bad.json', 'not json')
    const stderr = captureStderr()

    await main([
      'node',
      'diff-cov',
      'lint',
      '--base',
      'HEAD',
      '--cwd',
      root,
      '--report-file',
      input,
    ])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('not valid JSON')
  })

  it('requires --report-file', async () => {
    const stderr = captureStderr()

    await main(['node', 'diff-cov', 'lint'])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('report-file')
  })

  it('resolves relative SARIF paths from the working directory', async () => {
    const root = await makeRepo()
    const packageDir = join(root, 'packages/app')
    await write(root, 'packages/app/src/a.js', 'line1\n')
    await commit(root, 'init')
    await write(root, 'packages/app/src/a.js', 'line1\nline2\n')
    await runGit(root, ['add', 'packages/app/src/a.js'])
    await write(packageDir, 'report.sarif', sarif('src/a.js', [2]))
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'lint',
      '--cwd',
      packageDir,
      '--scope',
      'staged',
      '--report-file',
      'report.sarif',
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('packages/app/src/a.js:2')
  })

  it('warns when every finding resolves to a missing file', async () => {
    const root = await makeRepo()
    const packageDir = join(root, 'packages/app')
    await write(root, 'packages/app/src/a.js', 'line1\n')
    await commit(root, 'init')
    await write(root, 'packages/app/src/a.js', 'line1\nline2\n')
    await runGit(root, ['add', 'packages/app/src/a.js'])
    await write(packageDir, 'report.sarif', sarif('pkg/src/a.js', [2]))
    const stdout = captureStdout()
    const stderr = captureStderr()

    await main([
      'node',
      'diff-cov',
      'lint',
      '--cwd',
      packageDir,
      '--scope',
      'staged',
      '--report-file',
      'report.sarif',
    ])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).not.toContain('packages/app/src/a.js:2')
    expect(stderr.output()).toContain('missing from the repository')
  })

  it('filters staged lines and reports a null base', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    await write(root, 'src/a.ts', 'line1\nline2\n')
    await runGit(root, ['add', 'src/a.ts'])
    const input = await write(root, 'report.json', eslintJson(join(root, 'src/a.ts'), [1, 2]))
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'lint',
      '--scope',
      'staged',
      '--cwd',
      root,
      '--report-file',
      input,
      '--json',
    ])

    expect(process.exitCode).toBe(1)
    const output = JSON.parse(stdout.output()) as {
      findings: Array<{ startLine: number }>
      summary: { base: string | null; scope: string }
    }
    expect(output.findings.map((finding) => finding.startLine)).toEqual([2])
    expect(output.summary.base).toBeNull()
    expect(output.summary.scope).toBe('staged')
  })
})
