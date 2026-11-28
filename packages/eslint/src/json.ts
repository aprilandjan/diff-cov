import { relative, sep } from 'node:path'
import type { Finding, Severity } from '@diff-cov/core'

interface EslintMessage {
  ruleId?: string | null
  severity?: number
  message?: string
  line?: number
  endLine?: number
  column?: number
  endColumn?: number
  fatal?: boolean
}

interface EslintResult {
  filePath?: string
  messages?: EslintMessage[]
}

export function parseEslintJson(input: unknown, options: { cwd: string }): Finding[] {
  if (!Array.isArray(input)) return []

  const findings: Finding[] = []
  for (const result of input as EslintResult[]) {
    if (!result.filePath) continue
    const file = relative(options.cwd, result.filePath).split(sep).join('/')

    for (const message of result.messages ?? []) {
      const line = message.line
      if (typeof line !== 'number' || line <= 0) continue

      const rule = message.ruleId ?? (message.fatal ? 'parse-error' : null)
      if (!rule) continue

      const severity: Severity = message.severity === 2 ? 'error' : 'warning'
      const finding: Finding = {
        file,
        startLine: line,
        endLine: message.endLine ?? line,
        rule,
        severity,
        message: message.message ?? '',
      }
      if (typeof message.column === 'number') finding.startColumn = message.column
      if (typeof message.endColumn === 'number') finding.endColumn = message.endColumn
      findings.push(finding)
    }
  }
  return findings
}
