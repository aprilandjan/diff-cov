import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadConfig, validateConfig } from '../src/config.js'
import { DiffCovError } from '../src/errors.js'

describe('validateConfig', () => {
  it('accepts a complete config', () => {
    expect(
      validateConfig(
        {
          base: 'auto',
          scope: 'worktree',
          coverage: ['coverage/lcov.info'],
          threshold: 90,
          perFileThreshold: 80,
          allowStale: false,
          includeUntracked: true,
          advisory: true,
          report: 'coverage/diff-cov.json',
          worsenOnly: ['max-lines', 'complexity'],
        },
        'test',
      ),
    ).toEqual({
      base: 'auto',
      scope: 'worktree',
      coverage: ['coverage/lcov.info'],
      threshold: 90,
      perFileThreshold: 80,
      allowStale: false,
      includeUntracked: true,
      advisory: true,
      report: 'coverage/diff-cov.json',
      worsenOnly: ['max-lines', 'complexity'],
    })
  })

  it('accepts boolean worsenOnly', () => {
    expect(validateConfig({ worsenOnly: false }, 'test')).toEqual({ worsenOnly: false })
    expect(validateConfig({ worsenOnly: true }, 'test')).toEqual({ worsenOnly: true })
  })

  it('accepts target as a base spec', () => {
    expect(validateConfig({ base: 'target' }, 'test')).toEqual({ base: 'target' })
  })

  it('still accepts the deprecated perFile key', () => {
    expect(validateConfig({ perFile: 80 }, 'test')).toEqual({ perFile: 80 })
  })

  it('rejects unknown keys', () => {
    expect(() => validateConfig({ treshold: 90 }, 'test')).toThrow(DiffCovError)
    expect(() => validateConfig({ include: [] }, 'test')).toThrow(/unknown key/)
    expect(() => validateConfig({ missing: 'fail' }, 'test')).toThrow(/unknown key/)
  })

  it('rejects out-of-range thresholds', () => {
    expect(() => validateConfig({ threshold: 101 }, 'test')).toThrow(/between 0 and 100/)
  })

  it('rejects wrong types', () => {
    expect(() => validateConfig({ coverage: 'coverage/lcov.info' }, 'test')).toThrow(
      /array of strings/,
    )
    expect(() => validateConfig({ scope: 'all' }, 'test')).toThrow(/committed/)
    expect(() => validateConfig({ advisory: 'yes' }, 'test')).toThrow(/boolean/)
    expect(() => validateConfig({ worsenOnly: 'yes' }, 'test')).toThrow(/worsenOnly/)
    expect(() => validateConfig({ worsenOnly: [] }, 'test')).toThrow(/worsenOnly/)
    expect(() => validateConfig({ worsenOnly: [''] }, 'test')).toThrow(/worsenOnly/)
  })
})

describe('loadConfig', () => {
  it('reads package.json#diffCov', async () => {
    const root = await mkdtemp(join(tmpdir(), 'diff-cov-config-'))
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ diffCov: { base: 'stable', threshold: 85 } }),
      'utf8',
    )
    expect(await loadConfig(root)).toEqual({ base: 'stable', threshold: 85 })
  })

  it('reads diff-cov.config.mjs', async () => {
    const root = await mkdtemp(join(tmpdir(), 'diff-cov-config-'))
    await writeFile(
      join(root, 'diff-cov.config.mjs'),
      'export default { base: "auto", advisory: true }\n',
      'utf8',
    )
    expect(await loadConfig(root)).toEqual({ base: 'auto', advisory: true })
  })
})
