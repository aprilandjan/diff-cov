import { fileURLToPath } from 'node:url'
import type { Finding, Severity } from '@diff-cov/core'

interface SarifRegion {
  startLine?: number
  endLine?: number
  startColumn?: number
  endColumn?: number
}

interface SarifLocation {
  physicalLocation?: {
    artifactLocation?: { uri?: string }
    region?: SarifRegion
  }
}

interface SarifResult {
  ruleId?: string
  level?: string
  message?: { text?: string }
  locations?: SarifLocation[]
}

interface SarifLog {
  runs?: Array<{ results?: SarifResult[] }>
}

export function normalizeSarifUri(uri: string): string {
  if (uri.startsWith('file://')) {
    try {
      return fileURLToPath(uri)
    } catch {
      // Fall through to the string form when the URI cannot be parsed.
    }
  }
  return decodeURIComponent(uri).replace(/\\/g, '/')
}

export function parseOxlintSarif(input: unknown): Finding[] {
  const runs = (input as SarifLog | null)?.runs
  if (!Array.isArray(runs)) return []

  const findings: Finding[] = []
  for (const run of runs) {
    for (const result of run.results ?? []) {
      const rule = result.ruleId
      if (!rule) continue

      const severity: Severity = result.level === 'error' ? 'error' : 'warning'
      const message = result.message?.text ?? ''

      for (const location of result.locations ?? []) {
        const uri = location.physicalLocation?.artifactLocation?.uri
        const region = location.physicalLocation?.region
        if (!uri || typeof region?.startLine !== 'number') continue

        const finding: Finding = {
          file: normalizeSarifUri(uri),
          startLine: region.startLine,
          endLine:
            typeof region.endLine === 'number' && region.endLine >= region.startLine
              ? region.endLine
              : region.startLine,
          rule,
          severity,
          message,
        }
        if (typeof region.startColumn === 'number') finding.startColumn = region.startColumn
        if (typeof region.endColumn === 'number') finding.endColumn = region.endColumn
        findings.push(finding)
      }
    }
  }
  return findings
}
