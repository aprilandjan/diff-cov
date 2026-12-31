import { Command, CommanderError, Option } from 'commander'
import { DiffCovError, type BaseSpec, type Scope, type Severity } from '@diff-cov/core'
import type { LintScope } from './lint/filter.js'
import { runLintInput } from './lint/lint.js'
import { isPresetName, PRESET_NAMES, type PresetName } from './run/presets.js'
import { runLintRun } from './run/run.js'
import { exitCodeFor, run, type CliOptions } from './run.js'

declare const __DIFF_COV_VERSION__: string

const LINT_SCOPES = ['committed', 'worktree', 'staged'] as const
const SEVERITIES = ['error', 'warning'] as const
const FAIL_ON = ['error', 'warning', 'none'] as const
const REPORT_STREAMS = ['stdout', 'stderr', 'auto'] as const

interface GlobalCliOptions {
  cwd?: string
  base?: string
  scope?: string
  json?: boolean
  color?: boolean
  verbose?: boolean
}

interface SharedLintCliOptions {
  base?: string
  scope?: string
  severity?: string
  failOn?: string
  cwd?: string
  json?: boolean
  github?: boolean
  color: boolean
  verbose?: boolean
}

interface LintCliOptions extends SharedLintCliOptions {
  reportFile: string
}

interface RunCliOptions extends SharedLintCliOptions {
  linterArg: string[]
  runCwd?: string
  reportStream?: string
  reportFile?: string
  worsenOnly?: boolean
}

interface SharedResolved {
  cwd: string
  base?: string
  scope?: string
  json?: boolean
  color: boolean
  verbose?: boolean
}

function collect(value: string, previous: string[]): string[] {
  return [...previous, value]
}

function parseNumber(value: string): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) throw new Error(`Expected a number, got ${value}`)
  return parsed
}

function handleError(error: unknown, verbose: boolean | undefined): void {
  const code = exitCodeFor(error)
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(`diff-cov: ${message}\n`)
  if (verbose && error instanceof Error && error.stack) {
    process.stderr.write(`${error.stack}\n`)
  }
  process.exitCode = code
}

function resolveShared(
  program: Command,
  command: Command,
  options: SharedLintCliOptions,
): SharedResolved {
  const global = program.opts<GlobalCliOptions>()
  const fromCli = (key: string) => command.getOptionValueSource(key) === 'cli'
  return {
    cwd: fromCli('cwd')
      ? (options.cwd ?? process.cwd())
      : (global.cwd ?? options.cwd ?? process.cwd()),
    base: fromCli('base') ? options.base : (global.base ?? options.base),
    scope: fromCli('scope') ? options.scope : (global.scope ?? options.scope),
    json: fromCli('json') ? options.json : (global.json ?? options.json),
    color: fromCli('color') ? options.color : (global.color ?? options.color),
    verbose: fromCli('verbose') ? options.verbose : (global.verbose ?? options.verbose),
  }
}

interface RunArguments {
  preset?: PresetName
  files: string[]
  command?: string[]
}

function resolveRunArguments(targets: string[], rawCommand?: string[]): RunArguments {
  if (rawCommand) {
    if (rawCommand.length === 0) {
      throw new DiffCovError('Expected a command after "--".', 'BAD_USAGE')
    }
    // Commander puts everything after "--" into targets as well. Remove that
    // suffix: anything left was written before the separator and would mix a
    // preset/target with a custom command.
    const commandStart = targets.length - rawCommand.length
    const suffixMatches =
      commandStart >= 0 &&
      rawCommand.every((value, index) => targets[commandStart + index] === value)
    if (suffixMatches && commandStart > 0) {
      throw new DiffCovError('Choose a preset or a command after "--", not both.', 'BAD_USAGE')
    }
    return { files: [], command: rawCommand }
  }

  const [first, ...rest] = targets
  if (first && isPresetName(first)) return { preset: first, files: rest }
  throw new DiffCovError(
    `Expected a preset (${PRESET_NAMES.join(', ')}) or a command after "--".`,
    'BAD_USAGE',
  )
}

