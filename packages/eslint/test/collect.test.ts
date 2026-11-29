import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collect } from '../src/index.js'

const json = (cwd: string) =>
  JSON.stringify([
    {
      filePath: join(cwd, 'src/a.ts'),
      messages: [
        {
          ruleId: 'no-console',
          severity: 2,
          message: 'Unexpected console statement.',
          line: 2,
          column: 1,
        },
      ],
    },
  ])

async function fakeEslint(
  body: string | ((dir: string) => string),
): Promise<{ dir: string; script: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'eslint-adapter-'))
  const script = join(dir, 'fake-eslint.mjs')
  await writeFile(script, typeof body === 'string' ? body : body(dir), 'utf8')
  return { dir, script }
}

describe('collect', () => {
  it('passes JSON format and user args, then parses stdout', async () => {
    const { dir, script } = await fakeEslint(
      (dir) => `
      const args = process.argv.slice(2)
      if (!args.includes('--max-warnings=0')) process.exit(4)
      const index = args.indexOf('--format')
      if (index < 0 || args[index + 1] !== 'json') process.exit(5)
      process.stdout.write(${JSON.stringify(json(dir))})
    `,
    )

    const findings = await collect({
      cwd: dir,
      command: { program: process.execPath, args: [script] },
      args: ['--max-warnings=0'],
    })

    expect(findings).toHaveLength(1)
    expect(findings[0]?.file).toBe('src/a.ts')
  })

  it('raises ESLINT_FAILED when the linter fails', async () => {
    const { dir, script } = await fakeEslint(`
      process.stderr.write('boom')
      process.exit(1)
    `)

    await expect(
      collect({ cwd: dir, command: { program: process.execPath, args: [script] } }),
    ).rejects.toMatchObject({ code: 'ESLINT_FAILED' })
  })

  it('raises ESLINT_BAD_OUTPUT when stdout is not JSON', async () => {
    const { dir, script } = await fakeEslint(`
      process.stdout.write('not json')
    `)

    await expect(
      collect({ cwd: dir, command: { program: process.execPath, args: [script] } }),
    ).rejects.toMatchObject({ code: 'ESLINT_BAD_OUTPUT' })
  })
})
