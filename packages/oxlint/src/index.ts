import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DiffCovError, type Finding } from '@diff-cov/core'
import { parseOxlintSarif } from './sarif.js'

export const name = 'oxlint'

export interface AdapterCommand {
  program: string
  args: string[]
}

export interface CollectOptions {
  cwd: string
  args?: string[]
  command?: AdapterCommand
}

export function parse(content: string, _options?: { cwd: string }): Finding[] {
  try {
    return parseOxlintSarif(JSON.parse(content))
  } catch {
    throw new DiffCovError('oxlint did not return valid SARIF JSON.', 'OXLINT_BAD_OUTPUT')
  }
}

export async function collect(options: CollectOptions): Promise<Finding[]> {
  const command = options.command ?? resolveCommand(options.cwd)
  const args = [...command.args, ...(options.args ?? []), '.', '--format', 'sarif']
  const result = spawnSync(command.program, args, {
    cwd: options.cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })

  if (result.error) {
    throw new DiffCovError(`Cannot run oxlint: ${result.error.message}`, 'OXLINT_FAILED')
  }

  const stdout = result.stdout?.trim() ?? ''
  if (!stdout) {
    throw new DiffCovError(
      `oxlint produced no output (exit ${result.status}).\n${result.stderr?.trim() ?? ''}`,
      'OXLINT_FAILED',
    )
  }

  return parse(stdout)
}

function resolveCommand(cwd: string): AdapterCommand {
  const bin = process.platform === 'win32' ? 'oxlint.cmd' : 'oxlint'
  const local = join(cwd, 'node_modules', '.bin', bin)
  if (existsSync(local)) return { program: local, args: [] }

  const probe = spawnSync('oxlint', ['--version'], { cwd, encoding: 'utf8' })
  if (!probe.error && probe.status === 0) return { program: 'oxlint', args: [] }

  return { program: 'npx', args: ['-y', 'oxlint'] }
}

export { normalizeSarifUri, parseOxlintSarif } from './sarif.js'
