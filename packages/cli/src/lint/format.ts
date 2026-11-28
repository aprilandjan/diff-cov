import type { Finding } from '@diff-cov/core'

export interface LintSummary {
  base: string | null
  mergeBase: string | null
  commits: number
  scope: 'worktree' | 'committed' | 'all'
  changedFiles: number
  findings: number
  blocking: number
  warning: string | null
}

export function formatJson(findings: Finding[], summary: LintSummary): string {
  return JSON.stringify({ findings, summary }, null, 2)
}

export function formatGithub(findings: Finding[]): string {
  const output = findings
    .map((finding) => {
      const level = finding.severity === 'error' ? 'error' : 'warning'
      const endLine = finding.endLine ?? finding.startLine
      const column = finding.startColumn ?? 1
      const endColumn = finding.endColumn ?? column
      return `::${level} file=${finding.file},line=${finding.startLine},endLine=${endLine},col=${column},endColumn=${endColumn}::${finding.message} (${finding.rule})`
    })
    .join('\n')
  return output ? `${output}\n` : ''
}

export function formatText(
  findings: Finding[],
  summary: LintSummary,
  options: { color: boolean; changedFiles: number; suppressed: number },
): string {
  const lines: string[] = []
  for (const finding of findings) {
    const location = `${finding.file}:${finding.startLine}:${finding.startColumn ?? 1}`
    lines.push(`${location}  ${finding.severity}  ${finding.message}  ${finding.rule}`)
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
  if (options.suppressed > 0) {
    lines.push(`  ${options.suppressed} pre-existing finding(s) not on changed lines`)
  }
  return `${lines.join('\n')}\n`
}
