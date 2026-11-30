import { chmod, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { vi } from 'vitest'
import { runGit } from '@diff-cov/core'

export async function makeRepo(prefix = 'diff-cov-test-'): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  await runGit(root, ['init', '-b', 'main'])
  await runGit(root, ['config', 'user.email', 'test@example.com'])
  await runGit(root, ['config', 'user.name', 'DiffCov Test'])
  await runGit(root, ['config', 'commit.gpgsign', 'false'])
  return root
}

export async function write(root: string, path: string, content: string): Promise<string> {
  const full = join(root, path)
  await mkdir(dirname(full), { recursive: true })
  await writeFile(full, content, 'utf8')
  return full
}

export async function commit(root: string, message: string): Promise<void> {
  await runGit(root, ['add', '-A'])
  await runGit(root, ['commit', '-m', message])
}

export function captureStdout(): { write: ReturnType<typeof vi.spyOn>; output: () => string } {
  let text = ''
  const write = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
    text += String(chunk)
    return true
  }) as never)
  return { write, output: () => text }
}

export function captureStderr(): { write: ReturnType<typeof vi.spyOn>; output: () => string } {
  let text = ''
  const write = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => {
    text += String(chunk)
    return true
  }) as never)
  return { write, output: () => text }
}

export async function writeFakeBin(root: string, tool: string, body: string): Promise<string> {
  const path = join(root, 'node_modules', '.bin', tool)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `#!/usr/bin/env node\n${body}`, 'utf8')
  await chmod(path, 0o755)
  return path
}

export function eslintJson(file: string, lines: number[], severity = 2): string {
  return JSON.stringify([
    {
      filePath: file,
      messages: lines.map((line) => ({
        ruleId: 'no-console',
        severity,
        message: `problem ${line}`,
        line,
        column: 1,
      })),
    },
  ])
}

export function stylelintJson(file: string, lines: number[]): string {
  return JSON.stringify([
    {
      source: file,
      warnings: lines.map((line) => ({
        rule: 'block-no-empty',
        severity: 'error',
        text: `problem ${line} (block-no-empty)`,
        line,
        column: 1,
      })),
    },
  ])
}

export function sarif(file: string, lines: number[]): string {
  return JSON.stringify({
    version: '2.1.0',
    runs: [
      {
        results: lines.map((line) => ({
          ruleId: 'eslint(no-console)',
          level: 'error',
          message: { text: `problem ${line}` },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: file },
                region: { startLine: line },
              },
            },
          ],
        })),
      },
    ],
  })
}
