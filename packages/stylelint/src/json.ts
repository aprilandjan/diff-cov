import { realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Finding, Severity } from '@diff-cov/core'

interface StylelintWarning {
  line?: number
  column?: number
  endLine?: number
  endColumn?: number
  rule?: string
  severity?: string
  text?: string
}

interface StylelintResult {
  source?: string
  warnings?: StylelintWarning[]
  parseErrors?: StylelintWarning[]
  ignored?: boolean
}

export function parseStylelintJson(input: unknown, options: { cwd: string }): Finding[] {
  if (!Array.isArray(input)) return []

  const cwd = normalizePath(options.cwd)
  const findings: Finding[] = []
  for (const result of input as StylelintResult[]) {
    if (!result.source || result.source.startsWith('<')) continue
    if (result.ignored) continue

    const absolute = isAbsolute(result.source) ? result.source : resolve(cwd, result.source)
    const file = relative(cwd, normalizePath(absolute)).split(sep).join('/')

    for (const warning of result.warnings ?? []) {
      if (!warning.rule) continue
      const severity: Severity = warning.severity === 'warning' ? 'warning' : 'error'
      const finding = toFinding(warning, file, warning.rule, severity)
      if (finding) findings.push(finding)
    }

    for (const warning of result.parseErrors ?? []) {
      const finding = toFinding(warning, file, 'parse-error', 'error')
      if (finding) findings.push(finding)
    }
  }
  return findings
}

function toFinding(
  warning: StylelintWarning,
  file: string,
  rule: string,
  severity: Severity,
): Finding | null {
  const line = warning.line
  if (typeof line !== 'number' || line <= 0) return null

  const finding: Finding = {
    file,
    startLine: line,
    endLine:
      typeof warning.endLine === 'number' && warning.endLine >= line ? warning.endLine : line,
    rule,
    severity,
    message: stripRuleSuffix(warning.text, rule),
  }
  if (typeof warning.column === 'number') finding.startColumn = warning.column
  if (typeof warning.endColumn === 'number') finding.endColumn = warning.endColumn
  return finding
}

function stripRuleSuffix(text: string | undefined, rule: string): string {
  const message = text ?? ''
  const suffix = ` (${rule})`
  return message.endsWith(suffix) ? message.slice(0, -suffix.length) : message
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
