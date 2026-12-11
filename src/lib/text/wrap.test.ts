import { describe, expect, it } from 'vitest'
import { wrapText } from './wrap'

const m = (s: string) => s.length // 1 unit per character

describe('wrapText', () => {
  it('breaks at spaces within the width', () => {
    expect(wrapText('salam dünya necəsən', 11, m)).toEqual(['salam dünya', 'necəsən'])
  })
  it('keeps explicit newlines and empty lines', () => {
    expect(wrapText('a b\n\nc', 10, m)).toEqual(['a b', '', 'c'])
  })
  it('splits words longer than a line', () => {
    expect(wrapText('abcdefghij xy', 4, m)).toEqual(['abcd', 'efgh', 'ij', 'xy'])
  })
  it('does not start a wrapped line with spaces', () => {
    expect(wrapText('aaaa    bbbb', 5, m)).toEqual(['aaaa', 'bbbb'])
  })
  it('returns the text unchanged when it fits', () => {
    expect(wrapText('qısa', 100, m)).toEqual(['qısa'])
  })
})
