import { DiffCovError, type Finding } from '@diff-cov/core'
import { parseStylelintJson } from './json.js'

export const name = 'stylelint'
export const format = 'stylelint-json' as const
export const defaultReportStream = 'stderr' as const
export const fatalExitCodes = [1, 64, 78] as const

export function parse(content: string, options: { cwd: string }): Finding[] {
  try {
    return parseStylelintJson(JSON.parse(content), options)
  } catch {
    throw new DiffCovError('Stylelint did not return valid JSON.', 'STYLELINT_BAD_OUTPUT')
  }
}

export { parseStylelintJson } from './json.js'
