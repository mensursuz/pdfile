import { describe, expect, it } from 'vitest'
import { coverOf } from './covered'

const patch = (w: number, h: number, px: (x: number, y: number) => number) => {
  const a = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = px(x, y), i = (y * w + x) * 4; a[i] = a[i + 1] = a[i + 2] = v; a[i + 3] = 255 }
  return a
}

describe('coverOf', () => {
  it('sees a black box', () => expect(coverOf(patch(40, 10, () => 2))).toBe('dark'))
  it('sees a white-out', () => expect(coverOf(patch(40, 10, () => 253))).toBe('light'))
  it('sees visible text (glyph strokes on paper)', () => expect(coverOf(patch(40, 10, (x) => (x % 5 === 0 ? 20 : 250)))).toBeNull())
  it('ignores JPEG-like noise on a box', () => expect(coverOf(patch(40, 10, (x, y) => 5 + ((x * 7 + y * 3) % 6)))).toBe('dark'))
  it('needs a few pixels', () => expect(coverOf(patch(1, 1, () => 0))).toBeNull())
})