function commandAfterRun(argv: string[]): string[] | undefined {
  const runIndex = argv.indexOf('run')
  const separatorIndex = argv.indexOf('--')
  if (runIndex < 0 || separatorIndex < 0 || separatorIndex < runIndex) return undefined
  return argv.slice(separatorIndex + 1)
}

function addLintCommand(program: Command, stdin?: () => Promise<string>): void {
  program
    .command('lint')
    .description('Filter an existing lint report to the changed lines.')
    .requiredOption('--report-file <path>', 'report file, or "-" for stdin')
    .addOption(
      new Option('--severity <level>', 'minimum reported severity').choices([...SEVERITIES]),
    )
    .addOption(new Option('--fail-on <level>', 'minimum blocking severity').choices([...FAIL_ON]))
    .option('--github', 'emit GitHub Actions annotations')
    .option('--base <ref>', 'base ref, "stable" (default), "target", "auto", a ref, or "all"')
    .addOption(new Option('--scope <scope>', 'diff scope').choices([...LINT_SCOPES]))
    .option('--cwd <dir>', 'working directory')
    .option('--json', 'print filtered findings as JSON')
    .option('--no-color', 'disable color')
    .option('--verbose', 'print extra diagnostics')
    .exitOverride()
    .addHelpText(
      'after',
      '\nExamples:\n' +
        '  diff-cov lint --report-file eslint.json\n' +
        '  diff-cov lint --report-file report.sarif --base stable\n' +
        '  eslint . --format json | diff-cov lint --report-file -\n',
    )
    .action(async (options: LintCliOptions, command: Command) => {
      const shared = resolveShared(program, command, options)
      try {
        process.exitCode = await runLintInput({
          cwd: shared.cwd,
          reportFile: options.reportFile,
          ...toLintOptions(options, shared),
          ...(stdin ? { stdin } : {}),
        })
      } catch (error) {
        handleError(error, shared.verbose)
      }
    })
}

function addRunCommand(program: Command, rawCommand?: string[]): void {
  program
    .command('run')
    .description('Run a linter preset or a command, then filter its report.')
    .argument('[targets...]', 'preset name and files, or a command after "--"')
    .option('--linter-arg <arg>', 'extra linter argument (repeatable)', collect, [])
    .option('--run-cwd <dir>', 'child process working directory')
    .addOption(
      new Option('--report-stream <stream>', 'stream that carries the report').choices([
        ...REPORT_STREAMS,
      ]),
    )
    .option('--report-file <path>', 'read this report file after the command')
    .addOption(
      new Option('--severity <level>', 'minimum reported severity').choices([...SEVERITIES]),
    )
    .addOption(new Option('--fail-on <level>', 'minimum blocking severity').choices([...FAIL_ON]))
    .option('--github', 'emit GitHub Actions annotations')
    .option('--base <ref>', 'base ref, "stable" (default), "target", "auto", a ref, or "all"')
    .addOption(new Option('--scope <scope>', 'diff scope').choices([...LINT_SCOPES]))
    .option('--cwd <dir>', 'working directory')
    .option('--json', 'print filtered findings as JSON')
    .option('--no-color', 'disable color')
    .option(
      '--worsen-only',
      'only report aggregate rules when metrics worsen vs base (default for presets)',
    )
    .option('--no-worsen-only', 'disable worsen-only filtering for aggregate rules')
    .option('--verbose', 'print extra diagnostics')
    .exitOverride()
    .addHelpText(
      'after',
      '\nExamples:\n' +
        '  diff-cov run eslint --base stable\n' +
        '  diff-cov run oxlint --no-worsen-only\n' +
        '  diff-cov run stylelint --scope staged --fail-on error\n' +
        '  diff-cov run --scope staged -- pnpm --silent run lint:report\n',
    )
    .action(async (targets: string[], options: RunCliOptions, command: Command) => {
      const shared = resolveShared(program, command, options)
      try {
        const args = resolveRunArguments(targets, rawCommand)
        const worsenOnlyExplicit = command.getOptionValueSource('worsenOnly') === 'cli'
        process.exitCode = await runLintRun({
          cwd: shared.cwd,
          ...toLintOptions(options, shared),
          ...args,
          linterArgs: options.linterArg,
          ...(options.runCwd !== undefined ? { runCwd: options.runCwd } : {}),
          ...(options.reportStream !== undefined
            ? { reportStream: options.reportStream as 'stdout' | 'stderr' | 'auto' }
            : {}),
          ...(options.reportFile !== undefined ? { reportFile: options.reportFile } : {}),
          ...(worsenOnlyExplicit && options.worsenOnly !== undefined
            ? { worsenOnly: options.worsenOnly }
            : {}),
        })
      } catch (error) {
        handleError(error, shared.verbose)
      }
    })
}

