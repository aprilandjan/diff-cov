import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('cross-spawn', () => {
  const forbidden = () => {
    throw new Error('diff-cov lint must not start a process')
  }
  return {
    default: { spawn: forbidden, spawnSync: forbidden },
    spawn: forbidden,
    spawnSync: forbidden,
  }
})

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  const forbidden = () => {
    throw new Error('diff-cov lint must not start a process')
  }
  return {
    ...actual,
    spawn: vi.fn(forbidden),
    spawnSync: vi.fn(forbidden),
  }
})

describe('lint command process execution', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = undefined
  })

  it('never spawns a linter', async () => {
    const { main } = await import('../src/cli.js')
    const { captureStdout, eslintJson, makeRepo, write } = await import('./helpers.js')
    const root = await makeRepo()
    const input = await write(root, 'report.json', eslintJson(join(root, 'src/a.ts'), [1]))
    captureStdout()

    await main(['node', 'diff-cov', 'lint', '--base', 'all', '--cwd', root, '--report-file', input])

    expect(process.exitCode).toBe(1)
  })
})
