import type { Finding } from '@diff-cov/core'
import { parseOxlintSarif } from './sarif.js'

export const name = 'oxlint'

export function parse(content: string): Finding[] {
  return parseOxlintSarif(JSON.parse(content))
}

export { normalizeSarifUri, parseOxlintSarif } from './sarif.js'