function toLintOptions(
  options: SharedLintCliOptions,
  shared: SharedResolved,
): {
  base?: BaseSpec | 'all'
  scope?: LintScope
  severity?: Severity
  failOn?: Severity | 'none'
  json?: boolean
  github?: boolean
  color: boolean
  verbose?: boolean
} {
  return {
    ...(shared.base !== undefined ? { base: shared.base as BaseSpec | 'all' } : {}),
    ...(shared.scope !== undefined ? { scope: shared.scope as Scope | 'staged' } : {}),
    ...(options.severity !== undefined ? { severity: options.severity as Severity } : {}),
    ...(options.failOn !== undefined ? { failOn: options.failOn as Severity | 'none' } : {}),
    ...(shared.json !== undefined ? { json: shared.json } : {}),
    ...(options.github !== undefined ? { github: options.github } : {}),
    color: shared.color,
    ...(shared.verbose !== undefined ? { verbose: shared.verbose } : {}),
  }
}

export interface ProgramContext {
  /** The raw argv after `--` for `diff-cov run`. */
  commandAfterRun?: string[]
  /** Stdin reader used by `lint --report-file -`. */
  stdin?: () => Promise<string>
}

export interface CliContext {
  stdin?: () => Promise<string>
}

export function createProgram(context: ProgramContext = {}): Command {
  const program = new Command()
  program
    .name('diff-cov')
    .description('Diff-scoped quality checks.')
    .version(__DIFF_COV_VERSION__)
    .option('--cwd <dir>', 'working directory', process.cwd())
    .option('--config <path>', 'config file')
    .option('--base <ref>', 'base ref, "auto" (default), "stable", or "target"')
    .addOption(new Option('--scope <scope>', 'diff scope').choices([...LINT_SCOPES]))
    .option('--coverage <path>', 'coverage report path or glob (repeatable)', collect, [])
    .option('--threshold <percent>', 'total diff coverage threshold', parseNumber)
    .option('--per-file-threshold <percent>', 'per-file diff coverage threshold', parseNumber)
    .addOption(
      new Option('--per-file <percent>', 'deprecated alias for --per-file-threshold')
        .argParser(parseNumber)
        .hideHelp(),
    )
    .option('--allow-stale', 'accept a coverage report older than the changed files')
    .option('--advisory', 'report threshold failures without failing the process')
    .option('--json', 'print JSON instead of text')
    .option('--report <path>', 'write a JSON report')
    .option('--no-color', 'disable color')
    .option('--verbose', 'print extra diagnostics')
    .action(async () => {
      const options = program.opts<CliOptions>()
      try {
        process.exitCode = await run(options)
      } catch (error) {
        handleError(error, options.verbose)
      }
    })

  // The lint subcommands reuse flag names from the coverage command. Without this,
  // commander parses those flags on the parent and the subcommand never sees them.
  program.enablePositionalOptions()
  program.exitOverride()
  addLintCommand(program, context.stdin)
  addRunCommand(program, context.commandAfterRun)
  return program
}

export async function main(argv: string[] = process.argv, context: CliContext = {}): Promise<void> {
  process.exitCode = undefined
  const program = createProgram({
    commandAfterRun: commandAfterRun(argv),
    ...(context.stdin ? { stdin: context.stdin } : {}),
  })
  try {
    await program.parseAsync(argv)
  } catch (error) {
    if (error instanceof CommanderError) {
      if (error.exitCode !== 0) process.exitCode = 2
      return
    }
    throw error
  }
}
