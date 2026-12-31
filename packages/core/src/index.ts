export {
  DEFAULT_AGGREGATE_RULE_MAP,
  DEFAULT_AGGREGATE_RULES,
  filterAggregateFindings,
  isAggregateRule,
  normalizeRuleId,
  resolveAggregateRules,
  type AggregateRuleSpec,
  type AggregateScope,
  type FilterAggregateInput,
  type FilterAggregateResult,
} from './aggregate.js'
export { collectDiffCoverage, type CollectDiffCoverageOptions } from './collect.js'
export {
  collectChanges,
  collectStagedChanges,
  mapHeadSpanToBase,
  parseDiff,
  type CollectChangesOptions,
} from './diff.js'
export {
  buildChangedLineIndex,
  hasBlockingFindings,
  intersectsChangedLines,
  meetsSeverity,
  severityRank,
  type ChangedLineIndex,
  type Finding,
  type FindingDelta,
  type Severity,
} from './findings.js'
export { loadConfig, validateConfig, type DiffCovConfig } from './config.js'
export { DiffCovError } from './errors.js'
export { formatReport } from './format.js'
export {
  commitTime,
  countCommits,
  detectCiTargetBranch,
  getCurrentBranch,
  getRemotes,
  getRepoRoot,
  isShallow,
  listRemoteRefs,
  mergeBase,
  refExists,
  resolveBase,
  revParse,
  runGit,
  type CiTargetBranch,
  type RemoteRef,
} from './git.js'
export { buildReport, type BuildReportOptions } from './report.js'
export { evaluateThreshold } from './threshold.js'
export * from './types.js'
export { parseCobertura } from './coverage/cobertura.js'
export { parseLcov } from './coverage/lcov.js'
export { fromCoverageMap, mergeCoverage, type CoverageMapLike } from './coverage/memory.js'
export { normalizeCoveragePath, toPosix, type PathContext } from './coverage/path.js'
