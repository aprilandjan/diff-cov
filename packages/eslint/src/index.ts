import { DiffCovError, type Finding } from '@diff-cov/core'
import { parseEslintJson } from './json.js'

export const name = 'eslint'
export const format = 'eslint-json' as const
export const defaultReportStream = 'stdout' as const
export const fatalExitCodes = [2] as const

export function parse(content: string, options: { cwd: string }): Finding[] {
  try {
    return parseEslintJson(JSON.parse(content), options)
  } catch {
    throw new DiffCovError('ESLint did not return valid JSON.', 'ESLINT_BAD_OUTPUT')
  }
}

export { parseEslintJson } from './json.js'
