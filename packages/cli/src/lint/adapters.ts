import * as eslint from '@diff-cov/eslint'
import * as oxlint from '@diff-cov/oxlint'
import type { LintAdapter } from './run.js'

export const lintAdapters = {
  oxlint: oxlint as LintAdapter,
  eslint: eslint as LintAdapter,
} satisfies Record<'oxlint' | 'eslint', LintAdapter>
