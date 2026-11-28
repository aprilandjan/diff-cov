import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collect } from '../src/index.js'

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
                region: { startLine: 2 },
              },
            },
          ],
        },
      ],
    },
  ],
})

async function fakeOxlint(body: string): Promise<{ dir: string; script: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'oxlint-adapter-'))
  const script = join(dir, 'fake-oxlint.mjs')
  await writeFile(script, body, 'utf8')
  return { dir, script }
}

describe('collect', () => {
  it('passes SARIF format and user args, then parses stdout', async () => {
    const { dir, script } = await fakeOxlint(`
      const args = process.argv.slice(2)
      if (!args.includes('--type-aware')) process.exit(4)
      const index = args.indexOf('--format')
      if (index < 0 || args[index + 1] !== 'sarif') process.exit(5)
      process.stdout.write(${JSON.stringify(sarif)})
    `)

    const findings = await collect({
      cwd: dir,
      command: { program: process.execPath, args: [script] },
      args: ['--type-aware'],
    })

    expect(findings).toHaveLength(1)
    expect(findings[0]?.file).toBe('src/a.ts')
    expect(findings[0]?.startLine).toBe(2)
  })

  it('raises OXLINT_FAILED when the linter fails', async () => {
    const { dir, script } = await fakeOxlint(`
      process.stderr.write('boom')
      process.exit(1)
    `)

    await expect(
      collect({ cwd: dir, command: { program: process.execPath, args: [script] } }),
    ).rejects.toMatchObject({ code: 'OXLINT_FAILED' })
  })

  it('raises OXLINT_BAD_OUTPUT when stdout is not JSON', async () => {
    const { dir, script } = await fakeOxlint(`
      process.stdout.write('not json')
    `)

    await expect(
      collect({ cwd: dir, command: { program: process.execPath, args: [script] } }),
    ).rejects.toMatchObject({ code: 'OXLINT_BAD_OUTPUT' })
  })
})
