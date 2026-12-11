import { describe, expect, it } from 'vitest'
import { clampScale } from './render-math'

describe('clampScale', () => {
  it('keeps scale for an A4 page at 300 DPI', () => {
    expect(clampScale(595, 842, 300 / 72)).toBeCloseTo(300 / 72)
  })
  it('shrinks an A0 page at 300 DPI under canvas limits', () => {
    const s = clampScale(2384, 3370, 300 / 72)
    expect(2384 * s).toBeLessThanOrEqual(8192)
    expect(3370 * s).toBeLessThanOrEqual(8192)
    expect(2384 * s * 3370 * s).toBeLessThanOrEqual(50_000_000)
    expect(s).toBeLessThan(300 / 72)
  })
})
