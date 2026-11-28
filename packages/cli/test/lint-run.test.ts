import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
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

  it('does not block on warnings hidden by severity', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\nline2\n')
    const stdout = captureStdout()

    const code = await runLint({
      cwd: root,
      adapter: fakeAdapter([finding(2, 'warning')]),
      base: 'HEAD',
      scope: 'worktree',
      severity: 'error',
      failOn: 'warning',
      color: false,
    })

    expect(code).toBe(0)
    expect(stdout.output()).not.toContain('src/a.ts:2')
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
    expect(stdout.output()).toContain('no changed lines')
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

  it('counts untracked files as fully changed in worktree scope', async () => {
    const root = await makeRepo()
    await write(root, 'src/b.ts', 'line1\nline2\n')
    const stdout = captureStdout()

    const code = await runLint({
      cwd: root,
      adapter: fakeAdapter([
        {
          file: 'src/b.ts',
          startLine: 2,
          endLine: 2,
          rule: 'no-console',
          severity: 'error',
          message: 'problem',
        },
      ]),
      base: 'HEAD',
      scope: 'worktree',
      color: false,
    })

    expect(code).toBe(1)
    expect(stdout.output()).toContain('src/b.ts:2')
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
