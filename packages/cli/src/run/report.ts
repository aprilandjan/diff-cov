import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DiffCovError } from '@diff-cov/core'
import type { ExecutionResult } from './execute.js'
import { acceptedShapesMessage, detectReportKind } from '../lint/detect.js'
import type { ReportStream } from '../lint/adapters.js'

export type ReportStreamMode = ReportStream | 'auto'

export interface SelectedReport {
  content: string
  source: string
}

function isDetectable(content: string): boolean {
  if (content.trim().length === 0) return false
  try {
    return detectReportKind(JSON.parse(content)) !== null
  } catch {
    return false
  }
}

export function selectReportStream(
  result: Pick<ExecutionResult, 'stdout' | 'stderr'>,
  mode: ReportStreamMode,
): SelectedReport {
  if (mode === 'auto') {
    if (isDetectable(result.stdout)) return { content: result.stdout, source: 'stdout' }
    if (isDetectable(result.stderr)) return { content: result.stderr, source: 'stderr' }
    throw new DiffCovError(
      acceptedShapesMessage('No supported report found on stdout or stderr.'),
      'REPORT_MISSING',
    )
  }

  const content = result[mode]
  if (content.trim().length === 0) {
    throw new DiffCovError(acceptedShapesMessage(`No report found on ${mode}.`), 'REPORT_MISSING')
  }
  return { content, source: mode }
}

export async function readCommandReportFile(
  reportFile: string,
  cwd: string,
): Promise<SelectedReport> {
  if (reportFile === '-') {
    throw new DiffCovError(
      'diff-cov run cannot read its report from stdin. Use --report-stream or a file path.',
      'REPORT_STDIN_UNSUPPORTED',
    )
  }

  const path = resolve(cwd, reportFile)
  try {
    const content = await readFile(path, 'utf8')
    if (content.trim().length === 0) {
      throw new DiffCovError(acceptedShapesMessage(`Report file is empty: ${path}`), 'REPORT_EMPTY')
    }
    return { content, source: path }
  } catch (error) {
    if (error instanceof DiffCovError) throw error
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') {
      throw new DiffCovError(`Report file was not created: ${path}`, 'REPORT_NOT_FOUND')
    }
    const message = error instanceof Error ? error.message : String(error)
    throw new DiffCovError(`Cannot read report file ${path}: ${message}`, 'REPORT_UNREADABLE')
  }
}
