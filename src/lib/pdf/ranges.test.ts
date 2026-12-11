import { describe, expect, it } from 'vitest'
import { everyN, formatRanges, parseRanges, rangesToIndices } from './ranges'

describe('parseRanges', () => {
  it('parses mixed ranges and single pages (1-based in, 0-based out)', () => {
    expect(parseRanges('1-3, 5', 10)).toEqual({ ok: true, ranges: [{ start: 0, end: 2 }, { start: 4, end: 4 }] })
  })
  it('tolerates extra whitespace, trailing commas and en-dashes', () => {
    expect(parseRanges(' 2 – 4 ,, 7 ,', 10)).toEqual({ ok: true, ranges: [{ start: 1, end: 3 }, { start: 6, end: 6 }] })
  })
  it('rejects reversed ranges', () => {
    expect(parseRanges('5-3', 10)).toEqual({ ok: false, error: 'reversed' })
  })
  it('rejects page 0 and pages past the end', () => {
    expect(parseRanges('0', 10)).toEqual({ ok: false, error: 'outOfBounds' })
    expect(parseRanges('11', 10)).toEqual({ ok: false, error: 'outOfBounds' })
    expect(parseRanges('3-11', 10)).toEqual({ ok: false, error: 'outOfBounds' })
  })
  it('rejects garbage', () => {
    expect(parseRanges('abc', 10)).toEqual({ ok: false, error: 'syntax' })
    expect(parseRanges('1-2-3', 10)).toEqual({ ok: false, error: 'syntax' })
    expect(parseRanges('-3', 10)).toEqual({ ok: false, error: 'syntax' })
  })
  it('rejects empty input', () => {
    expect(parseRanges('  ', 10)).toEqual({ ok: false, error: 'empty' })
  })
})

describe('everyN', () => {
  it('chunks pages, last chunk shorter', () => {
    expect(everyN(7, 3)).toEqual([{ start: 0, end: 2 }, { start: 3, end: 5 }, { start: 6, end: 6 }])
  })
  it('n=1 gives one range per page', () => {
    expect(everyN(3, 1)).toHaveLength(3)
  })
  it('treats n < 1 as 1', () => {
    expect(everyN(2, 0)).toHaveLength(2)
  })
})

describe('rangesToIndices / formatRanges', () => {
  it('expands ranges to sorted unique indices', () => {
    expect(rangesToIndices([{ start: 3, end: 4 }, { start: 0, end: 1 }, { start: 1, end: 1 }])).toEqual([0, 1, 3, 4])
  })
  it('formats indices back to compact 1-based text', () => {
    expect(formatRanges([0, 1, 2, 4, 7, 8])).toBe('1-3, 5, 8-9')
    expect(formatRanges([])).toBe('')
  })
})
