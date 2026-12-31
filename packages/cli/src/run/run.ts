import { stat } from 'node:fs/promises'
import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  DiffCovError,
  getRepoRoot,
  loadConfig,
  type BaseSpec,
  type DiffCovConfig,
  type Severity,
} from '@diff-cov/core'
import { parseReport } from '../lint/adapters.js'
import { runLintFilter, type LintReport, type LintScope } from '../lint/filter.js'
import { scanPresetBase } from './base-scan.js'
import { buildPresetCommand, presets, type PresetName } from './presets.js'
import { commandLine, executeCommand, type ExecutionResult } from './execute.js'
import { readCommandReportFile, selectReportStream, type ReportStreamMode } from './report.js'

export interface RunInputOptions {
  cwd: string
  base?: BaseSpec | 'all'
  scope?: LintScope
  severity?: Severity
  failOn?: Severity | 'none'
  json?: boolean
  github?: boolean
  color: boolean
  verbose?: boolean
  worsenOnly?: boolean | string[]
  preset?: PresetName
  files: string[]
  linterArgs: string[]
  runCwd?: string
  reportStream?: ReportStreamMode
  reportFile?: string
  command?: string[]
}

async function resolveWorsenOnly(
  options: RunInputOptions,
  startCwd: string,
): Promise<boolean | string[]> {
  if (!options.preset) return false
  if (options.worsenOnly !== undefined) return options.worsenOnly

  const root = await getRepoRoot(startCwd).catch(() => null)
  const localConfig = await loadConfig(startCwd)
  const rootConfig: DiffCovConfig = root && root !== startCwd ? await loadConfig(root) : {}
  const merged = { ...rootConfig, ...localConfig }
  return merged.worsenOnly ?? true
}

export async function runLintRun(options: RunInputOptions): Promise<number> {
  const startCwd = resolve(options.cwd)
  validate(options)

  const runCwd = options.runCwd ? resolve(startCwd, options.runCwd) : startCwd
  const worsenOnly = await resolveWorsenOnly(options, startCwd)
  const presetName = options.preset

  return runLintFilter(
    {
      cwd: startCwd,
      base: options.base,
      scope: options.scope,
      severity: options.severity,
      failOn: options.failOn,
      json: options.json,
      github: options.github,
      color: options.color,
      verbose: options.verbose,
      worsenOnly,
      ...(presetName && worsenOnly !== false
        ? {
            loadBase: (files, baseRef, { root }) =>
              scanPresetBase(files, baseRef, {
                preset: presetName,
                root,
                runCwd,
                linterArgs: options.linterArgs,
                verbose: options.verbose,
              }),
          }
        : {}),
    },
    async ({ root }) => collectReport(options, root, startCwd),
  )
}

function validate(options: RunInputOptions): void {
  if (options.preset && options.command) {
    throw new DiffCovError('Choose a preset or a command after "--", not both.', 'BAD_USAGE')
  }
  if (!options.preset && !options.command?.length) {
    throw new DiffCovError(
      'Expected a preset (eslint, oxlint, stylelint) or a command after "--".',
      'BAD_USAGE',
    )
  }
  if (options.preset && (options.reportFile || options.reportStream)) {
    throw new DiffCovError(
      `--report-file and --report-stream are only valid with a custom command. ` +
        `${options.preset} reads its natural report stream.`,
      'BAD_USAGE',
    )
  }
  if (options.command?.length && options.linterArgs.length) {
    throw new DiffCovError('--linter-arg is only valid with a preset.', 'BAD_USAGE')
  }
}

async function collectReport(
  options: RunInputOptions,
  root: string,
  startCwd: string,
): Promise<LintReport> {
  const runCwd = options.runCwd ? resolve(startCwd, options.runCwd) : startCwd
  if (!statSync(runCwd, { throwIfNoEntry: false })?.isDirectory()) {
    throw new DiffCovError(`Working directory not found: ${runCwd}`, 'RUN_CWD_NOT_FOUND')
  }
  if (options.preset) return collectPreset(options, options.preset, runCwd, root)
  return collectCommand(options, options.command ?? [], runCwd)
}

