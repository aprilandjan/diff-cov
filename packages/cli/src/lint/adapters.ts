import type { Finding } from '@diff-cov/core'
import { DiffCovError } from '@diff-cov/core'
import * as eslint from '@diff-cov/eslint'
import * as oxlint from '@diff-cov/oxlint'
import * as stylelint from '@diff-cov/stylelint'
import {
  acceptedShapesMessage,
  detectReportKind,
  type ReportFormat,
  type ReportKind,
} from './detect.js'

export type ReportStream = 'stdout' | 'stderr'

export interface ReportAdapter {
  format: ReportFormat
  defaultReportStream: ReportStream
  fatalExitCodes?: readonly number[]
  parse(content: string, options: { cwd: string }): Finding[]
}

export const adapters: Record<ReportFormat, ReportAdapter> = {
  'eslint-json': eslint,
  'stylelint-json': stylelint,
  sarif: oxlint,
}

export interface ParsedReport {
  findings: Finding[]
  format: ReportKind
}

export interface ParseReportOptions {
  cwd: string
  /** When set, the payload must match this format. Presets use it to skip detection. */
  format?: ReportFormat
}

function badJson(): DiffCovError {
  return new DiffCovError(acceptedShapesMessage('The report is not valid JSON.'), 'REPORT_BAD_JSON')
}

function wrongFormat(expected: ReportFormat, actual: ReportKind): DiffCovError {
  return new DiffCovError(
    `Expected a ${expected} report but the payload looks like ${actual}.`,
    'REPORT_WRONG_FORMAT',
  )
}

export function parseReport(content: string, options: ParseReportOptions): ParsedReport {
  if (content.trim().length === 0) {
    throw new DiffCovError(acceptedShapesMessage('The report is empty.'), 'REPORT_EMPTY')
  }

  let payload: unknown
  try {
    payload = JSON.parse(content)
  } catch {
    throw badJson()
  }

  const kind = detectReportKind(payload)
  if (kind === null) {
    throw new DiffCovError(
      acceptedShapesMessage('Unrecognized report format.'),
      'REPORT_UNRECOGNIZED',
    )
  }

  if (kind === 'empty') {
    if (options.format === 'sarif') throw wrongFormat('sarif', kind)
    return { findings: [], format: 'empty' }
  }

  if (options.format && options.format !== kind) throw wrongFormat(options.format, kind)

  return { findings: adapters[kind].parse(content, { cwd: options.cwd }), format: kind }
}
