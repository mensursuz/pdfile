import { describe, expect, it } from 'vitest'
import { pixelDiff, textDiff } from './compare'

const img = (w: number, h: number, ink: [number, number][]) => {
  const data = new Uint8ClampedArray(w * h * 4).fill(255)
  for (const [x, y] of ink) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3)
  return { width: w, height: h, data }
}

describe('pixelDiff', () => {
  it('marks removed ink red, added ink green and counts changes', () => {
    const a = img(4, 1, [[0, 0], [1, 0]])
    const b = img(4, 1, [[1, 0], [2, 0]])
    const { image, changed } = pixelDiff(a, b)
    expect(changed).toBe(0.5)
    expect(Array.from(image.data.slice(0, 3))).toEqual([220, 38, 38]) // removed
    expect(Array.from(image.data.slice(8, 11))).toEqual([22, 163, 74]) // added
    expect(image.data[4]).toBeLessThan(255) // unchanged ink stays (faded)
    expect(image.data[12]).toBe(255)
  })
  it('identical images have no changes', () => {
    expect(pixelDiff(img(3, 3, [[1, 1]]), img(3, 3, [[1, 1]])).changed).toBe(0)
  })
})

describe('textDiff', () => {
  it('finds changed words', () => {
    const d = textDiff('Müqavilə 2025 il imzalanıb', 'Müqavilə 2026 il imzalanıb tam')
    expect(d.removed).toBe(1)
    expect(d.added).toBe(2)
    expect(d.parts.filter((p) => p.removed).map((p) => p.value.trim())).toEqual(['2025'])
  })
})
