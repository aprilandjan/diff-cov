import { readFile } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  DiffCovError,
  buildChangedLineIndex,
  collectChanges,
  getRepoRoot,
  hasBlockingFindings,
  intersectsChangedLines,
  meetsSeverity,
  resolveBase,
  type BaseSpec,
  type ChangedFile,
  type Finding,
  type ResolvedBase,
  type Scope,
  type Severity,
} from '@diff-cov/core'
import { formatGithub, formatJson, formatText, type LintSummary } from './format.js'

export interface LintAdapter {
  name: string
  collect(options: { cwd: string; args?: string[] }): Promise<Finding[]>
  parse(content: string, options: { cwd: string }): Finding[]
}

export interface LintRunOptions {
  cwd: string
  adapter: LintAdapter
  base?: BaseSpec | 'all'
  scope?: Scope
  severity?: Severity
  failOn?: Severity | 'none'
  input?: string
  args?: string[]
  json?: boolean
  github?: boolean
  color: boolean
  verbose?: boolean
}

export async function runLint(options: LintRunOptions): Promise<number> {
  const startCwd = resolve(options.cwd)
  const root = await getRepoRoot(startCwd)
  const scope = options.scope ?? 'worktree'
  const severity = options.severity ?? 'warning'
  const failOn = options.failOn ?? 'error'

  let effectiveBase: BaseSpec | 'all' = options.base ?? 'stable'
  let changedFiles: ChangedFile[] = []
  let resolvedBase: ResolvedBase | null = null
  let fallbackWarning: string | null = null

  if (effectiveBase !== 'all') {
    try {
      resolvedBase = await resolveBase(root, effectiveBase)
      changedFiles = await collectChanges(root, resolvedBase, { scope })
    } catch (error) {
      const canFallback =
        error instanceof DiffCovError &&
        error.code === 'NO_REMOTE_REFS' &&
        (effectiveBase === 'stable' || effectiveBase === 'auto')
      if (!canFallback) throw error
      effectiveBase = 'all'
      fallbackWarning = 'No remote-tracking refs found; falling back to all findings.'
    }
  }

  if (options.verbose) {
    process.stderr.write(
      `diff-cov lint: base=${effectiveBase} scope=${scope} severity=${severity} failOn=${failOn}\n`,
    )
    for (const warning of resolvedBase?.warnings ?? []) {
      process.stderr.write(`diff-cov lint: warning: ${warning}\n`)
    }
  }

  if (options.github && fallbackWarning) {
    process.stderr.write(`diff-cov lint: warning: ${fallbackWarning}\n`)
  }

  let inputContent: string | null = null
  if (options.input) {
    const inputPath = isAbsolute(options.input) ? options.input : resolve(startCwd, options.input)
    inputContent = await readFile(inputPath, 'utf8')
  }
  const inputFindings =
    inputContent === null ? null : options.adapter.parse(inputContent, { cwd: root })

  if (effectiveBase !== 'all' && changedFiles.length === 0) {
    if (options.json) {
      const summary = emptySummary(scope, resolvedBase)
      process.stdout.write(`${formatJson([], summary)}\n`)
    } else if (!options.github) {
      process.stdout.write('\n✔ no changed lines; nothing to check.\n')
    }
    return 0
  }

  let findings: Finding[]
  if (inputFindings !== null) {
    findings = inputFindings
  } else {
    findings = await options.adapter.collect({ cwd: root, args: options.args })
  }

  findings = findings.map((finding) => ({
    ...finding,
    file: toRepoPath(root, finding.file),
  }))

  const index = buildChangedLineIndex(changedFiles)
  const scoped =
    effectiveBase === 'all'
      ? findings
      : findings.filter((finding) => intersectsChangedLines(finding, index))
  const reported = scoped.filter((finding) => meetsSeverity(finding, severity))
  const blocking =
    failOn === 'none' ? [] : reported.filter((finding) => meetsSeverity(finding, failOn))

  reported.sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.startLine - b.startLine ||
      (a.startColumn ?? 0) - (b.startColumn ?? 0),
  )

  const summary = {
    base: resolvedBase?.ref ?? null,
    mergeBase: resolvedBase?.mergeBase ?? null,
    commits: resolvedBase?.distance ?? 0,
    scope: effectiveBase === 'all' ? ('all' as const) : scope,
    changedFiles: changedFiles.length,
    findings: reported.length,
    blocking: blocking.length,
    warning: fallbackWarning,
  }

  if (options.json) {
    process.stdout.write(`${formatJson(reported, summary)}\n`)
  } else if (options.github) {
    process.stdout.write(formatGithub(reported))
  } else {
    process.stdout.write(
      formatText(reported, summary, {
        color: options.color,
        changedFiles: changedFiles.length,
        suppressed: findings.length - scoped.length,
      }),
    )
  }

  return hasBlockingFindings(reported, failOn) ? 1 : 0
}

function emptySummary(scope: Scope, resolvedBase: ResolvedBase | null): LintSummary {
  return {
    base: resolvedBase?.ref ?? null,
    mergeBase: resolvedBase?.mergeBase ?? null,
    commits: resolvedBase?.distance ?? 0,
    scope,
    changedFiles: 0,
    findings: 0,
    blocking: 0,
    warning: null,
  }
}

function toRepoPath(root: string, file: string): string {
  const absolute = isAbsolute(file) ? file : resolve(root, file)
  return relative(normalizePath(root), normalizePath(absolute)).split(sep).join('/')
}

function normalizePath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    // Resolve the deepest existing ancestor so a missing file still yields a
    // canonical path (macOS exposes /var as a symlink to /private/var).
    let current = path
    const suffix: string[] = []
    while (true) {
      const parent = dirname(current)
      if (parent === current) return path
      suffix.unshift(basename(current))
      current = parent
      try {
        return join(realpathSync(current), ...suffix)
      } catch {
        // keep walking up
      }
    }
  }
}
