import { describe, expect, it } from 'vitest'
import {
  DEFAULT_AGGREGATE_RULE_MAP,
  filterAggregateFindings,
  isAggregateRule,
  normalizeRuleId,
  resolveAggregateRules,
} from '../src/aggregate.js'
import type { Finding } from '../src/findings.js'
import type { ChangedFile } from '../src/types.js'

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    file: 'src/a.ts',
    startLine: 1,
    endLine: 1,
    rule: 'eslint(max-lines)',
    severity: 'error',
    message: 'File has too many lines (545).',
    ...overrides,
  }
}

describe('normalizeRuleId', () => {
  it('normalizes oxlint and eslint rule IDs to canonical form', () => {
    expect(normalizeRuleId('eslint(max-lines)')).toBe('max-lines')
    expect(normalizeRuleId('eslint/max-lines')).toBe('max-lines')
    expect(normalizeRuleId('max-lines')).toBe('max-lines')
    expect(normalizeRuleId('sonarjs(cognitive-complexity)')).toBe('sonarjs/cognitive-complexity')
    expect(normalizeRuleId('sonarjs/cognitive-complexity')).toBe('sonarjs/cognitive-complexity')
    expect(normalizeRuleId('typescript(no-explicit-any)')).toBe('typescript/no-explicit-any')
  })

  it('resolves aggregate rule subsets', () => {
    expect(resolveAggregateRules(false).size).toBe(0)
    expect(resolveAggregateRules(true).size).toBe(DEFAULT_AGGREGATE_RULE_MAP.size)
    const subset = resolveAggregateRules(['eslint(max-lines)', 'sonarjs(cognitive-complexity)'])
    expect([...subset.keys()]).toEqual(['max-lines', 'sonarjs/cognitive-complexity'])
    expect(isAggregateRule('eslint(max-lines)', subset)).toBe(true)
    expect(isAggregateRule('eslint(complexity)', subset)).toBe(false)
  })
})

describe('DEFAULT_AGGREGATE_RULE_MAP metric & symbol extraction', () => {
  const cases: Array<{
    rule: string
    message: string
    metric: number
    symbol?: string | null
  }> = [
    {
      rule: 'max-lines',
      message: 'File has too many lines (545).',
      metric: 545,
    },
    {
      rule: 'max-lines',
      message: 'File has too many lines (545). Maximum allowed is 500.',
      metric: 545,
    },
    {
      rule: 'max-classes-per-file',
      message: 'File has too many classes (2). Maximum allowed is 1',
      metric: 2,
    },
    {
      rule: 'max-classes-per-file',
      message: 'File has too many classes (3). Maximum allowed is 1.',
      metric: 3,
    },
    {
      rule: 'complexity',
      message: 'function `tooComplex` has a complexity of 23. Maximum allowed is 15.',
      metric: 23,
      symbol: 'tooComplex',
    },
    {
      rule: 'complexity',
      message: "Function 'tooComplex' has a complexity of 23. Maximum allowed is 15.",
      metric: 23,
      symbol: 'tooComplex',
    },
    {
      rule: 'complexity',
      message: 'Async arrow function has a complexity of 19. Maximum allowed is 15.',
      metric: 19,
      symbol: null,
    },
    {
      rule: 'sonarjs/cognitive-complexity',
      message:
        'Refactor this function to reduce its Cognitive Complexity from 38 to the 15 allowed.',
      metric: 38,
    },
    {
      rule: 'max-lines-per-function',
      message: 'The function `longFn` has too many lines (132). Maximum allowed is 120.',
      metric: 132,
      symbol: 'longFn',
    },
    {
      rule: 'max-lines-per-function',
      message: "Function 'longFn' has too many lines (132). Maximum allowed is 120.",
      metric: 132,
      symbol: 'longFn',
    },
    {
      rule: 'max-statements',
      message: 'function `longFn` has too many statements (130). Maximum allowed is 20.',
      metric: 130,
      symbol: 'longFn',
    },
    {
      rule: 'max-statements',
      message: "Function 'longFn' has too many statements (130). Maximum allowed is 20.",
      metric: 130,
      symbol: 'longFn',
    },
    {
      rule: 'max-depth',
      message: 'Blocks are nested too deeply (6). Maximum allowed is 5.',
      metric: 6,
    },
    {
      rule: 'max-params',
      message: "Function 'tooComplex' has too many parameters (6). Maximum allowed is 5.",
      metric: 6,
      symbol: 'tooComplex',
    },
  ]

  for (const item of cases) {
    it(`extracts metric for ${item.rule}: ${item.message}`, () => {
      const spec = DEFAULT_AGGREGATE_RULE_MAP.get(item.rule)
      expect(spec).toBeDefined()
      expect(spec?.extractMetric(item.message)).toBe(item.metric)
      if (item.symbol !== undefined) {
        expect(spec?.extractSymbol?.(item.message) ?? null).toBe(item.symbol)
      }
    })
  }
})

