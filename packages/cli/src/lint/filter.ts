import { existsSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  DiffCovError,
  buildChangedLineIndex,
  collectChanges,
  collectStagedChanges,
  filterAggregateFindings,
  getRepoRoot,
  hasBlockingFindings,
  intersectsChangedLines,
  loadConfig,
  meetsSeverity,
  normalizeRuleId,
  resolveAggregateRules,
  resolveBase,
  type BaseSpec,
  type ChangedFile,
  type DiffCovConfig,
  type Finding,
  type ResolvedBase,
  type Scope,
  type Severity,
} from '@diff-cov/core'
import { formatGithub, formatJson, formatText, type LintSummary } from './format.js'
import type { ReportKind } from './detect.js'

export type LintScope = Scope | 'staged'

export type LintBaseLoader = (
  files: ChangedFile[],
  baseRef: string,
  context: LintFilterContext,
) => Promise<Finding[]>

export interface LintFilterOptions {
  cwd: string
  base?: BaseSpec | 'all'
  scope?: LintScope
  severity?: Severity
  failOn?: Severity | 'none'
  json?: boolean
  github?: boolean
  color: boolean
  verbose?: boolean
  /** Directory relative finding paths are resolved against. Defaults to `cwd`. */
  reportCwd?: string
  /** Enable worsen-only comparison for aggregate rules (boolean or rule list). */
  worsenOnly?: boolean | string[]
  /** Lazily scans the base version of changed files that have aggregate-rule findings. */
  loadBase?: LintBaseLoader
}

export interface LintReport {
  findings: Finding[]
  /** Where the report came from: a file path, stdin, stdout, or stderr. */
  source: string
  format?: ReportKind
  /** Exit code of the command that produced the report, when one ran. */
  commandExitCode?: number | null
  /** Directory the report's relative paths are based on. */
  reportCwd?: string
}

export interface LintFilterContext {
  root: string
}

export type LintReportLoader = (context: LintFilterContext) => Promise<LintReport>

