import pc from 'picocolors'
import type { Finding } from '@diff-cov/core'

export interface LintSummary {
  base: string | null
  mergeBase: string | null
  commits: number
  scope: 'worktree' | 'committed' | 'staged' | 'all'
  changedFiles: number
  findings: number
  blocking: number
  warning: string | null
}

export function formatJson(findings: Finding[], summary: LintSummary): string {
  return JSON.stringify({ findings, summary }, null, 2)
}

function escapeData(value: string): string {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
}

function escapeProperty(value: string): string {
  return escapeData(value).replace(/:/g, '%3A').replace(/,/g, '%2C')
}

function formatDelta(finding: Finding): string {
  if (!finding.delta) return ''
  const diff = finding.delta.after - finding.delta.before
  const sign = diff >= 0 ? `+${diff}` : String(diff)
  return ` [${finding.delta.before} → ${finding.delta.after} (${sign})]`
}

export function formatGithub(findings: Finding[]): string {
  const output = findings
    .map((finding) => {
      const level = finding.severity === 'error' ? 'error' : 'warning'
      const endLine = finding.endLine ?? finding.startLine
      const column = finding.startColumn ?? 1
      const endColumn = finding.endColumn ?? column
      const file = escapeProperty(finding.file)
      const message = escapeData(`${finding.message}${formatDelta(finding)} (${finding.rule})`)
      return `::${level} file=${file},line=${finding.startLine},endLine=${endLine},col=${column},endColumn=${endColumn}::${message}`
    })
    .join('\n')
  return output ? `${output}\n` : ''
}

export function formatText(
  findings: Finding[],
  summary: LintSummary,
  options: {
    color: boolean
    changedFiles: number
    suppressed: number
    worsenOnlySuppressed?: number
  },
): string {
  const lines: string[] = []
  const paint = (severity: Finding['severity'], text: string) => {
    if (!options.color) return text
    return severity === 'error' ? pc.red(text) : pc.yellow(text)
  }
  for (const finding of findings) {
    const location = `${finding.file}:${finding.startLine}:${finding.startColumn ?? 1}`
    lines.push(
      `${location}  ${paint(finding.severity, finding.severity)}  ${finding.message}${formatDelta(finding)}  ${finding.rule}`,
    )
  }

  const errors = findings.filter((finding) => finding.severity === 'error').length
  const warnings = findings.length - errors
  const scope = summary.base
    ? `base: ${summary.base} @ ${summary.mergeBase?.slice(0, 7) ?? '-'} (${summary.commits} commit(s)), scope: ${summary.scope}`
    : `base: none, scope: ${summary.scope}`
  const label = summary.scope === 'all' ? 'the repository' : 'changed lines'

  if (findings.length === 0) {
    lines.push(`✔ no problems on ${label}`)
  } else {
    lines.push(`✖ ${findings.length} problem(s) (${errors} error, ${warnings} warning) on ${label}`)
  }
  lines.push(`  ${scope}, ${options.changedFiles} changed file(s)`)

  if (summary.warning) lines.push(`  warning: ${summary.warning}`)
  const worsenSuppressed = options.worsenOnlySuppressed ?? 0
  const outsideChangedSuppressed = Math.max(0, options.suppressed - worsenSuppressed)
  if (outsideChangedSuppressed > 0) {
    lines.push(`  ${outsideChangedSuppressed} pre-existing finding(s) not on changed lines`)
  }
  if (worsenSuppressed > 0) {
    lines.push(`  ${worsenSuppressed} pre-existing aggregate finding(s) unchanged or improved`)
  }
  return `${lines.join('\n')}\n`
}