describe('filterAggregateFindings', () => {
  it('suppresses unchanged or improved file-level metrics and keeps worsened ones with delta', () => {
    const changedFiles: ChangedFile[] = [
      { path: 'src/unchanged.ts', status: 'modified', added: new Set([10]) },
      { path: 'src/improved.ts', status: 'modified', added: new Set([10]) },
      { path: 'src/worsened.ts', status: 'modified', added: new Set([10, 11]) },
    ]
    const headFindings: Finding[] = [
      finding({
        file: 'src/unchanged.ts',
        startLine: 545,
        endLine: 545,
        message: 'File has too many lines (545).',
      }),
      finding({
        file: 'src/improved.ts',
        startLine: 540,
        endLine: 540,
        message: 'File has too many lines (540).',
      }),
      finding({
        file: 'src/worsened.ts',
        startLine: 560,
        endLine: 560,
        message: 'File has too many lines (560).',
      }),
    ]
    const baseFindings: Finding[] = [
      finding({
        file: 'src/unchanged.ts',
        startLine: 545,
        endLine: 545,
        message: 'File has too many lines (545).',
      }),
      finding({
        file: 'src/improved.ts',
        startLine: 545,
        endLine: 545,
        message: 'File has too many lines (545).',
      }),
      finding({
        file: 'src/worsened.ts',
        startLine: 545,
        endLine: 545,
        message: 'File has too many lines (545).',
      }),
    ]

    const result = filterAggregateFindings({ headFindings, baseFindings, changedFiles })
    expect(result.suppressed.map((f) => f.file)).toEqual(['src/unchanged.ts', 'src/improved.ts'])
    expect(result.kept).toHaveLength(1)
    expect(result.kept[0]?.file).toBe('src/worsened.ts')
    expect(result.kept[0]?.delta).toEqual({ before: 545, after: 560 })
  })

  it('keeps newly introduced violations when base had no finding', () => {
    const changedFiles: ChangedFile[] = [
      { path: 'src/a.ts', status: 'modified', added: new Set([490, 491, 492]) },
    ]
    const result = filterAggregateFindings({
      headFindings: [
        finding({
          file: 'src/a.ts',
          startLine: 505,
          endLine: 505,
          message: 'File has too many lines (505).',
        }),
      ],
      baseFindings: [],
      changedFiles,
    })

    expect(result.kept).toHaveLength(1)
    expect(result.kept[0]?.delta).toBeUndefined()
    expect(result.suppressed).toEqual([])
  })

  it('always keeps findings on newly added files', () => {
    const changedFiles: ChangedFile[] = [
      { path: 'src/new.ts', status: 'added', added: new Set([1, 2, 3]) },
    ]
    const result = filterAggregateFindings({
      headFindings: [
        finding({
          file: 'src/new.ts',
          rule: 'eslint(complexity)',
          startLine: 1,
          endLine: 40,
          message: 'function `fresh` has a complexity of 20. Maximum allowed is 15.',
        }),
      ],
      baseFindings: [],
      changedFiles,
    })

    expect(result.kept).toHaveLength(1)
    expect(result.suppressed).toEqual([])
  })

  it('aligns block findings across shifted lines using hunks', () => {
    const changedFiles: ChangedFile[] = [
      {
        path: 'src/a.ts',
        status: 'modified',
        added: new Set([1, 2, 3, 4, 5, 25]),
        hunks: [
          { oldStart: 0, oldCount: 0, newStart: 1, newCount: 5 },
          { oldStart: 20, oldCount: 1, newStart: 25, newCount: 1 },
        ],
      },
    ]

    // Function header shifted from base line 2 to head line 7; metric stayed 38 -> suppress.
    const unchanged = filterAggregateFindings({
      headFindings: [
        finding({
          rule: 'sonarjs(cognitive-complexity)',
          startLine: 7,
          endLine: 7,
          message:
            'Refactor this function to reduce its Cognitive Complexity from 38 to the 15 allowed.',
        }),
      ],
      baseFindings: [
        finding({
          rule: 'sonarjs(cognitive-complexity)',
          startLine: 2,
          endLine: 2,
          message:
            'Refactor this function to reduce its Cognitive Complexity from 38 to the 15 allowed.',
        }),
      ],
      changedFiles,
    })
    expect(unchanged.kept).toEqual([])
    expect(unchanged.suppressed).toHaveLength(1)

    // Same shift, metric grew 38 -> 41 -> keep with delta.
    const worsened = filterAggregateFindings({
      headFindings: [
        finding({
          rule: 'sonarjs(cognitive-complexity)',
          startLine: 7,
          endLine: 7,
          message:
            'Refactor this function to reduce its Cognitive Complexity from 41 to the 15 allowed.',
        }),
      ],
      baseFindings: [
        finding({
          rule: 'sonarjs(cognitive-complexity)',
          startLine: 2,
          endLine: 2,
          message:
            'Refactor this function to reduce its Cognitive Complexity from 38 to the 15 allowed.',
        }),
      ],
      changedFiles,
    })
    expect(worsened.kept).toHaveLength(1)
    expect(worsened.kept[0]?.delta).toEqual({ before: 38, after: 41 })
  })

  it('does not reuse a base finding when a complex function is split into two', () => {
    const changedFiles: ChangedFile[] = [
      {
        path: 'src/a.ts',
        status: 'modified',
        added: new Set([40, 41, 42]),
        hunks: [{ oldStart: 40, oldCount: 10, newStart: 40, newCount: 25 }],
      },
    ]

    const result = filterAggregateFindings({
      headFindings: [
        finding({
          rule: 'complexity',
          startLine: 1,
          endLine: 45,
          message: "Function 'original' has a complexity of 18. Maximum allowed is 15.",
        }),
        finding({
          rule: 'complexity',
          startLine: 46,
          endLine: 75,
          message: "Function 'extracted' has a complexity of 17. Maximum allowed is 15.",
        }),
      ],
      baseFindings: [
        finding({
          rule: 'complexity',
          startLine: 1,
          endLine: 60,
          message: "Function 'original' has a complexity of 24. Maximum allowed is 15.",
        }),
      ],
      changedFiles,
    })

    // original improved (24 -> 18) and is suppressed; extracted is a new violation and is kept.
    expect(result.suppressed).toHaveLength(1)
    expect(result.suppressed[0]?.message).toContain('original')
    expect(result.kept).toHaveLength(1)
    expect(result.kept[0]?.message).toContain('extracted')
    expect(result.kept[0]?.delta).toBeUndefined()
  })

  it('does not cross-match differently named functions at overlapping lines', () => {
    const changedFiles: ChangedFile[] = [
      {
        path: 'src/a.ts',
        status: 'modified',
        added: new Set([1, 2, 3]),
        hunks: [{ oldStart: 1, oldCount: 20, newStart: 1, newCount: 20 }],
      },
    ]

    const result = filterAggregateFindings({
      headFindings: [
        finding({
          rule: 'complexity',
          startLine: 1,
          endLine: 20,
          message: "Function 'replacement' has a complexity of 18. Maximum allowed is 15.",
        }),
      ],
      baseFindings: [
        finding({
          rule: 'complexity',
          startLine: 1,
          endLine: 20,
          message: "Function 'removed' has a complexity of 20. Maximum allowed is 15.",
        }),
      ],
      changedFiles,
    })

    expect(result.kept).toHaveLength(1)
    expect(result.suppressed).toEqual([])
  })

  it('aligns renamed files via oldPath', () => {
    const changedFiles: ChangedFile[] = [
      {
        path: 'src/new-name.ts',
        oldPath: 'src/old-name.ts',
        status: 'renamed',
        added: new Set([10]),
        hunks: [{ oldStart: 10, oldCount: 1, newStart: 10, newCount: 1 }],
      },
    ]

    const result = filterAggregateFindings({
      headFindings: [
        finding({
          file: 'src/new-name.ts',
          startLine: 520,
          endLine: 520,
          message: 'File has too many lines (520).',
        }),
      ],
      baseFindings: [
        finding({
          file: 'src/old-name.ts',
          startLine: 520,
          endLine: 520,
          message: 'File has too many lines (520).',
        }),
      ],
      changedFiles,
    })

    expect(result.kept).toEqual([])
    expect(result.suppressed).toHaveLength(1)
  })

  it('fails closed when metric extraction fails', () => {
    const changedFiles: ChangedFile[] = [
      { path: 'src/a.ts', status: 'modified', added: new Set([5]) },
    ]

    const result = filterAggregateFindings({
      headFindings: [
        finding({
          file: 'src/a.ts',
          rule: 'max-lines',
          startLine: 520,
          endLine: 520,
          message: 'Unexpected custom max-lines message format',
        }),
      ],
      baseFindings: [
        finding({
          file: 'src/a.ts',
          rule: 'max-lines',
          startLine: 520,
          endLine: 520,
          message: 'File has too many lines (520).',
        }),
      ],
      changedFiles,
    })

    expect(result.kept).toHaveLength(1)
    expect(result.suppressed).toEqual([])
  })
})
