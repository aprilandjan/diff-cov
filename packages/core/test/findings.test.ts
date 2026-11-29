import { describe, expect, it } from 'vitest'
import {
  buildChangedLineIndex,
  hasBlockingFindings,
  intersectsChangedLines,
  meetsSeverity,
  severityRank,
  type Finding,
} from '../src/findings.js'
import type { ChangedFile } from '../src/types.js'

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    file: 'src/a.ts',
    startLine: 10,
    endLine: 10,
    rule: 'no-console',
    severity: 'error',
    message: 'Unexpected console statement.',
    ...overrides,
  }
}

const changed: ChangedFile[] = [{ path: 'src/a.ts', status: 'modified', added: new Set([10, 11]) }]

describe('findings', () => {
  it('matches a finding whose start line changed', () => {
    expect(intersectsChangedLines(finding(), buildChangedLineIndex(changed))).toBe(true)
  })

  it('matches a multi-line finding when any line in the range changed', () => {
    const index = buildChangedLineIndex([
      { path: 'src/a.ts', status: 'modified', added: new Set([11]) },
    ])
    expect(intersectsChangedLines(finding({ startLine: 8, endLine: 12 }), index)).toBe(true)
  })

  it('does not match a finding on an unchanged line', () => {
    expect(
      intersectsChangedLines(
        finding({ startLine: 20, endLine: 20 }),
        buildChangedLineIndex(changed),
      ),
    ).toBe(false)
  })

  it('does not match a finding in another file', () => {
    expect(
      intersectsChangedLines(finding({ file: 'src/b.ts' }), buildChangedLineIndex(changed)),
    ).toBe(false)
  })

  it('ranks severities and applies thresholds', () => {
    expect(severityRank('error')).toBe(2)
    expect(severityRank('warning')).toBe(1)
    expect(meetsSeverity(finding({ severity: 'warning' }), 'warning')).toBe(true)
    expect(meetsSeverity(finding({ severity: 'warning' }), 'error')).toBe(false)
  })

  it('finds blocking findings according to fail-on', () => {
    const findings = [finding({ severity: 'warning', startLine: 11 })]
    expect(hasBlockingFindings(findings, 'error')).toBe(false)
    expect(hasBlockingFindings(findings, 'warning')).toBe(true)
    expect(hasBlockingFindings(findings, 'none')).toBe(false)
  })
})
