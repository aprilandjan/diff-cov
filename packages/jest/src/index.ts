import { realpathSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, relative, resolve } from 'node:path'
import type { Reporter, TestContext } from '@jest/reporters'
import type { AggregatedResult } from '@jest/test-result'
import type { Config } from '@jest/types'
import {
  buildReport,
  collectChanges,
  evaluateThreshold,
  formatReport,
  fromCoverageMap,
  getRepoRoot,
  loadConfig,
  resolveBase,
  toPosix,
  type BaseSpec,
  type CoverageMapLike,
  type DiffCovConfig,
  type Verdict,
} from '@diff-cov/core'

export interface DiffCovJestReporterOptions {
  /** Base ref, "auto", "stable", or "target". Defaults to the config file, then "auto". */
  base?: BaseSpec
  /** Total threshold. Defaults to the config file, then 0 (report only). */
  threshold?: number
  perFileThreshold?: number
  /** @deprecated Use perFileThreshold. */
  perFile?: number
  /** Set the process exit code when the threshold fails. */
  failOnError?: boolean
  /** Report in watch mode too. Off by default. */
  enabledInWatch?: boolean
  /** Config file path relative to the project root. */
  config?: string
  /** Write a JSON report to this path. */
  report?: string | null
}

export class DiffCovJestReporter implements Reporter {
  constructor(
    private readonly globalConfig: Config.GlobalConfig,
    private readonly options: DiffCovJestReporterOptions = {},
  ) {}

  async onRunComplete(_contexts: Set<TestContext>, results: AggregatedResult): Promise<void> {
    const watch = Boolean(this.globalConfig.watch)
    if (watch && !this.options.enabledInWatch) return

    // Jest registers custom reporters before its CoverageReporter, and calls
    // onRunComplete sequentially. The coverage map is attached after the
    // CoverageReporter has written its reports, so wait for it.
    if (results.coverageMap) {
      await this.finish(results)
      return
    }
    if (!this.globalConfig.collectCoverage) {
      console.warn('diff-cov: coverage was not collected; run Jest with --coverage.')
      return
    }
    void this.waitForCoverage(results)
  }

  private async waitForCoverage(results: AggregatedResult): Promise<void> {
    for (let attempt = 0; attempt < 600; attempt += 1) {
      if (results.coverageMap) {
        await this.finish(results)
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    console.warn('diff-cov: coverage map was not available after the run; skipping the report.')
  }

  private async finish(results: AggregatedResult): Promise<void> {
    const root = this.globalConfig.rootDir
    const watch = Boolean(this.globalConfig.watch)
    const coverageMap = results.coverageMap

    try {
      const config: DiffCovConfig = await loadConfig(root, this.options.config)
      const projectRoot = (() => {
        try {
          return realpathSync(root)
        } catch {
          return root
        }
      })()
      const gitRoot = await getRepoRoot(projectRoot)
      const relativeRoot = relative(gitRoot, projectRoot)
      const pathPrefix =
        relativeRoot && !relativeRoot.startsWith('..') ? toPosix(relativeRoot) : undefined
      const base = await resolveBase(projectRoot, this.options.base ?? config.base ?? 'auto')
      const changes = await collectChanges(projectRoot, base, {
        scope: 'worktree',
        includeUntracked: true,
      })
      const report = buildReport({
        changes,
        bases: [base],
        scope: 'worktree',
        coverage: fromCoverageMap(coverageMap as unknown as CoverageMapLike, {
          root: gitRoot,
          projectRoot,
          reportDir: projectRoot,
        }),
        pathPrefix,
      })

      const threshold = this.options.threshold ?? config.threshold ?? 0
      const perFile =
        this.options.perFileThreshold ??
        this.options.perFile ??
        config.perFileThreshold ??
        config.perFile
      const verdict = evaluateThreshold(report, {
        total: threshold,
        ...(perFile !== undefined ? { perFile } : {}),
      })

      console.log('')
      console.log(formatReport(report, verdict))

      const reportPath = this.options.report ?? config.report
      if (reportPath) {
        const path = resolve(projectRoot, reportPath)
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, JSON.stringify({ ...report, verdict }, null, 2) + '\n', 'utf8')
      }

      if (this.options.failOnError && !verdict.passed && results.success && !watch) {
        process.exitCode = 1
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error(`diff-cov: ${message}`)
      if (this.options.failOnError && !watch) {
        process.exitCode = 1
      }
    }
  }
}

export default DiffCovJestReporter