async function collectPreset(
  options: RunInputOptions,
  name: PresetName,
  runCwd: string,
  root: string,
): Promise<LintReport> {
  const preset = presets[name]
  const { program, args } = buildPresetCommand(name, {
    cwd: runCwd,
    root,
    files: options.files,
    linterArgs: options.linterArgs,
  })
  const execution = { program, args, cwd: runCwd }
  if (options.verbose) {
    process.stderr.write(`diff-cov: command=${commandLine(execution)} cwd=${execution.cwd}\n`)
  }

  const result = await executeCommand(execution)
  assertSpawned(preset.tool, result)

  if (result.exitCode !== null && preset.fatalExitCodes?.includes(result.exitCode)) {
    throw new DiffCovError(
      `${preset.tool} failed with exit ${result.exitCode}.\n${excerpt(result)}`,
      'COMMAND_FAILED',
    )
  }

  const content = preset.stream === 'stdout' ? result.stdout : result.stderr
  if (content.trim().length === 0) {
    throw new DiffCovError(
      `${preset.tool} produced no report on ${preset.stream} ` +
        `(exit ${result.exitCode ?? result.signal ?? 'unknown'}).\n${excerpt(result)}`,
      'REPORT_MISSING',
    )
  }

  let parsed
  try {
    parsed = parseReport(content, { cwd: runCwd, format: preset.format })
  } catch (error) {
    throw withCommandContext(error, result, preset.stream)
  }
  return {
    findings: parsed.findings,
    source: preset.stream,
    format: parsed.format,
    commandExitCode: result.exitCode,
    reportCwd: runCwd,
  }
}

async function collectCommand(
  options: RunInputOptions,
  command: string[],
  runCwd: string,
): Promise<LintReport> {
  const [program, ...args] = command
  if (!program) {
    throw new DiffCovError('Expected a command after "--".', 'BAD_USAGE')
  }

  const reportPath =
    options.reportFile && options.reportFile !== '-' ? resolve(runCwd, options.reportFile) : null
  const reportBefore = reportPath ? await stat(reportPath).catch(() => null) : null

  const execution = { program, args, cwd: runCwd }
  if (options.verbose) {
    process.stderr.write(`diff-cov: command=${commandLine(execution)} cwd=${execution.cwd}\n`)
  }

  const result = await executeCommand(execution)
  assertSpawned(program, result)

  if (reportPath && reportBefore) {
    const reportAfter = await stat(reportPath).catch(() => null)
    if (
      reportAfter &&
      reportAfter.mtimeMs === reportBefore.mtimeMs &&
      reportAfter.size === reportBefore.size
    ) {
      throw new DiffCovError(
        `The command finished with exit ${result.exitCode ?? result.signal ?? 'unknown'} ` +
          `but the report file was not updated: ${reportPath}.\n${excerpt(result)}`,
        'REPORT_STALE',
      )
    }
  }

  let selected
  try {
    selected = options.reportFile
      ? await readCommandReportFile(options.reportFile, runCwd)
      : selectReportStream(result, options.reportStream ?? 'auto')
  } catch (error) {
    throw withCommandContext(error, result)
  }

  let parsed
  try {
    parsed = parseReport(selected.content, { cwd: runCwd })
  } catch (error) {
    throw withCommandContext(error, result, selected.source)
  }

  return {
    findings: parsed.findings,
    source: selected.source,
    format: parsed.format,
    commandExitCode: result.exitCode,
    reportCwd: runCwd,
  }
}

function assertSpawned(tool: string, result: ExecutionResult): void {
  if (!result.error) return
  if (result.error.code === 'EACCES') {
    throw new DiffCovError(`Cannot execute ${tool}: permission denied.`, 'COMMAND_NOT_EXECUTABLE')
  }
  throw new DiffCovError(
    `Cannot run ${tool}: ${result.error.message}. ` +
      `Install ${tool} in the project or add it to PATH.`,
    'COMMAND_NOT_FOUND',
  )
}

function withCommandContext(
  error: unknown,
  result: ExecutionResult,
  source?: string,
): DiffCovError {
  const message = error instanceof Error ? error.message : String(error)
  const code = error instanceof DiffCovError ? error.code : 'REPORT_INVALID'
  const status =
    result.exitCode !== null
      ? `exit ${result.exitCode}`
      : result.signal
        ? `signal ${result.signal}`
        : 'no exit code'
  const origin = source ? `\nReport source: ${source}` : ''
  return new DiffCovError(`${message}${origin}\nCommand ${status}.\n${excerpt(result)}`, code)
}

function excerpt(result: ExecutionResult): string {
  const parts: string[] = []
  const stderr = result.stderr.trim()
  const stdout = result.stdout.trim()
  if (stderr) parts.push(`stderr:\n${truncate(stderr)}`)
  if (stdout) parts.push(`stdout:\n${truncate(stdout)}`)
  return parts.length ? parts.join('\n') : '(no output)'
}

function truncate(text: string): string {
  return text.length > 2000 ? `${text.slice(0, 2000)}…` : text
}