export async function runLintFilter(
  options: LintFilterOptions,
  load: LintReportLoader,
): Promise<number> {
  const startCwd = resolve(options.cwd)
  const root = await getRepoRoot(startCwd)
  const scope = options.scope ?? 'worktree'
  const staged = scope === 'staged'
  const severity = options.severity ?? 'warning'
  const failOn = options.failOn ?? 'error'

  let effectiveBase: BaseSpec | 'all'
  if (options.base !== undefined) {
    effectiveBase = options.base
  } else if (staged) {
    effectiveBase = 'stable'
  } else {
    const canonicalStartCwd = normalizePath(startCwd)
    const localConfig = await loadConfig(canonicalStartCwd)
    const rootConfig: DiffCovConfig = root !== canonicalStartCwd ? await loadConfig(root) : {}
    effectiveBase = { ...rootConfig, ...localConfig }.base ?? 'stable'
  }
  let changedFiles: ChangedFile[] = []
  let resolvedBase: ResolvedBase | null = null
  let fallbackWarning: string | null = null

  if (staged) {
    // Staged scope is self-contained: HEAD against the index, no base resolution.
    changedFiles = await collectStagedChanges(root)
  } else if (effectiveBase !== 'all') {
    try {
      resolvedBase = await resolveBase(root, effectiveBase)
      changedFiles = await collectChanges(root, resolvedBase, { scope })
      if (effectiveBase === 'target' && resolvedBase.mode !== 'target') {
        fallbackWarning = resolvedBase.warnings[0] ?? null
      }
    } catch (error) {
      const canFallback =
        error instanceof DiffCovError &&
        error.code === 'NO_REMOTE_REFS' &&
        (effectiveBase === 'stable' || effectiveBase === 'auto' || effectiveBase === 'target')
      if (!canFallback) throw error
      effectiveBase = 'all'
      fallbackWarning = 'No remote-tracking refs found; falling back to all findings.'
    }
  }

  if (options.verbose) {
    const baseLabel = staged
      ? 'none (staged)'
      : resolvedBase?.ref
        ? `${effectiveBase} (${resolvedBase.ref})`
        : effectiveBase
    process.stderr.write(
      `diff-cov: base=${baseLabel} scope=${scope} severity=${severity} failOn=${failOn}\n`,
    )
    for (const warning of resolvedBase?.warnings ?? []) {
      process.stderr.write(`diff-cov: warning: ${warning}\n`)
    }
  }

  if (
    options.github &&
    fallbackWarning &&
    !(options.verbose && resolvedBase?.warnings.includes(fallbackWarning))
  ) {
    process.stderr.write(`diff-cov: warning: ${fallbackWarning}\n`)
  }

  const scoped = staged || effectiveBase !== 'all'
  if (scoped && changedFiles.length === 0) {
    if (options.json) {
      process.stdout.write(
        `${formatJson([], emptySummary(scope, resolvedBase, fallbackWarning))}\n`,
      )
    } else if (!options.github) {
      process.stdout.write('\n✔ no changed lines; nothing to check.\n')
      if (fallbackWarning) process.stdout.write(`  warning: ${fallbackWarning}\n`)
    }
    return 0
  }

  const report = await load({ root })
  const reportCwd = resolve(report.reportCwd ?? options.reportCwd ?? startCwd)

  if (options.verbose) {
    const format = report.format ? ` format=${report.format}` : ''
    const exit = report.commandExitCode != null ? ` command-exit=${report.commandExitCode}` : ''
    process.stderr.write(`diff-cov: report=${report.source}${format}${exit}\n`)
  }

  const findings = report.findings.map((finding) => ({
    ...finding,
    file: toRepoPath(root, finding.file, reportCwd),
  }))

  const index = buildChangedLineIndex(changedFiles)
  const changedByPath = new Map(changedFiles.map((file) => [file.path, file]))
  const baseRef = staged ? 'HEAD' : (resolvedBase?.mergeBase ?? null)
  const aggregateRules =
    scoped && options.loadBase && options.worsenOnly !== false
      ? resolveAggregateRules(options.worsenOnly)
      : new Map()

  let changed: Finding[]
  let worsenOnlySuppressed = 0

  if (!scoped) {
    changed = findings
  } else if (aggregateRules.size > 0 && baseRef && options.loadBase) {
    const regularKept: Finding[] = []
    const aggregateCandidates: Finding[] = []
    const filesNeedingBase = new Map<string, ChangedFile>()

    for (const finding of findings) {
      const changedFile = changedByPath.get(finding.file)
      if (changedFile && aggregateRules.has(normalizeRuleId(finding.rule))) {
        aggregateCandidates.push(finding)
        if (changedFile.status !== 'added') {
          filesNeedingBase.set(changedFile.path, changedFile)
        }
      } else if (intersectsChangedLines(finding, index)) {
        regularKept.push(finding)
      }
    }

    if (aggregateCandidates.length > 0) {
      let baseFindings: Finding[] = []
      if (filesNeedingBase.size > 0) {
        if (options.verbose) {
          process.stderr.write(
            `diff-cov: worsen-only base=${baseRef.slice(0, 7)} files=${filesNeedingBase.size}\n`,
          )
        }
        baseFindings = await options.loadBase([...filesNeedingBase.values()], baseRef, { root })
      }
      const aggregateResult = filterAggregateFindings({
        headFindings: aggregateCandidates,
        baseFindings,
        changedFiles,
        rules: aggregateRules,
      })
      worsenOnlySuppressed = aggregateResult.suppressed.length
      changed = [...regularKept, ...aggregateResult.kept]
    } else {
      changed = regularKept
    }
  } else {
    changed = findings.filter((finding) => intersectsChangedLines(finding, index))
  }

  if (changed.length === 0 && findings.length > 0 && allFindingsMissing(findings, root)) {
    process.stderr.write(
      `diff-cov: warning: all ${findings.length} finding(s) reference files missing ` +
        `from the repository; check --cwd and the report paths.\n`,
    )
  }

  const reported = changed.filter((finding) => meetsSeverity(finding, severity))
  const blocking =
    failOn === 'none' ? [] : reported.filter((finding) => meetsSeverity(finding, failOn))

  reported.sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.startLine - b.startLine ||
      (a.startColumn ?? 0) - (b.startColumn ?? 0),
  )

  const summary: LintSummary = {
    base: staged ? null : (resolvedBase?.ref ?? null),
    mergeBase: staged ? null : (resolvedBase?.mergeBase ?? null),
    commits: staged ? 0 : (resolvedBase?.distance ?? 0),
    scope: staged ? 'staged' : effectiveBase === 'all' ? 'all' : scope,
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
        suppressed: findings.length - changed.length,
        worsenOnlySuppressed,
      }),
    )
  }

  return hasBlockingFindings(reported, failOn) ? 1 : 0
}

function emptySummary(
  scope: LintScope,
  resolvedBase: ResolvedBase | null,
  warning: string | null = null,
): LintSummary {
  return {
    base: scope === 'staged' ? null : (resolvedBase?.ref ?? null),
    mergeBase: scope === 'staged' ? null : (resolvedBase?.mergeBase ?? null),
    commits: scope === 'staged' ? 0 : (resolvedBase?.distance ?? 0),
    scope,
    changedFiles: 0,
    findings: 0,
    blocking: 0,
    warning,
  }
}

function allFindingsMissing(findings: Finding[], root: string): boolean {
  const seen = new Set<string>()
  for (const finding of findings) {
    if (seen.has(finding.file)) continue
    seen.add(finding.file)
    if (finding.file === '..' || finding.file.startsWith('../')) continue
    if (existsSync(resolve(root, finding.file))) return false
  }
  return seen.size > 0
}

export function toRepoPath(root: string, file: string, reportCwd: string): string {
  const absolute = isAbsolute(file) ? file : resolve(reportCwd, file)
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
