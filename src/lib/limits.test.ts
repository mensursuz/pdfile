import { describe, expect, it } from 'vitest'
import { sizeWarning } from './limits'

const MB = 1024 * 1024

describe('sizeWarning', () => {
  it('desktop: up to 100 MB and 500 pages is fine', () => {
    expect(sizeWarning(100 * MB, 500, false)).toBeNull()
  })
  it('desktop: one byte or one page more warns', () => {
    expect(sizeWarning(100 * MB + 1, 1, false)).toBe('large')
    expect(sizeWarning(1, 501, false)).toBe('large')
  })
  it('mobile: 30 MB / 150 pages', () => {
    expect(sizeWarning(30 * MB, 150, true)).toBeNull()
    expect(sizeWarning(30 * MB + 1, 1, true)).toBe('large')
    expect(sizeWarning(1, 151, true)).toBe('large')
  })
})
