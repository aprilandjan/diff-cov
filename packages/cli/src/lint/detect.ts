export type ReportFormat = 'eslint-json' | 'stylelint-json' | 'sarif'

export type ReportKind = ReportFormat | 'empty'

export const ACCEPTED_REPORT_SHAPES = [
  'ESLint JSON: an array of results with "filePath" and "messages" (eslint --format json)',
  'Stylelint JSON: an array of results with "source" and "warnings" or "parseErrors" (stylelint --formatter json)',
  'SARIF: an object with "version" and "runs" (oxlint --format sarif, other SARIF producers)',
  'An empty array: valid, no findings',
].join('\n  - ')

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isEslintResult(value: unknown): boolean {
  return isRecord(value) && typeof value.filePath === 'string' && Array.isArray(value.messages)
}

function isStylelintResult(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.source === 'string' &&
    (Array.isArray(value.warnings) || Array.isArray(value.parseErrors))
  )
}

function isSarifLog(value: unknown): boolean {
  return isRecord(value) && typeof value.version === 'string' && Array.isArray(value.runs)
}

export function detectReportKind(input: unknown): ReportKind | null {
  if (Array.isArray(input)) {
    if (input.length === 0) return 'empty'
    if (input.every(isEslintResult)) return 'eslint-json'
    if (input.every(isStylelintResult)) return 'stylelint-json'
    return null
  }
  if (isSarifLog(input)) return 'sarif'
  return null
}

export function acceptedShapesMessage(prefix: string): string {
  return `${prefix}\n  - ${ACCEPTED_REPORT_SHAPES}`
}
