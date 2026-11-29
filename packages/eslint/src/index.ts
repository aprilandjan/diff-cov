import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DiffCovError, type Finding } from '@diff-cov/core'
import { parseEslintJson } from './json.js'

export const name = 'eslint'

export interface AdapterCommand {
  program: string
  args: string[]
}

export interface CollectOptions {
  cwd: string
  args?: string[]
  command?: AdapterCommand
}

export function parse(content: string, options: { cwd: string }): Finding[] {
  try {
    return parseEslintJson(JSON.parse(content), options)
  } catch {
    throw new DiffCovError('ESLint did not return valid JSON.', 'ESLINT_BAD_OUTPUT')
  }
}

export async function collect(options: CollectOptions): Promise<Finding[]> {
  const command = options.command ?? resolveCommand(options.cwd)
  const args = [...command.args, ...(options.args ?? []), '.', '--format', 'json']
  const result = spawnSync(command.program, args, {
    cwd: options.cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })

  if (result.error) {
    throw new DiffCovError(`Cannot run ESLint: ${result.error.message}`, 'ESLINT_FAILED')
  }

  const stdout = result.stdout?.trim() ?? ''
  if (!stdout) {
    throw new DiffCovError(
      `ESLint produced no output (exit ${result.status}).\n${result.stderr?.trim() ?? ''}`,
      'ESLINT_FAILED',
    )
  }

  return parse(stdout, { cwd: options.cwd })
}

function resolveCommand(cwd: string): AdapterCommand {
  const bin = process.platform === 'win32' ? 'eslint.cmd' : 'eslint'
  const local = join(cwd, 'node_modules', '.bin', bin)
  if (existsSync(local)) return { program: local, args: [] }

  const probe = spawnSync('eslint', ['--version'], { cwd, encoding: 'utf8' })
  if (!probe.error && probe.status === 0) return { program: 'eslint', args: [] }

  return { program: 'npx', args: ['-y', 'eslint'] }
}

export { parseEslintJson } from './json.js'
