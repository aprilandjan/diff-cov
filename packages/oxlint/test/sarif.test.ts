import { describe, expect, it } from 'vitest'
import { defaultReportStream, format, parse } from '../src/index.js'
import { normalizeSarifUri, parseOxlintSarif } from '../src/sarif.js'

const sarif = {
  version: '2.1.0',
  runs: [
    {
      results: [
        {
          ruleId: 'eslint(no-console)',
          level: 'error',
          message: { text: 'Unexpected console statement.' },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: 'src/a.ts' },
                region: { startLine: 3, startColumn: 1, endLine: 3, endColumn: 12 },
              },
            },
          ],
        },
        {
          ruleId: 'eslint(no-unused-vars)',
          level: 'warning',
          message: { text: 'unused' },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: 'src/a.ts' },
                region: { startLine: 6, endLine: 7 },
              },
            },
          ],
        },
        {
          ruleId: 'eslint(no-console)',
          message: { text: 'no location' },
          locations: [],
        },
        {
          level: 'error',
          message: { text: 'no rule' },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: 'src/a.ts' },
                region: { startLine: 9 },
              },
            },
          ],
        },
      ],
    },
  ],
}

describe('parseOxlintSarif', () => {
  it('maps results with locations into findings', () => {
    expect(parseOxlintSarif(sarif)).toEqual([
      {
        file: 'src/a.ts',
        startLine: 3,
        endLine: 3,
        startColumn: 1,
        endColumn: 12,
        rule: 'eslint(no-console)',
        severity: 'error',
        message: 'Unexpected console statement.',
      },
      {
        file: 'src/a.ts',
        startLine: 6,
        endLine: 7,
        rule: 'eslint(no-unused-vars)',
        severity: 'warning',
        message: 'unused',
      },
    ])
  })

  it('defaults a missing endLine to startLine', () => {
    const input = {
      runs: [
        {
          results: [
            {
              ruleId: 'r',
              message: { text: 'm' },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: 'a.ts' },
                    region: { startLine: 4 },
                  },
                },
              ],
            },
          ],
        },
      ],
    }
    expect(parseOxlintSarif(input)[0]?.endLine).toBe(4)
  })

  it('normalizes an endLine below startLine', () => {
    const input = {
      runs: [
        {
          results: [
            {
              ruleId: 'r',
              message: { text: 'm' },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: 'a.ts' },
                    region: { startLine: 5, endLine: 0 },
                  },
                },
              ],
            },
          ],
        },
      ],
    }
    expect(parseOxlintSarif(input)[0]?.endLine).toBe(5)
  })

  it('creates one finding per location', () => {
    const input = {
      runs: [
        {
          results: [
            {
              ruleId: 'r',
              message: { text: 'm' },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: 'a.ts' },
                    region: { startLine: 1 },
                  },
                },
                {
                  physicalLocation: {
                    artifactLocation: { uri: 'a.ts' },
                    region: { startLine: 2 },
                  },
                },
              ],
            },
          ],
        },
      ],
    }
    expect(parseOxlintSarif(input).map((finding) => finding.startLine)).toEqual([1, 2])
  })

  it('treats missing or unknown levels as warnings', () => {
    const input = {
      runs: [
        {
          results: [
            {
              ruleId: 'r',
              level: 'note',
              message: { text: 'm' },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: 'a.ts' },
                    region: { startLine: 1 },
                  },
                },
              ],
            },
          ],
        },
      ],
    }
    expect(parseOxlintSarif(input)[0]?.severity).toBe('warning')
  })

  it('normalizes file URIs and percent escapes', () => {
    expect(normalizeSarifUri('file:///repo/src/a.ts')).toBe('/repo/src/a.ts')
    expect(normalizeSarifUri('src/a%20b.ts')).toBe('src/a b.ts')
  })

  it('exposes the parser metadata used by the CLI', () => {
    expect(format).toBe('sarif')
    expect(defaultReportStream).toBe('stdout')
    expect(parse(JSON.stringify(sarif))).toHaveLength(2)
  })
})
