import { mapHeadSpanToBase } from './diff.js'
import type { Finding } from './findings.js'
import type { ChangedFile } from './types.js'

export type AggregateScope = 'file' | 'block'

export interface AggregateRuleSpec {
  /** Normalized rule ID, e.g. `max-lines` or `sonarjs/cognitive-complexity`. */
  id: string
  scope: AggregateScope
  extractMetric(message: string): number | null
  extractSymbol?(message: string): string | null
}

function extractNumber(message: string, pattern: RegExp): number | null {
  const match = pattern.exec(message)
  if (!match?.[1]) return null
  const value = Number(match[1])
  return Number.isFinite(value) ? value : null
}

function extractFunctionSymbol(message: string): string | null {
  const match = /(?:function|method)\s+[`'"]([^`'"]+)[`'"]/i.exec(message)
  return match?.[1] ?? null
}

export const DEFAULT_AGGREGATE_RULES: readonly AggregateRuleSpec[] = [
  {
    id: 'max-lines',
    scope: 'file',
    extractMetric: (message) => extractNumber(message, /too many lines\s*\((\d+)\)/i),
  },
  {
    id: 'max-classes-per-file',
    scope: 'file',
    extractMetric: (message) => extractNumber(message, /too many classes\s*\((\d+)\)/i),
  },
  {
    id: 'complexity',
    scope: 'block',
    extractMetric: (message) => extractNumber(message, /complexity of\s+(\d+)/i),
    extractSymbol: extractFunctionSymbol,
  },
  {
    id: 'sonarjs/cognitive-complexity',
    scope: 'block',
    extractMetric: (message) =>
      extractNumber(message, /cognitive complexity\s+from\s+(\d+)\s+to\b/i),
  },
  {
    id: 'max-lines-per-function',
    scope: 'block',
    extractMetric: (message) => extractNumber(message, /too many lines\s*\((\d+)\)/i),
    extractSymbol: extractFunctionSymbol,
  },
  {
    id: 'max-statements',
    scope: 'block',
    extractMetric: (message) => extractNumber(message, /too many statements\s*\((\d+)\)/i),
    extractSymbol: extractFunctionSymbol,
  },
  {
    id: 'max-depth',
    scope: 'block',
    extractMetric: (message) => extractNumber(message, /nested too deeply\s*\((\d+)\)/i),
  },
  {
    id: 'max-params',
    scope: 'block',
    extractMetric: (message) => extractNumber(message, /too many parameters\s*\((\d+)\)/i),
    extractSymbol: extractFunctionSymbol,
  },
]

export const DEFAULT_AGGREGATE_RULE_MAP: ReadonlyMap<string, AggregateRuleSpec> = new Map(
  DEFAULT_AGGREGATE_RULES.map((spec) => [spec.id, spec]),
)

/**
 * Normalizes tool-specific rule IDs into ESLint canonical form:
 * - `eslint(max-lines)` -> `max-lines`
 * - `eslint/max-lines` -> `max-lines`
 * - `sonarjs(cognitive-complexity)` -> `sonarjs/cognitive-complexity`
 * - `typescript(foo)` -> `typescript/foo`
 */
export function normalizeRuleId(rule: string): string {
  const trimmed = rule.trim()
  const parenMatch = /^([^()]+)\(([^()]+)\)$/.exec(trimmed)
  if (parenMatch) {
    const plugin = parenMatch[1]!.trim()
    const name = parenMatch[2]!.trim()
    return plugin === 'eslint' ? name : `${plugin}/${name}`
  }
  if (trimmed.startsWith('eslint/')) {
    return trimmed.slice('eslint/'.length)
  }
  return trimmed
}

export function resolveAggregateRules(
  option?: boolean | readonly string[],
): Map<string, AggregateRuleSpec> {
  if (option === false) return new Map()
  if (option === undefined || option === true) {
    return new Map(DEFAULT_AGGREGATE_RULE_MAP)
  }
  const selected = new Map<string, AggregateRuleSpec>()
  for (const raw of option) {
    const id = normalizeRuleId(raw)
    const spec = DEFAULT_AGGREGATE_RULE_MAP.get(id)
    if (spec) selected.set(id, spec)
  }
  return selected
}

export function isAggregateRule(
  rule: string,
  rules: ReadonlyMap<string, AggregateRuleSpec> = DEFAULT_AGGREGATE_RULE_MAP,
): boolean {
  return rules.has(normalizeRuleId(rule))
}

export interface FilterAggregateInput {
  /** Aggregate-rule findings on the head side, already scoped to changed files. */
  headFindings: Finding[]
  /** Findings produced by scanning the base version of those files. */
  baseFindings: Finding[]
  changedFiles: ChangedFile[]
  rules?: ReadonlyMap<string, AggregateRuleSpec>
}

export interface FilterAggregateResult {
  /** Findings to keep (new, worsened, or fail-closed). */
  kept: Finding[]
  /** Findings suppressed because the metric did not worsen (head <= base). */
  suppressed: Finding[]
}

const NEAR_LINE_TOLERANCE = 2

interface MatchCandidate {
  headIndex: number
  baseIndex: number
  tier: number
  overlap: number
  gap: number
  startDiff: number
}

function compareCandidates(a: MatchCandidate, b: MatchCandidate): number {
  return (
    b.tier - a.tier ||
    b.overlap - a.overlap ||
    a.gap - b.gap ||
    a.startDiff - b.startDiff ||
    a.headIndex - b.headIndex ||
    a.baseIndex - b.baseIndex
  )
}

function matchBlockFindings(
  headGroup: Finding[],
  baseGroup: Finding[],
  spec: AggregateRuleSpec,
  changedFile: ChangedFile,
): Map<number, Finding> {
  const hunks = changedFile.hunks ?? []
  const candidates: MatchCandidate[] = []

  const mappedSpans = headGroup.map((finding) =>
    mapHeadSpanToBase(finding.startLine, finding.endLine, hunks),
  )
  const headSymbols = headGroup.map((finding) => spec.extractSymbol?.(finding.message) ?? null)
  const baseSymbols = baseGroup.map((finding) => spec.extractSymbol?.(finding.message) ?? null)

  for (let headIndex = 0; headIndex < headGroup.length; headIndex += 1) {
    const mapped = mappedSpans[headIndex]!
    const headSymbol = headSymbols[headIndex]

    for (let baseIndex = 0; baseIndex < baseGroup.length; baseIndex += 1) {
      const base = baseGroup[baseIndex]!
      const baseSymbol = baseSymbols[baseIndex]
      if (headSymbol && baseSymbol && headSymbol !== baseSymbol) continue

      const bStart = Math.min(base.startLine, base.endLine)
      const bEnd = Math.max(base.startLine, base.endLine)
      const overlap = Math.max(
        0,
        Math.min(mapped.endLine, bEnd) - Math.max(mapped.startLine, bStart) + 1,
      )
      const gap = overlap > 0 ? 0 : Math.max(mapped.startLine - bEnd, bStart - mapped.endLine)
      const near = overlap === 0 && gap <= NEAR_LINE_TOLERANCE
      const sameSymbol = Boolean(headSymbol && baseSymbol && headSymbol === baseSymbol)

      let tier = 0
      if (sameSymbol && overlap > 0) tier = 5
      else if (sameSymbol && near) tier = 4
      else if (sameSymbol) tier = 3
      else if (overlap > 0) tier = 2
      else if (near) tier = 1
      else continue

      candidates.push({
        headIndex,
        baseIndex,
        tier,
        overlap,
        gap,
        startDiff: Math.abs(mapped.startLine - bStart),
      })
    }
  }

  candidates.sort(compareCandidates)
  const matchedHeads = new Map<number, Finding>()
  const usedBases = new Set<number>()

  for (const candidate of candidates) {
    if (matchedHeads.has(candidate.headIndex) || usedBases.has(candidate.baseIndex)) continue
    matchedHeads.set(candidate.headIndex, baseGroup[candidate.baseIndex]!)
    usedBases.add(candidate.baseIndex)
  }

  return matchedHeads
}

function selectFileBaseFinding(baseGroup: Finding[], spec: AggregateRuleSpec): Finding | null {
  if (baseGroup.length === 0) return null
  let best = baseGroup[0]!
  let bestMetric = spec.extractMetric(best.message)
  for (let i = 1; i < baseGroup.length; i += 1) {
    const candidate = baseGroup[i]!
    const metric = spec.extractMetric(candidate.message)
    if (metric !== null && (bestMetric === null || metric > bestMetric)) {
      best = candidate
      bestMetric = metric
    }
  }
  return best
}

function compareMetric(
  head: Finding,
  base: Finding | null,
  spec: AggregateRuleSpec,
): { keep: boolean; finding: Finding } {
  if (!base) return { keep: true, finding: head }

  const headMetric = spec.extractMetric(head.message)
  const baseMetric = spec.extractMetric(base.message)
  // Fail-closed when metric extraction fails so regressions are never silently dropped.
  if (headMetric === null || baseMetric === null) {
    return { keep: true, finding: head }
  }
  if (headMetric > baseMetric) {
    return {
      keep: true,
      finding: { ...head, delta: { before: baseMetric, after: headMetric } },
    }
  }
  return { keep: false, finding: head }
}

export function filterAggregateFindings(input: FilterAggregateInput): FilterAggregateResult {
  const rules = input.rules ?? DEFAULT_AGGREGATE_RULE_MAP
  const changedByPath = new Map(input.changedFiles.map((file) => [file.path, file]))

  const baseIndex = new Map<string, Finding[]>()
  for (const finding of input.baseFindings) {
    const ruleId = normalizeRuleId(finding.rule)
    if (!rules.has(ruleId)) continue
    const key = `${finding.file}\0${ruleId}`
    const bucket = baseIndex.get(key)
    if (bucket) bucket.push(finding)
    else baseIndex.set(key, [finding])
  }

  const headGroups = new Map<string, { file: string; ruleId: string; indices: number[] }>()
  for (let i = 0; i < input.headFindings.length; i += 1) {
    const finding = input.headFindings[i]!
    const ruleId = normalizeRuleId(finding.rule)
    const key = `${finding.file}\0${ruleId}`
    const group = headGroups.get(key)
    if (group) group.indices.push(i)
    else headGroups.set(key, { file: finding.file, ruleId, indices: [i] })
  }

  const decisions = new Array<{ keep: boolean; finding: Finding }>(input.headFindings.length)

  for (const group of headGroups.values()) {
    const spec = rules.get(group.ruleId)
    const changedFile = changedByPath.get(group.file)
    const headItems = group.indices.map((idx) => input.headFindings[idx]!)

    if (!spec || !changedFile || changedFile.status === 'added') {
      for (let i = 0; i < group.indices.length; i += 1) {
        decisions[group.indices[i]!] = { keep: true, finding: headItems[i]! }
      }
      continue
    }

    const baseFile = changedFile.oldPath ?? changedFile.path
    const baseGroup =
      baseIndex.get(`${baseFile}\0${group.ruleId}`) ??
      (baseFile !== changedFile.path
        ? baseIndex.get(`${changedFile.path}\0${group.ruleId}`)
        : undefined) ??
      []

    if (spec.scope === 'file') {
      const baseFinding = selectFileBaseFinding(baseGroup, spec)
      for (let i = 0; i < group.indices.length; i += 1) {
        decisions[group.indices[i]!] = compareMetric(headItems[i]!, baseFinding, spec)
      }
      continue
    }

    const matched = matchBlockFindings(headItems, baseGroup, spec, changedFile)
    for (let i = 0; i < group.indices.length; i += 1) {
      const baseFinding = matched.get(i) ?? null
      decisions[group.indices[i]!] = compareMetric(headItems[i]!, baseFinding, spec)
    }
  }

  const kept: Finding[] = []
  const suppressed: Finding[] = []
  for (const decision of decisions) {
    if (!decision) continue
    if (decision.keep) kept.push(decision.finding)
    else suppressed.push(decision.finding)
  }

  return { kept, suppressed }
}
