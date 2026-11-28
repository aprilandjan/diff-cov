import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runGit } from '@diff-cov/core'
import { createProgram, main } from '../src/cli.js'

async function makeRepo(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'diff-cov-cli-lint-'))
  await runGit(root, ['init', '-b', 'main'])
  await runGit(root, ['config', 'user.email', 'test@example.com'])
  await runGit(root, ['config', 'user.name', 'DiffCov Test'])
  await runGit(root, ['config', 'commit.gpgsign', 'false'])
  await write(root, 'src/a.ts', 'line1\n')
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

const sarif = JSON.stringify({
  version: '2.1.0',
  runs: [
    {
      results: [
        {
          ruleId: 'eslint(no-console)',
          level: 'error',
          message: { text: 'Unexpected console statement.' },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: 'src/a.ts' },
                region: { startLine: 3, startColumn: 1, endColumn: 12 },
              },
            },
          ],
        },
      ],
    },
  ],
})

function eslintJson(root: string): string {
  return JSON.stringify([
    {
      filePath: join(root, 'src/a.ts'),
      messages: [
        {
          ruleId: 'no-console',
          severity: 2,
          message: 'Unexpected console statement.',
          line: 3,
          column: 1,
        },
      ],
    },
  ])
}

describe('lint subcommands', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = undefined
  })

  it('registers oxlint and eslint subcommands', () => {
    const program = createProgram()
    expect(program.commands.map((command) => command.name())).toEqual(
      expect.arrayContaining(['oxlint', 'eslint']),
    )
  })

  it('runs the oxlint subcommand from an input file', async () => {
    const root = await makeRepo()
    const input = join(root, 'report.sarif')
    await writeFile(input, sarif, 'utf8')
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'oxlint', '--base', 'all', '--cwd', root, '--input', input])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:3:1')
  })

  it('emits GitHub annotations with a trailing newline', async () => {
    const root = await makeRepo()
    const input = join(root, 'report.sarif')
    await writeFile(input, sarif, 'utf8')
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'oxlint',
      '--base',
      'all',
      '--cwd',
      root,
      '--input',
      input,
      '--github',
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toMatch(/::error .*\n$/)
  })

  it('honors shared flags placed before the subcommand', async () => {
    const root = await makeRepo()
    const input = join(root, 'report.sarif')
    await writeFile(input, sarif, 'utf8')
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      '--json',
      '--base',
      'all',
      '--cwd',
      root,
      'oxlint',
      '--input',
      input,
    ])

    expect(process.exitCode).toBe(1)
    const output = JSON.parse(stdout.output()) as {
      findings: Array<{ file: string; startLine: number }>
    }
    expect(output.findings[0]).toMatchObject({ file: 'src/a.ts', startLine: 3 })
  })

  it('exits 2 for an invalid option value', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)

    await main(['node', 'diff-cov', 'oxlint', '--severity', 'bogus'])

    expect(process.exitCode).toBe(2)
    expect(stderr).toHaveBeenCalled()
  })

  it('runs the eslint subcommand without failing in advisory mode', async () => {
    const root = await makeRepo()
    const input = join(root, 'report.json')
    await writeFile(input, eslintJson(root), 'utf8')
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'eslint',
      '--base',
      'all',
      '--cwd',
      root,
      '--input',
      input,
      '--fail-on',
      'none',
    ])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).toContain('src/a.ts:3:1')
  })

  it('validates --input before the no-changes shortcut', async () => {
    const root = await makeRepo()
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)

    await main([
      'node',
      'diff-cov',
      'oxlint',
      '--base',
      'HEAD',
      '--cwd',
      root,
      '--input',
      join(root, 'missing.sarif'),
    ])

    expect(process.exitCode).toBe(2)
    expect(stderr).toHaveBeenCalled()
  })

  it('validates input content before the no-changes shortcut', async () => {
    const root = await makeRepo()
    const input = join(root, 'bad.sarif')
    await writeFile(input, 'not json', 'utf8')
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)

    await main(['node', 'diff-cov', 'oxlint', '--base', 'HEAD', '--cwd', root, '--input', input])

    expect(process.exitCode).toBe(2)
    expect(stderr).toHaveBeenCalled()
  })

  it('exits 2 when the input file is missing', async () => {
    const root = await makeRepo()
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)

    await main([
      'node',
      'diff-cov',
      'oxlint',
      '--base',
      'all',
      '--cwd',
      root,
      '--input',
      join(root, 'missing.sarif'),
    ])

    expect(process.exitCode).toBe(2)
    expect(stderr).toHaveBeenCalled()
  })
})
