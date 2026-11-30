import { DiffCovError, type Finding } from '@diff-cov/core'
import { parseOxlintSarif } from './sarif.js'

export const name = 'oxlint'
export const format = 'sarif' as const
export const defaultReportStream = 'stdout' as const

export function parse(content: string, _options?: { cwd: string }): Finding[] {
  try {
    return parseOxlintSarif(JSON.parse(content))
  } catch {
    throw new DiffCovError('oxlint did not return valid SARIF JSON.', 'OXLINT_BAD_OUTPUT')
  }
}

export { normalizeSarifUri, parseOxlintSarif } from './sarif.js'
