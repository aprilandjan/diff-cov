import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { revParse, runGit } from '@diff-cov/core'
import { main } from '../src/cli.js'
import {
  captureStderr,
  captureStdout,
  commit,
  eslintJson,
  makeRepo,
  write,
  writeFakeBin,
} from './helpers.js'

const CI_ENV_VARS = [
  'GITHUB_BASE_REF',
  'CI_MERGE_REQUEST_TARGET_BRANCH_NAME',
  'CHANGE_TARGET',
  'MR_TARGET_BRANCH',
  'BITBUCKET_PR_DESTINATION_BRANCH',
  'SYSTEM_PULLREQUEST_TARGETBRANCHNAME',
] as const

const savedEnv = new Map<string, string | undefined>()

function clearCiEnv(): void {
  for (const key of CI_ENV_VARS) {
    delete process.env[key]
  }
}

describe('--base target', () => {
  beforeEach(() => {
    savedEnv.clear()
    for (const key of CI_ENV_VARS) {
      savedEnv.set(key, process.env[key])
    }
    clearCiEnv()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = undefined
    for (const key of CI_ENV_VARS) {
      const value = savedEnv.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  async function setupCrossBranchRepo(): Promise<{
    root: string
    mainSha: string
    releaseSha: string
  }> {
    const root = await makeRepo('diff-cov-target-')
    await write(root, 'src/base.ts', 'export const base = 1\n')
    await commit(root, 'init main')
    const mainSha = await revParse(root, 'HEAD')
    await runGit(root, ['update-ref', 'refs/remotes/origin/main', mainSha])

    // Branch A: release/v1.0 adds src/release.ts on top of main.
    await runGit(root, ['switch', '-c', 'release/v1.0'])
    await write(root, 'src/release.ts', 'export const r1 = 1\n')
    await commit(root, 'release v1.0 commit')
    const releaseSha = await revParse(root, 'HEAD')
    await runGit(root, ['update-ref', 'refs/remotes/origin/release/v1.0', releaseSha])

    // Feature branch cut from branch A (release/v1.0), adding src/feat.ts.
    await runGit(root, ['switch', '-c', 'feat/cross-target'])
    await write(root, 'src/feat.ts', 'export const feat = 1\n')
    await commit(root, 'feature commit')

    return { root, mainSha, releaseSha }
  }

  it('diffs against the PR/MR target branch B even when branched from branch A (diff-cov lint)', async () => {
    const { root, mainSha, releaseSha } = await setupCrossBranchRepo()

    const reportPath = await write(
      root,
      'eslint.json',
      JSON.stringify([
        {
          filePath: join(root, 'src/release.ts'),
          messages: [
            { ruleId: 'no-console', severity: 2, message: 'release issue', line: 1, column: 1 },
          ],
        },
        {
          filePath: join(root, 'src/feat.ts'),
          messages: [
            { ruleId: 'no-console', severity: 2, message: 'feat issue', line: 1, column: 1 },
          ],
        },
      ]),
    )

    // Case 1: MR targets release/v1.0 -> only src/feat.ts is in the diff.
    process.env.GITHUB_BASE_REF = 'release/v1.0'
    const stdoutA = captureStdout()
    await main([
      'node',
      'diff-cov',
      'lint',
      '--cwd',
      root,
      '--base',
      'target',
      '--scope',
      'committed',
      '--report-file',
      reportPath,
      '--json',
    ])
    const jsonA = JSON.parse(stdoutA.output())
    expect(process.exitCode).toBe(1)
    expect(jsonA.summary.base).toBe('origin/release/v1.0')
    expect(jsonA.summary.mergeBase).toBe(releaseSha)
    expect(jsonA.findings.map((f: { file: string }) => f.file)).toEqual(['src/feat.ts'])

    // Case 2: Same branch, MR targets main (branch B) -> both src/release.ts and src/feat.ts are in the diff.
    stdoutA.write.mockRestore()
    clearCiEnv()
    process.env.MR_TARGET_BRANCH = 'main'
    const stdoutB = captureStdout()
    await main([
      'node',
      'diff-cov',
      'lint',
      '--cwd',
      root,
      '--base',
      'target',
      '--scope',
      'committed',
      '--report-file',
      reportPath,
      '--json',
    ])
    const jsonB = JSON.parse(stdoutB.output())
    expect(process.exitCode).toBe(1)
    expect(jsonB.summary.base).toBe('origin/main')
    expect(jsonB.summary.mergeBase).toBe(mainSha)
    expect(jsonB.findings.map((f: { file: string }) => f.file)).toEqual([
      'src/feat.ts',
      'src/release.ts',
    ])
  })

  it('works with diff-cov run <preset> --base target', async () => {
    const { root, mainSha } = await setupCrossBranchRepo()
    await writeFakeBin(
      root,
      'eslint',
      `process.stdout.write(${JSON.stringify(
        JSON.stringify([
          {
            filePath: join(root, 'src/release.ts'),
            messages: [
              { ruleId: 'no-console', severity: 2, message: 'release err', line: 1, column: 1 },
            ],
          },
          {
            filePath: join(root, 'src/feat.ts'),
            messages: [
              { ruleId: 'no-console', severity: 2, message: 'feat err', line: 1, column: 1 },
            ],
          },
        ]),
      )})\nprocess.exit(1)\n`,
    )

    process.env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME = 'main'
    const stdout = captureStdout()
    await main([
      'node',
      'diff-cov',
      'run',
      'eslint',
      '--cwd',
      root,
      '--base',
      'target',
      '--scope',
      'committed',
      '--json',
    ])

    const parsed = JSON.parse(stdout.output())
    expect(process.exitCode).toBe(1)
    expect(parsed.summary.base).toBe('origin/main')
    expect(parsed.summary.mergeBase).toBe(mainSha)
    expect(parsed.findings.map((f: { file: string }) => f.file)).toEqual([
      'src/feat.ts',
      'src/release.ts',
    ])
  })

  it('works with coverage command (diff-cov --base target)', async () => {
    const { root, mainSha } = await setupCrossBranchRepo()
    const lcov = [
      'SF:src/release.ts',
      'DA:1,0',
      'end_of_record',
      'SF:src/feat.ts',
      'DA:1,1',
      'end_of_record',
      '',
    ].join('\n')
    await write(root, 'coverage/lcov.info', lcov)

    process.env.GITHUB_BASE_REF = 'main'
    const stdout = captureStdout()
    await main([
      'node',
      'diff-cov',
      '--cwd',
      root,
      '--base',
      'target',
      '--scope',
      'committed',
      '--coverage',
      'coverage/lcov.info',
      '--threshold',
      '90',
      '--json',
    ])

    const parsed = JSON.parse(stdout.output())
    expect(process.exitCode).toBe(1)
    expect(parsed.bases[0].mode).toBe('target')
    expect(parsed.bases[0].ref).toBe('origin/main')
    expect(parsed.bases[0].mergeBase).toBe(mainSha)
    expect(parsed.totals.measured).toBe(2)
    expect(parsed.totals.covered).toBe(1)
  })

  it('honors diffCov.base = "target" in package.json for coverage, lint, and run, while CLI --base overrides it', async () => {
    const { root, mainSha, releaseSha } = await setupCrossBranchRepo()
    await write(root, 'package.json', JSON.stringify({ diffCov: { base: 'target' } }))
    const reportPath = await write(
      root,
      'eslint.json',
      eslintJson(join(root, 'src/release.ts'), [1]),
    )
    await writeFakeBin(
      root,
      'eslint',
      `process.stdout.write(${JSON.stringify(eslintJson(join(root, 'src/release.ts'), [1]))})\nprocess.exit(1)\n`,
    )
    await write(
      root,
      'coverage/lcov.info',
      [
        'SF:src/release.ts',
        'DA:1,1',
        'end_of_record',
        'SF:src/feat.ts',
        'DA:1,1',
        'end_of_record',
        '',
      ].join('\n'),
    )

    process.env.GITHUB_BASE_REF = 'main'

    // 1. Coverage picks up diffCov.base = "target" -> origin/main
    const covOut = captureStdout()
    await main([
      'node',
      'diff-cov',
      '--cwd',
      root,
      '--scope',
      'committed',
      '--coverage',
      'coverage/lcov.info',
      '--json',
    ])
    const covJson = JSON.parse(covOut.output())
    expect(process.exitCode).toBe(0)
    expect(covJson.bases[0].mode).toBe('target')
    expect(covJson.bases[0].ref).toBe('origin/main')
    expect(covJson.bases[0].mergeBase).toBe(mainSha)
    covOut.write.mockRestore()

    // 2. diff-cov lint picks up diffCov.base = "target" -> origin/main (includes src/release.ts)
    const lintOut = captureStdout()
    await main([
      'node',
      'diff-cov',
      'lint',
      '--cwd',
      root,
      '--scope',
      'committed',
      '--report-file',
      reportPath,
      '--json',
    ])
    const lintJson = JSON.parse(lintOut.output())
    expect(process.exitCode).toBe(1)
    expect(lintJson.summary.base).toBe('origin/main')
    expect(lintJson.findings).toHaveLength(1)
    lintOut.write.mockRestore()

    // 3. diff-cov run picks up diffCov.base = "target" -> origin/main
    const runOut = captureStdout()
    await main([
      'node',
      'diff-cov',
      'run',
      'eslint',
      '--cwd',
      root,
      '--scope',
      'committed',
      '--json',
    ])
    const runJson = JSON.parse(runOut.output())
    expect(process.exitCode).toBe(1)
    expect(runJson.summary.base).toBe('origin/main')
    expect(runJson.findings).toHaveLength(1)
    runOut.write.mockRestore()

    // 4. Explicit CLI --base stable overrides diffCov.base = "target" -> origin/release/v1.0
    const overrideOut = captureStdout()
    await main([
      'node',
      'diff-cov',
      'lint',
      '--cwd',
      root,
      '--base',
      'stable',
      '--scope',
      'committed',
      '--report-file',
      reportPath,
      '--json',
    ])
    const overrideJson = JSON.parse(overrideOut.output())
    expect(process.exitCode).toBe(0)
    expect(overrideJson.summary.base).toBe('origin/release/v1.0')
    expect(overrideJson.summary.mergeBase).toBe(releaseSha)
    expect(overrideJson.findings).toHaveLength(0)
  })

  it('falls back to stable with a clear warning when no CI target env var is set', async () => {
    const { root, releaseSha } = await setupCrossBranchRepo()
    const reportPath = await write(root, 'eslint.json', eslintJson(join(root, 'src/feat.ts'), [1]))

    const stdout = captureStdout()
    await main([
      'node',
      'diff-cov',
      'lint',
      '--cwd',
      root,
      '--base',
      'target',
      '--scope',
      'committed',
      '--report-file',
      reportPath,
      '--json',
    ])

    const parsed = JSON.parse(stdout.output())
    expect(process.exitCode).toBe(1)
    expect(parsed.summary.base).toBe('origin/release/v1.0')
    expect(parsed.summary.mergeBase).toBe(releaseSha)
    expect(parsed.summary.warning).toBe(
      'No CI PR/MR target branch env var found; falling back to stable (origin/release/v1.0).',
    )
  })

  it('prints the target fallback warning in text and GitHub output', async () => {
    const { root } = await setupCrossBranchRepo()
    const reportPath = await write(root, 'eslint.json', eslintJson(join(root, 'src/feat.ts'), [1]))

    const stdout = captureStdout()
    await main([
      'node',
      'diff-cov',
      'lint',
      '--cwd',
      root,
      '--base',
      'target',
      '--scope',
      'committed',
      '--report-file',
      reportPath,
    ])
    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain(
      'warning: No CI PR/MR target branch env var found; falling back to stable',
    )
    stdout.write.mockRestore()

    process.exitCode = undefined
    const githubOut = captureStdout()
    const stderr = captureStderr()
    await main([
      'node',
      'diff-cov',
      'lint',
      '--cwd',
      root,
      '--base',
      'target',
      '--scope',
      'committed',
      '--report-file',
      reportPath,
      '--github',
    ])
    expect(process.exitCode).toBe(1)
    expect(githubOut.output()).toContain('::error')
    expect(stderr.output()).toContain('No CI PR/MR target branch env var found')
  })

  it('prints the target fallback warning when there are no changed lines', async () => {
    const root = await makeRepo('diff-cov-target-')
    await write(root, 'src/base.ts', 'export const base = 1\n')
    await commit(root, 'init')
    const headSha = await revParse(root, 'HEAD')
    await runGit(root, ['update-ref', 'refs/remotes/origin/main', headSha])
    const reportPath = await write(root, 'eslint.json', '[]')

    const stdout = captureStdout()
    await main([
      'node',
      'diff-cov',
      'lint',
      '--cwd',
      root,
      '--base',
      'target',
      '--scope',
      'committed',
      '--report-file',
      reportPath,
    ])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).toContain('no changed lines')
    expect(stdout.output()).toContain(
      'warning: No CI PR/MR target branch env var found; falling back to stable',
    )
  })

  it('exits 2 with an actionable git fetch hint when the CI target branch is missing locally', async () => {
    const { root } = await setupCrossBranchRepo()
    const reportPath = await write(root, 'eslint.json', eslintJson(join(root, 'src/feat.ts'), [1]))

    process.env.GITHUB_BASE_REF = 'release/not-fetched'
    const stderr = captureStderr()
    await main([
      'node',
      'diff-cov',
      'lint',
      '--cwd',
      root,
      '--base',
      'target',
      '--scope',
      'committed',
      '--report-file',
      reportPath,
    ])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('GITHUB_BASE_REF')
    expect(stderr.output()).toContain('git fetch origin release/not-fetched')
  })
})
