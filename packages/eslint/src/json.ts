import { realpathSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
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

  const cwd = normalizePath(options.cwd)
  const findings: Finding[] = []
  for (const result of input as EslintResult[]) {
    if (!result.filePath) continue
    const file = relative(cwd, normalizePath(result.filePath)).split(sep).join('/')

    for (const message of result.messages ?? []) {
      const line = message.line
      if (typeof line !== 'number' || line <= 0) continue

      const rule = message.ruleId ?? (message.fatal ? 'parse-error' : null)
      if (!rule) continue

      const severity: Severity = message.severity === 2 ? 'error' : 'warning'
      const endLine =
        typeof message.endLine === 'number' && message.endLine >= line ? message.endLine : line
      const finding: Finding = {
        file,
        startLine: line,
        endLine,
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

function normalizePath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    // Resolve the deepest existing ancestor so a missing file still yields a
    // canonical path (macOS exposes /var as a symlink to /private/var).
    let current = path
    const suffix: string[] = []
    while (true) {
      const parent = dirname(current)
      if (parent === current) return path
      suffix.unshift(basename(current))
      current = parent
      try {
        return join(realpathSync(current), ...suffix)
      } catch {
        // keep walking up
      }
    }
  }
}
