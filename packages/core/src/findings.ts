import type { ChangedFile } from './types.js'

export type Severity = 'error' | 'warning'

export interface FindingDelta {
  before: number
  after: number
}

export interface Finding {
  /** Repository-relative POSIX path. */
  file: string
  /** 1-based, inclusive. */
  startLine: number
  /** 1-based, inclusive; equal to startLine for single-line findings. */
  endLine: number
  startColumn?: number
  endColumn?: number
  /** Full rule id, including the plugin prefix when the tool provides one. */
  rule: string
  severity: Severity
  message: string
  /** Metric delta when an aggregate rule worsened relative to the base. */
  delta?: FindingDelta
}

export type ChangedLineIndex = Map<string, Set<number>>

export function buildChangedLineIndex(files: ChangedFile[]): ChangedLineIndex {
  const index: ChangedLineIndex = new Map()
  for (const file of files) index.set(file.path, file.added)
  return index
}

export function intersectsChangedLines(finding: Finding, index: ChangedLineIndex): boolean {
  const lines = index.get(finding.file)
  if (!lines?.size) return false

  const start = Math.min(finding.startLine, finding.endLine)
  const end = Math.max(finding.startLine, finding.endLine)
  for (const line of lines) {
    if (line >= start && line <= end) return true
  }
  return false
}

export function severityRank(severity: Severity): 1 | 2 {
  return severity === 'error' ? 2 : 1
}

export function meetsSeverity(finding: Finding, minimum: Severity): boolean {
  return severityRank(finding.severity) >= severityRank(minimum)
}

export function hasBlockingFindings(findings: Finding[], failOn: Severity | 'none'): boolean {
  if (failOn === 'none') return false
  return findings.some((finding) => meetsSeverity(finding, failOn))
}
