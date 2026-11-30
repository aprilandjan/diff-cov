import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collectStagedChanges } from '../src/diff.js'
import { runGit } from '../src/git.js'

async function makeRepo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'diff-cov-staged-'))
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

describe('collectStagedChanges', () => {
  it('collects HEAD-to-index changes and ignores unstaged work', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\nline2\n')
    await runGit(root, ['add', '-A'])
    await runGit(root, ['commit', '-m', 'init'])

    await write(root, 'src/a.ts', 'line1\nchanged\nline3\n')
    await runGit(root, ['add', 'src/a.ts'])
    // An edit after staging must not count.
    await write(root, 'src/a.ts', 'line1\nchanged\nline3\nline4\n')
    // An untracked file must not count either.
    await write(root, 'src/b.ts', 'new\n')

    const files = await collectStagedChanges(root)
    expect(files.map((file) => file.path)).toEqual(['src/a.ts'])
    expect([...(files[0]?.added ?? [])]).toEqual([2, 3])
  })

  it('includes a staged new file and skips a staged deletion', async () => {
    const root = await makeRepo()
    await write(root, 'src/gone.ts', 'a\nb\n')
    await runGit(root, ['add', '-A'])
    await runGit(root, ['commit', '-m', 'init'])

    await write(root, 'src/new.ts', 'x\ny\nz\n')
    await runGit(root, ['add', 'src/new.ts'])
    await runGit(root, ['rm', 'src/gone.ts'])

    const files = await collectStagedChanges(root)
    expect(files).toHaveLength(1)
    expect(files[0]?.path).toBe('src/new.ts')
    expect(files[0]?.status).toBe('added')
    expect([...(files[0]?.added ?? [])]).toEqual([1, 2, 3])
  })

  it('works before the first commit', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'a\nb\n')
    await runGit(root, ['add', 'src/a.ts'])

    const files = await collectStagedChanges(root)
    expect(files[0]?.path).toBe('src/a.ts')
    expect([...(files[0]?.added ?? [])]).toEqual([1, 2])
  })
})
