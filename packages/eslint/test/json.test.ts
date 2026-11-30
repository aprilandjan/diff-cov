import { describe, expect, it } from 'vitest'
import { defaultReportStream, fatalExitCodes, format, parse } from '../src/index.js'
import { parseEslintJson } from '../src/json.js'

const input = [
  {
    filePath: '/repo/src/a.ts',
    messages: [
      {
        ruleId: 'no-console',
        severity: 2,
        message: 'Unexpected console statement.',
        line: 3,
        endLine: 3,
        column: 1,
        endColumn: 12,
      },
      {
        ruleId: 'no-unused-vars',
        severity: 1,
        message: 'unused',
        line: 7,
        column: 7,
      },
      {
        ruleId: null,
        fatal: true,
        severity: 2,
        message: 'Parsing error: Unexpected token',
        line: 9,
        column: 1,
      },
      {
        ruleId: 'no-console',
        severity: 2,
        message: 'no line',
      },
    ],
  },
]

describe('parseEslintJson', () => {
  it('maps ESLint messages into findings', () => {
    expect(parseEslintJson(input, { cwd: '/repo' })).toEqual([
      {
        file: 'src/a.ts',
        startLine: 3,
        endLine: 3,
        startColumn: 1,
        endColumn: 12,
        rule: 'no-console',
        severity: 'error',
        message: 'Unexpected console statement.',
      },
      {
        file: 'src/a.ts',
        startLine: 7,
        endLine: 7,
        startColumn: 7,
        rule: 'no-unused-vars',
        severity: 'warning',
        message: 'unused',
      },
      {
        file: 'src/a.ts',
        startLine: 9,
        endLine: 9,
        startColumn: 1,
        rule: 'parse-error',
        severity: 'error',
        message: 'Parsing error: Unexpected token',
      },
    ])
  })

  it('returns an empty list for a non-array payload', () => {
    expect(parseEslintJson({}, { cwd: '/repo' })).toEqual([])
  })

  it('normalizes an endLine below startLine', () => {
    const input = [
      {
        filePath: '/repo/src/a.ts',
        messages: [
          {
            ruleId: 'no-console',
            severity: 2,
            message: 'm',
            line: 5,
            endLine: 0,
          },
        ],
      },
    ]
    expect(parseEslintJson(input, { cwd: '/repo' })[0]?.endLine).toBe(5)
  })

  it('exposes the parser metadata used by the CLI', () => {
    expect(format).toBe('eslint-json')
    expect(defaultReportStream).toBe('stdout')
    expect(fatalExitCodes).toEqual([2])
    expect(parse(JSON.stringify(input), { cwd: '/repo' })).toHaveLength(3)
  })
})
