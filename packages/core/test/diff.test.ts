import { describe, expect, it } from 'vitest'
import { mapHeadSpanToBase, parseDiff } from '../src/diff.js'

describe('parseDiff', () => {
  it('collects added lines and hunks from multiple hunks', () => {
    const patch = [
      'diff --git a/src/a.ts b/src/a.ts',
      'index 1111111..2222222 100644',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,0 +2,2 @@',
      '+const a = 1',
      '+const b = 2',
      '@@ -10 +12 @@',
      '-old',
      '+new',
      '',
    ].join('\n')

    const [file] = parseDiff(patch)
    expect(file?.path).toBe('src/a.ts')
    expect(file?.status).toBe('modified')
    expect([...(file?.added ?? [])]).toEqual([2, 3, 12])
    expect(file?.hunks).toEqual([
      { oldStart: 1, oldCount: 0, newStart: 2, newCount: 2 },
      { oldStart: 10, oldCount: 1, newStart: 12, newCount: 1 },
    ])
  })

  it('handles a new file', () => {
    const patch = [
      'diff --git a/src/new.ts b/src/new.ts',
      'new file mode 100644',
      'index 0000000..1111111',
      '--- /dev/null',
      '+++ b/src/new.ts',
      '@@ -0,0 +1,3 @@',
      '+a',
      '+b',
      '+c',
      '',
    ].join('\n')

    const [file] = parseDiff(patch)
    expect(file?.path).toBe('src/new.ts')
    expect(file?.status).toBe('added')
    expect([...(file?.added ?? [])]).toEqual([1, 2, 3])
  })

  it('handles a rename', () => {
    const patch = [
      'diff --git a/src/old.ts b/src/new.ts',
      'similarity index 90%',
      'rename from src/old.ts',
      'rename to src/new.ts',
      'index 1111111..2222222 100644',
      '--- a/src/old.ts',
      '+++ b/src/new.ts',
      '@@ -1,1 +1,1 @@',
      '-a',
      '+b',
      '',
    ].join('\n')

    const [file] = parseDiff(patch)
    expect(file?.path).toBe('src/new.ts')
    expect(file?.oldPath).toBe('src/old.ts')
    expect(file?.status).toBe('renamed')
    expect([...(file?.added ?? [])]).toEqual([1])
  })

  it('skips deleted and binary files', () => {
    const patch = [
      'diff --git a/src/gone.ts b/src/gone.ts',
      'deleted file mode 100644',
      '--- a/src/gone.ts',
      '+++ /dev/null',
      '@@ -1,2 +0,0 @@',
      '-a',
      '-b',
      'diff --git a/logo.png b/logo.png',
      'index 1111111..2222222 100644',
      'Binary files a/logo.png and b/logo.png differ',
      '',
    ].join('\n')

    expect(parseDiff(patch)).toEqual([])
  })

  it('keeps paths with spaces', () => {
    const patch = [
      'diff --git a/src/a b.ts b/src/a b.ts',
      '--- a/src/a b.ts\t',
      '+++ b/src/a b.ts\t',
      '@@ -1,0 +1,1 @@',
      '+x',
      '',
    ].join('\n')

    const [file] = parseDiff(patch)
    expect(file?.path).toBe('src/a b.ts')
  })
})

describe('mapHeadSpanToBase', () => {
  it('returns the original span when there are no hunks', () => {
    expect(mapHeadSpanToBase(10, 25, [])).toEqual({ startLine: 10, endLine: 25 })
  })

  it('shifts a span back after lines were inserted above it', () => {
    const hunks = [{ oldStart: 1, oldCount: 0, newStart: 2, newCount: 5 }]
    expect(mapHeadSpanToBase(15, 40, hunks)).toEqual({ startLine: 10, endLine: 35 })
  })

  it('shifts a span back after lines were deleted above it', () => {
    const hunks = [{ oldStart: 2, oldCount: 4, newStart: 1, newCount: 0 }]
    expect(mapHeadSpanToBase(6, 20, hunks)).toEqual({ startLine: 10, endLine: 24 })
  })

  it('handles multiple insertions and deletions inside and above a function', () => {
    const hunks = [
      { oldStart: 0, oldCount: 0, newStart: 1, newCount: 3 },
      { oldStart: 15, oldCount: 0, newStart: 19, newCount: 2 },
      { oldStart: 22, oldCount: 1, newStart: 26, newCount: 0 },
    ]
    // Head function 13..34 was originally base 10..30 (net +3 above, +2 -1 inside).
    expect(mapHeadSpanToBase(13, 34, hunks)).toEqual({ startLine: 10, endLine: 30 })
  })

  it('maps lines inside a replacement hunk to the replaced base range', () => {
    const hunks = [{ oldStart: 10, oldCount: 2, newStart: 10, newCount: 5 }]
    expect(mapHeadSpanToBase(10, 10, hunks)).toEqual({ startLine: 10, endLine: 11 })
    expect(mapHeadSpanToBase(11, 14, hunks)).toEqual({ startLine: 10, endLine: 11 })
    expect(mapHeadSpanToBase(15, 20, hunks)).toEqual({ startLine: 12, endLine: 17 })
  })

  it('maps pure insertions after a base line to the insertion point', () => {
    const hunks = [{ oldStart: 20, oldCount: 0, newStart: 21, newCount: 10 }]
    expect(mapHeadSpanToBase(22, 29, hunks)).toEqual({ startLine: 21, endLine: 21 })
    expect(mapHeadSpanToBase(31, 40, hunks)).toEqual({ startLine: 21, endLine: 30 })
  })

  it('normalizes unsorted hunks and inverted spans', () => {
    const hunks = [
      { oldStart: 20, oldCount: 0, newStart: 24, newCount: 2 },
      { oldStart: 0, oldCount: 0, newStart: 1, newCount: 3 },
    ]
    expect(mapHeadSpanToBase(35, 10, hunks)).toEqual({ startLine: 7, endLine: 30 })
  })
})
