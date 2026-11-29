import { Command, CommanderError, Option } from 'commander'
import type { BaseSpec, Scope, Severity } from '@diff-cov/core'
import { lintAdapters } from './lint/adapters.js'
import { runLint } from './lint/run.js'
import { exitCodeFor, run, type CliOptions } from './run.js'

declare const __DIFF_COV_VERSION__: string

interface LintCliOptions {
  base?: string
  scope?: string
  severity?: string
  failOn?: string
  input?: string
  linterArg: string[]
  cwd?: string
  json?: boolean
  github?: boolean
  color: boolean
  verbose?: boolean
}

interface GlobalCliOptions {
  cwd?: string
  base?: string
  scope?: string
  json?: boolean
  color?: boolean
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

function addLintCommand(program: Command, name: 'oxlint' | 'eslint'): void {
  program
    .command(name)
    .description(`Report ${name} findings on changed lines.`)
    .option('--base <ref>', 'base ref, "stable" (default), "auto", a ref, or "all"')
    .addOption(new Option('--scope <scope>', 'diff scope').choices(['committed', 'worktree']))
    .addOption(
      new Option('--severity <level>', 'minimum reported severity').choices(['error', 'warning']),
    )
    .addOption(
      new Option('--fail-on <level>', 'minimum blocking severity').choices([
        'error',
        'warning',
        'none',
      ]),
    )
    .option('--input <path>', 'read an existing report instead of running the linter')
    .option('--linter-arg <arg>', 'extra linter argument (repeatable)', collect, [])
    .option('--cwd <dir>', 'working directory')
    .option('--json', 'print JSON instead of text')
    .option('--github', 'emit GitHub Actions annotations')
    .option('--no-color', 'disable color')
    .option('--verbose', 'print extra diagnostics')
    .exitOverride()
    .action(async (options: LintCliOptions, command: Command) => {
      const global = program.opts<GlobalCliOptions>()
      const source = (key: string) => command.getOptionValueSource(key)
      const fromCli = (key: string) => source(key) === 'cli'

      const cwd = fromCli('cwd')
        ? (options.cwd ?? process.cwd())
        : (global.cwd ?? options.cwd ?? process.cwd())
      const base = fromCli('base') ? options.base : (global.base ?? options.base)
      const scope = fromCli('scope') ? options.scope : (global.scope ?? options.scope)
      const json = fromCli('json') ? options.json : (global.json ?? options.json)
      const color = fromCli('color') ? options.color : (global.color ?? options.color)
      const verbose = fromCli('verbose') ? options.verbose : (global.verbose ?? options.verbose)

      try {
        process.exitCode = await runLint({
          cwd,
          adapter: lintAdapters[name],
          base: base as BaseSpec | 'all' | undefined,
          scope: scope as Scope | undefined,
          severity: options.severity as Severity | undefined,
          failOn: options.failOn as Severity | 'none' | undefined,
          input: options.input,
          args: options.linterArg,
          json,
          github: options.github,
          color,
          verbose,
        })
      } catch (error) {
        handleError(error, verbose)
      }
    })
}

export function createProgram(): Command {
  const program = new Command()
  program
    .name('diff-cov')
    .description('Diff-scoped quality checks.')
    .version(__DIFF_COV_VERSION__)
    .option('--cwd <dir>', 'working directory', process.cwd())
    .option('--config <path>', 'config file')
    .option('--base <ref>', 'base ref, "auto" (default) or "stable"')
    .addOption(new Option('--scope <scope>', 'diff scope').choices(['committed', 'worktree']))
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
  addLintCommand(program, 'oxlint')
  addLintCommand(program, 'eslint')
  return program
}

export async function main(argv: string[] = process.argv): Promise<void> {
  process.exitCode = undefined
  const program = createProgram()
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
