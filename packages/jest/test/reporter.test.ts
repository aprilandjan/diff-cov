import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Config } from '@jest/types'
import type { AggregatedResult } from '@jest/test-result'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runGit } from '@diff-cov/core'
import { DiffCovJestReporter } from '../src/index.js'

async function makeRepo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'diff-cov-jest-'))
  await runGit(root, ['init', '-b', 'main'])
  await runGit(root, ['config', 'user.email', 'test@example.com'])
  await runGit(root, ['config', 'user.name', 'DiffCov Test'])
  await runGit(root, ['config', 'commit.gpgsign', 'false'])
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(join(root, 'src', 'a.ts'), 'line1\n', 'utf8')
  await runGit(root, ['add', '-A'])
  await runGit(root, ['commit', '-m', 'init'])
  await writeFile(join(root, 'src', 'a.ts'), 'line1\nline2\nline3\n', 'utf8')
  return root
}

function makeConfig(root: string, collectCoverage = true): Config.GlobalConfig {
  return { rootDir: root, watch: false, collectCoverage } as unknown as Config.GlobalConfig
}

function makeResults(root: string, coverage = true): AggregatedResult {
  const coverageMap = coverage
    ? {
        files: () => [join(root, 'src', 'a.ts')],
        fileCoverageFor: () => ({
          getLineCoverage: () => ({ 1: 1, 2: 0, 3: 1 }),
        }),
      }
    : undefined
  return { coverageMap, success: true } as unknown as AggregatedResult
}

function captureLog(): { log: ReturnType<typeof vi.spyOn>; output: () => string } {
  let text = ''
  const log = vi.spyOn(console, 'log').mockImplementation(((chunk: unknown) => {
    text += String(chunk) + '\n'
  }) as never)
  return { log, output: () => text }
}

describe('DiffCovJestReporter', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = 0
  })

  it('reports worktree diff coverage and can fail the run', async () => {
    const root = await makeRepo()
    const stdout = captureLog()
    const reporter = new DiffCovJestReporter(makeConfig(root), {
      base: 'HEAD',
      threshold: 90,
      failOnError: true,
    })

    await reporter.onRunComplete(new Set(), makeResults(root))

    expect(stdout.output()).toContain('Diff coverage 50.0% (1/2)')
    expect(stdout.output()).toContain('FAIL')
    expect(process.exitCode).toBe(1)
  })

  it('does not fail when failOnError is off', async () => {
    const root = await makeRepo()
    captureLog()
    const reporter = new DiffCovJestReporter(makeConfig(root), {
      base: 'HEAD',
      threshold: 90,
    })

    await reporter.onRunComplete(new Set(), makeResults(root))

    expect(process.exitCode).toBe(0)
  })

  it('warns when coverage is not enabled', async () => {
    const root = await makeRepo()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const reporter = new DiffCovJestReporter(makeConfig(root, false), { base: 'HEAD' })

    await reporter.onRunComplete(new Set(), makeResults(root, false))

    expect(warn).toHaveBeenCalledWith(
      'diff-cov: coverage was not collected; run Jest with --coverage.',
    )
  })
})
