import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runGit } from '@diff-cov/core'
import { main } from '../src/cli.js'
import {
  captureStdout,
  commit,
  eslintJson,
  makeRepo,
  sarif,
  stylelintJson,
  write,
} from './helpers.js'

async function lint(root: string, report: string, args: string[]): Promise<void> {
  const input = await write(root, 'report.json', report)
  await main(['node', 'diff-cov', 'lint', '--cwd', root, '--report-file', input, ...args])
}

describe('lint pipeline', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = undefined
  })

  it('filters ESLint JSON findings to worktree changes', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    await write(root, 'src/a.ts', 'line1\nline2\nline3\n')
    const stdout = captureStdout()

    await lint(root, eslintJson(join(root, 'src/a.ts'), [1, 3]), [
      '--base',
      'HEAD',
      '--scope',
      'worktree',
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:3')
    expect(stdout.output()).not.toContain('src/a.ts:1')
  })

  it('filters Stylelint JSON findings to worktree changes', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.css', 'a {}\nb {}\nc {}\n')
    await commit(root, 'init')
    await write(root, 'src/a.css', 'a {}\nb {}\nchanged {}\n')
    const stdout = captureStdout()

    await lint(root, stylelintJson(join(root, 'src/a.css'), [1, 3]), [
      '--base',
      'HEAD',
      '--scope',
      'worktree',
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.css:3')
    expect(stdout.output()).not.toContain('src/a.css:1')
  })

  it('filters SARIF findings to worktree changes', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    await write(root, 'src/a.ts', 'line1\nline2\nline3\n')
    const stdout = captureStdout()

    await lint(root, sarif('src/a.ts', [1, 3]), ['--base', 'HEAD', '--scope', 'worktree'])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:3')
    expect(stdout.output()).not.toContain('src/a.ts:1')
  })

  it('matches an absolute file URI for the changed file', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    await write(root, 'src/a.ts', 'line1\nline2\nline3\n')
    const stdout = captureStdout()

    await lint(root, sarif(pathToFileURL(join(root, 'src/a.ts')).href, [3]), [
      '--base',
      'HEAD',
      '--scope',
      'worktree',
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:3')
  })

  it('reports every finding with base all', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    const stdout = captureStdout()

    await lint(root, sarif('src/a.ts', [1]), ['--base', 'all'])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:1')
  })

  it('does not block with fail-on none', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    await write(root, 'src/a.ts', 'line1\nline2\n')
    const stdout = captureStdout()

    await lint(root, sarif('src/a.ts', [2]), ['--base', 'HEAD', '--fail-on', 'none'])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).toContain('src/a.ts:2')
  })

  it('filters to staged lines even with --base all', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    await write(root, 'src/a.ts', 'line1\nline2\nline3\n')
    await runGit(root, ['add', 'src/a.ts'])
    await write(root, 'src/a.ts', 'line1\nline2\nline3\nline4\n')
    const stdout = captureStdout()

    await lint(root, eslintJson(join(root, 'src/a.ts'), [1, 2, 3, 4]), [
      '--scope',
      'staged',
      '--base',
      'all',
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:2')
    expect(stdout.output()).toContain('src/a.ts:3')
    expect(stdout.output()).not.toContain('src/a.ts:1')
    expect(stdout.output()).not.toContain('src/a.ts:4')
  })

  it('does not include uncommitted lines in committed scope', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    await write(root, 'src/a.ts', 'line1\nline2\nline3\n')
    const stdout = captureStdout()

    await lint(root, sarif('src/a.ts', [3]), ['--base', 'HEAD', '--scope', 'committed'])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).not.toContain('src/a.ts:3')
  })

  it('matches findings in a path containing spaces', async () => {
    const root = await makeRepo()
    await write(root, 'src dir/a b.ts', 'line1\n')
    await commit(root, 'init')
    await write(root, 'src dir/a b.ts', 'line1\nline2\n')
    const stdout = captureStdout()

    await lint(root, sarif('src dir/a b.ts', [2]), ['--base', 'HEAD', '--scope', 'worktree'])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src dir/a b.ts:2')
  })

  it('reports no changed lines without requiring a matching finding', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    const stdout = captureStdout()

    await lint(root, sarif('src/a.ts', [1]), ['--base', 'HEAD', '--scope', 'committed'])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).toContain('no changed lines')
  })
})
