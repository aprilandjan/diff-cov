import { existsSync } from 'node:fs'
import { join } from 'node:path'
import * as eslint from '@diff-cov/eslint'
import * as oxlint from '@diff-cov/oxlint'
import * as stylelint from '@diff-cov/stylelint'
import type { ReportFormat } from '../lint/detect.js'
import type { ReportStream } from '../lint/adapters.js'

export type PresetName = 'eslint' | 'oxlint' | 'stylelint'

export const PRESET_NAMES = ['eslint', 'oxlint', 'stylelint'] as const

export function isPresetName(value: string): value is PresetName {
  return (PRESET_NAMES as readonly string[]).includes(value)
}

export interface PresetDefinition {
  tool: string
  format: ReportFormat
  stream: ReportStream
  fatalExitCodes?: readonly number[]
  buildArgs(files: string[], linterArgs: string[]): string[]
}

const STYLELINT_DEFAULT_TARGET = '**/*.{css,pcss,postcss,scss,sass,less,sss}'

export const presets: Record<PresetName, PresetDefinition> = {
  eslint: {
    tool: 'eslint',
    format: eslint.format,
    stream: eslint.defaultReportStream,
    fatalExitCodes: eslint.fatalExitCodes,
    buildArgs(files, linterArgs) {
      return [...linterArgs, ...(files.length ? files : ['.']), '--format', 'json']
    },
  },
  stylelint: {
    tool: 'stylelint',
    format: stylelint.format,
    stream: stylelint.defaultReportStream,
    fatalExitCodes: stylelint.fatalExitCodes,
    buildArgs(files, linterArgs) {
      return [
        ...linterArgs,
        ...(files.length ? files : [STYLELINT_DEFAULT_TARGET]),
        '--formatter',
        'json',
        '--allow-empty-input',
      ]
    },
  },
  oxlint: {
    tool: 'oxlint',
    format: oxlint.format,
    stream: oxlint.defaultReportStream,
    buildArgs(files, linterArgs) {
      return [...linterArgs, ...(files.length ? files : ['.']), '--format', 'sarif']
    },
  },
}

/** Resolves the local package binary first, then the repo root, then PATH. */
export function resolvePresetBinary(tool: string, cwd: string, root?: string): string {
  const bin = process.platform === 'win32' ? `${tool}.cmd` : tool
  const local = join(cwd, 'node_modules', '.bin', bin)
  if (existsSync(local)) return local
  if (root && root !== cwd) {
    const fromRoot = join(root, 'node_modules', '.bin', bin)
    if (existsSync(fromRoot)) return fromRoot
  }
  return tool
}

export interface PresetCommand {
  program: string
  args: string[]
}

export function buildPresetCommand(
  name: PresetName,
  options: { cwd: string; root?: string; files: string[]; linterArgs: string[] },
): PresetCommand {
  const preset = presets[name]
  return {
    program: resolvePresetBinary(preset.tool, options.cwd, options.root),
    args: preset.buildArgs(options.files, options.linterArgs),
  }
}
