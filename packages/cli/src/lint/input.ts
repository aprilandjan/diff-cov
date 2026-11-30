import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DiffCovError } from '@diff-cov/core'
import { acceptedShapesMessage } from './detect.js'

export interface ReportInput {
  content: string
  source: string
}

export interface ReadReportOptions {
  cwd: string
  stdin?: () => Promise<string>
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

export async function readReportInput(
  reportFile: string,
  options: ReadReportOptions,
): Promise<ReportInput> {
  if (reportFile === '-') {
    return { content: await (options.stdin ?? readStdin)(), source: 'stdin' }
  }

  const path = resolve(options.cwd, reportFile)
  try {
    return { content: await readFile(path, 'utf8'), source: path }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') {
      throw new DiffCovError(
        acceptedShapesMessage(`Report file not found: ${path}`),
        'REPORT_NOT_FOUND',
      )
    }
    const message = error instanceof Error ? error.message : String(error)
    throw new DiffCovError(`Cannot read report file ${path}: ${message}`, 'REPORT_UNREADABLE')
  }
}
