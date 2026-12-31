import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collectChanges } from '../src/diff.js'
import { DiffCovError } from '../src/errors.js'
import { detectCiTargetBranch, resolveBase, revParse, runGit } from '../src/git.js'

async function makeRepo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'diff-cov-git-'))
  await runGit(root, ['init', '-b', 'main'])
  await runGit(root, ['config', 'user.email', 'test@example.com'])
  await runGit(root, ['config', 'user.name', 'DiffCov Test'])
  await runGit(root, ['config', 'commit.gpgsign', 'false'])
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

describe('git integration', () => {
  it('resolves merge-base and collects committed added lines', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    const mainSha = await revParse(root, 'HEAD')

    await runGit(root, ['switch', '-c', 'feature'])
    await write(root, 'src/a.ts', 'line1\nline2\nline3\n')
    await commit(root, 'feature')

    const base = await resolveBase(root, 'main')
    expect(base.mode).toBe('branch')
    expect(base.mergeBase).toBe(mainSha)
    expect(base.distance).toBe(1)

    const changes = await collectChanges(root, base, { scope: 'committed' })
    expect(changes).toHaveLength(1)
    expect(changes[0]?.path).toBe('src/a.ts')
    expect([...(changes[0]?.added ?? [])]).toEqual([2, 3])
  })

  it('uses the closest remote-tracking ref in auto mode', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    const mainSha = await revParse(root, 'HEAD')
    await runGit(root, ['update-ref', 'refs/remotes/origin/main', mainSha])

    await runGit(root, ['switch', '-c', 'feature'])
    await write(root, 'src/a.ts', 'line1\nline2\n')
    await commit(root, 'feature')

    const base = await resolveBase(root, 'auto')
    expect(base.mode).toBe('auto')
    expect(base.ref).toBe('origin/main')
    expect(base.mergeBase).toBe(mainSha)
  })

  it('uses the closest trunk in stable mode', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    const mainSha = await revParse(root, 'HEAD')
    await runGit(root, ['update-ref', 'refs/remotes/origin/main', mainSha])

    await runGit(root, ['switch', '-c', 'feature'])
    await write(root, 'src/a.ts', 'line1\nline2\n')
    await commit(root, 'feature')

    const base = await resolveBase(root, 'stable')
    expect(base.mode).toBe('stable')
    expect(base.ref).toBe('origin/main')
    expect(base.mergeBase).toBe(mainSha)
  })

  it('collects unstaged and untracked changes in worktree scope', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')

    await write(root, 'src/a.ts', 'line1\nline2\n')
    await write(root, 'src/new.ts', 'a\nb\n')

    const base = await resolveBase(root, 'main')
    const changes = await collectChanges(root, base, { scope: 'worktree' })

    const modified = changes.find((file) => file.path === 'src/a.ts')
    const added = changes.find((file) => file.path === 'src/new.ts')
    expect([...(modified?.added ?? [])]).toEqual([2])
    expect(added?.status).toBe('added')
    expect([...(added?.added ?? [])]).toEqual([1, 2])
  })
})

describe('detectCiTargetBranch', () => {
  it.each([
    ['GITHUB_BASE_REF', 'main', 'main'],
    ['CI_MERGE_REQUEST_TARGET_BRANCH_NAME', 'release/v1.0', 'release/v1.0'],
    ['CHANGE_TARGET', 'develop', 'develop'],
    ['MR_TARGET_BRANCH', 'release/v2.0', 'release/v2.0'],
    ['BITBUCKET_PR_DESTINATION_BRANCH', 'master', 'master'],
    ['SYSTEM_PULLREQUEST_TARGETBRANCHNAME', 'refs/heads/main', 'main'],
  ])('detects %s', (envVar, raw, expected) => {
    expect(detectCiTargetBranch({ [envVar]: raw })).toEqual({
      branch: expected,
      envVar,
    })
  })

  it('respects provider priority and skips blank values', () => {
    expect(
      detectCiTargetBranch({
        GITHUB_BASE_REF: '   ',
        CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'refs/heads/',
        CHANGE_TARGET: 'release/jenkins',
        MR_TARGET_BRANCH: 'release/other',
      }),
    ).toEqual({
      branch: 'release/jenkins',
      envVar: 'CHANGE_TARGET',
    })

    expect(
      detectCiTargetBranch({
        GITHUB_BASE_REF: 'main',
        CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'develop',
      }),
    ).toEqual({
      branch: 'main',
      envVar: 'GITHUB_BASE_REF',
    })
  })

  it('strips refs/heads/ and refs/remotes/ prefixes', () => {
    expect(detectCiTargetBranch({ GITHUB_BASE_REF: '  refs/heads/release/v1.2  ' })).toEqual({
      branch: 'release/v1.2',
      envVar: 'GITHUB_BASE_REF',
    })
    expect(detectCiTargetBranch({ MR_TARGET_BRANCH: 'refs/remotes/origin/release/v1.2' })).toEqual({
      branch: 'origin/release/v1.2',
      envVar: 'MR_TARGET_BRANCH',
    })
  })

  it('returns null when no CI target env var is set', () => {
    expect(detectCiTargetBranch({})).toBeNull()
  })
})

