import { describe, expect, it } from 'vitest'
import { defaultReportStream, fatalExitCodes, format, parse } from '../src/index.js'
import { parseStylelintJson } from '../src/json.js'

const input = [
  {
    source: '/repo/src/a.css',
    warnings: [
      {
        line: 3,
        column: 12,
        endLine: 4,
        endColumn: 15,
        rule: 'block-no-empty',
        severity: 'error',
        text: 'You should not have an empty block (block-no-empty)',
      },
      {
        line: 7,
        column: 1,
        rule: 'color-hex-length',
        severity: 'warning',
        text: 'Expected "#ffffff" to be "#fff" (color-hex-length)',
      },
      {
        line: 9,
        column: 1,
        rule: 'block-no-empty',
        severity: 'error',
        text: 'no end line',
      },
    ],
    parseErrors: [
      {
        line: 11,
        column: 2,
        text: 'Unclosed block',
      },
    ],
  },
  {
    source: '/repo/src/ignored.css',
    ignored: true,
    warnings: [],
  },
  {
    source: '<input css 1>',
    warnings: [
      {
        line: 1,
        column: 1,
        rule: 'block-no-empty',
        severity: 'error',
        text: 'stdin',
      },
    ],
  },
]

describe('parseStylelintJson', () => {
  it('maps Stylelint warnings into findings', () => {
    expect(parseStylelintJson(input, { cwd: '/repo' })).toEqual([
      {
        file: 'src/a.css',
        startLine: 3,
        endLine: 4,
        startColumn: 12,
        endColumn: 15,
        rule: 'block-no-empty',
        severity: 'error',
        message: 'You should not have an empty block',
      },
      {
        file: 'src/a.css',
        startLine: 7,
        endLine: 7,
        startColumn: 1,
        rule: 'color-hex-length',
        severity: 'warning',
        message: 'Expected "#ffffff" to be "#fff"',
      },
      {
        file: 'src/a.css',
        startLine: 9,
        endLine: 9,
        startColumn: 1,
        rule: 'block-no-empty',
        severity: 'error',
        message: 'no end line',
      },
      {
        file: 'src/a.css',
        startLine: 11,
        endLine: 11,
        startColumn: 2,
        rule: 'parse-error',
        severity: 'error',
        message: 'Unclosed block',
      },
    ])
  })

  it('resolves relative sources against cwd', () => {
    const relativeInput = [
      {
        source: 'src/a.css',
        warnings: [
          {
            line: 1,
            column: 1,
            rule: 'block-no-empty',
            severity: 'error',
            text: 'm',
          },
        ],
      },
    ]
    expect(parseStylelintJson(relativeInput, { cwd: '/repo' })[0]?.file).toBe('src/a.css')
  })

  it('returns an empty list for a non-array payload', () => {
    expect(parseStylelintJson({}, { cwd: '/repo' })).toEqual([])
  })

  it('normalizes an endLine below startLine', () => {
    const broken = [
      {
        source: '/repo/src/a.css',
        warnings: [
          {
            line: 5,
            endLine: 0,
            rule: 'block-no-empty',
            severity: 'error',
            text: 'm',
          },
        ],
      },
    ]
    expect(parseStylelintJson(broken, { cwd: '/repo' })[0]?.endLine).toBe(5)
  })

  it('exposes the parser metadata used by the CLI', () => {
    expect(format).toBe('stylelint-json')
    expect(defaultReportStream).toBe('stderr')
    expect(fatalExitCodes).toEqual([1, 64, 78])
    expect(parse(JSON.stringify(input), { cwd: '/repo' })).toHaveLength(4)
  })
})
