import { resolve } from 'node:path'
import { getRepoRoot, type BaseSpec, type Severity } from '@diff-cov/core'
import { parseReport } from './adapters.js'
import { runLintFilter, type LintScope } from './filter.js'
import { readReportInput } from './input.js'

export interface LintInputOptions {
  cwd: string
  reportFile: string
  base?: BaseSpec | 'all'
  scope?: LintScope
  severity?: Severity
  failOn?: Severity | 'none'
  json?: boolean
  github?: boolean
  color: boolean
  verbose?: boolean
  stdin?: () => Promise<string>
}

export async function runLintInput(options: LintInputOptions): Promise<number> {
  const startCwd = resolve(options.cwd)
  await getRepoRoot(startCwd)
  const input = await readReportInput(options.reportFile, {
    cwd: startCwd,
    ...(options.stdin ? { stdin: options.stdin } : {}),
  })
  // Report paths are relative to the linter's working directory. For input mode
  // that is the directory the user invoked the command from (`--cwd`). Absolute
  // paths in the report are unaffected.
  const parsed = parseReport(input.content, { cwd: startCwd })

  return runLintFilter({ ...options, reportCwd: startCwd }, async () => ({
    findings: parsed.findings,
    source: input.source,
    format: parsed.format,
  }))
}