describe('resolveBase target mode', () => {
  it('prefers origin/<branch> over a stale local branch of the same name', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'v1\n')
    await commit(root, 'init')
    const staleLocalMain = await revParse(root, 'HEAD')

    await runGit(root, ['switch', '-c', 'feature'])
    await write(root, 'src/a.ts', 'v1\nv2\n')
    await commit(root, 'advance origin main')
    const freshOriginMain = await revParse(root, 'HEAD')
    await runGit(root, ['update-ref', 'refs/remotes/origin/main', freshOriginMain])

    await write(root, 'src/a.ts', 'v1\nv2\nv3\n')
    await commit(root, 'feature work')

    expect(await revParse(root, 'main')).toBe(staleLocalMain)

    const base = await resolveBase(root, 'target', 'HEAD', {
      GITHUB_BASE_REF: 'refs/heads/main',
    })
    expect(base.mode).toBe('target')
    expect(base.ref).toBe('origin/main')
    expect(base.mergeBase).toBe(freshOriginMain)
    expect(base.distance).toBe(1)
    expect(base.warnings).toEqual([])
  })

  it('matches a unique non-origin remote ref when origin/<branch> is absent', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    const releaseSha = await revParse(root, 'HEAD')
    await runGit(root, ['update-ref', 'refs/remotes/upstream/release/v1.0', releaseSha])

    await runGit(root, ['switch', '-c', 'feature'])
    await write(root, 'src/a.ts', 'line1\nline2\n')
    await commit(root, 'feature')

    const base = await resolveBase(root, 'target', 'HEAD', {
      CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'release/v1.0',
    })
    expect(base.mode).toBe('target')
    expect(base.ref).toBe('upstream/release/v1.0')
    expect(base.mergeBase).toBe(releaseSha)
  })

  it('matches a direct remote ref when the env var already includes remote prefix', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    const targetSha = await revParse(root, 'HEAD')
    await runGit(root, ['update-ref', 'refs/remotes/origin/release/v2.0', targetSha])

    await runGit(root, ['switch', '-c', 'feature'])
    await write(root, 'src/a.ts', 'line1\nline2\n')
    await commit(root, 'feature')

    const base = await resolveBase(root, 'target', 'HEAD', {
      MR_TARGET_BRANCH: 'refs/remotes/origin/release/v2.0',
    })
    expect(base.mode).toBe('target')
    expect(base.ref).toBe('origin/release/v2.0')
    expect(base.mergeBase).toBe(targetSha)
  })

  it('falls back to a local branch when no remote ref matches', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    const mainSha = await revParse(root, 'HEAD')

    await runGit(root, ['switch', '-c', 'feature'])
    await write(root, 'src/a.ts', 'line1\nline2\n')
    await commit(root, 'feature')

    const base = await resolveBase(root, 'target', 'HEAD', {
      CHANGE_TARGET: 'main',
    })
    expect(base.mode).toBe('target')
    expect(base.ref).toBe('main')
    expect(base.mergeBase).toBe(mainSha)
  })

  it('throws BASE_NOT_FOUND when the CI target branch does not exist locally', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    const mainSha = await revParse(root, 'HEAD')
    await runGit(root, ['update-ref', 'refs/remotes/origin/main', mainSha])

    await expect(
      resolveBase(root, 'target', 'HEAD', { GITHUB_BASE_REF: 'release/missing' }),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof DiffCovError &&
        error.code === 'BASE_NOT_FOUND' &&
        error.message.includes('GITHUB_BASE_REF') &&
        error.message.includes('git fetch origin release/missing'),
    )
  })

  it('falls back to stable with a warning when no CI target env var is present', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    const mainSha = await revParse(root, 'HEAD')
    await runGit(root, ['update-ref', 'refs/remotes/origin/main', mainSha])

    await runGit(root, ['switch', '-c', 'feature'])
    await write(root, 'src/a.ts', 'line1\nline2\n')
    await commit(root, 'feature')

    const base = await resolveBase(root, 'target', 'HEAD', {})
    expect(base.mode).toBe('stable')
    expect(base.ref).toBe('origin/main')
    expect(base.mergeBase).toBe(mainSha)
    expect(base.warnings).toContain(
      'No CI PR/MR target branch env var found; falling back to stable (origin/main).',
    )
  })

  it('does not alter stable mode even when CI target env vars are set', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    const mainSha = await revParse(root, 'HEAD')
    await runGit(root, ['update-ref', 'refs/remotes/origin/main', mainSha])

    await runGit(root, ['switch', '-c', 'release/v1.0'])
    await write(root, 'src/v1.ts', 'v1\n')
    await commit(root, 'release v1')
    const v1Sha = await revParse(root, 'HEAD')
    await runGit(root, ['update-ref', 'refs/remotes/origin/release/v1.0', v1Sha])

    await runGit(root, ['switch', '-c', 'feature'])
    await write(root, 'src/feat.ts', 'feat\n')
    await commit(root, 'feature')

    const stableBase = await resolveBase(root, 'stable', 'HEAD', {
      GITHUB_BASE_REF: 'main',
    })
    expect(stableBase.mode).toBe('stable')
    expect(stableBase.ref).toBe('origin/release/v1.0')
    expect(stableBase.mergeBase).toBe(v1Sha)
  })
})
