import { describe, expect, it } from 'vitest'
import { alignPages, imageSimilarity, pageWords, pixelDiff, textDiff, wordSimilarity } from './compare'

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

describe('alignPages', () => {
  const texts = (pages: string[]) => pages.map(pageWords)
  const align = (a: string[], b: string[]) => {
    const [wa, wb] = [texts(a), texts(b)]
    return alignPages(a.length, b.length, (i, j) => wordSimilarity(wa[i], wb[j]) ?? 0)
  }
  const A = ['alma armud heyva', 'Bakı Gəncə Şəki', 'qırmızı yaşıl mavi', 'bir iki üç dörd']

  it('pairs identical documents page by page', () => {
    expect(align(A, A)).toEqual([{ a: 0, b: 0 }, { a: 1, b: 1 }, { a: 2, b: 2 }, { a: 3, b: 3 }])
  })
  it('detects a page inserted in the middle without shifting the rest', () => {
    const B = [A[0], 'tamamilə yeni səhifə burada', A[1], A[2], A[3]]
    expect(align(A, B)).toEqual([{ a: 0, b: 0 }, { b: 1 }, { a: 1, b: 2 }, { a: 2, b: 3 }, { a: 3, b: 4 }])
  })
  it('detects a removed page', () => {
    const B = [A[0], A[2], A[3]]
    expect(align(A, B)).toEqual([{ a: 0, b: 0 }, { a: 1 }, { a: 2, b: 1 }, { a: 3, b: 2 }])
  })
  it('still pairs a page whose text changed a little', () => {
    const B = [A[0], 'Bakı Gəncə Şəki Quba', A[2], A[3]]
    expect(align(A, B)).toEqual([{ a: 0, b: 0 }, { a: 1, b: 1 }, { a: 2, b: 2 }, { a: 3, b: 3 }])
  })
  it('handles empty documents', () => {
    expect(alignPages(0, 2, () => 0)).toEqual([{ b: 0 }, { b: 1 }])
  })
})

describe('similarity', () => {
  it('word similarity ignores case and punctuation; empty pages are unknown', () => {
    expect(wordSimilarity(pageWords('Salam, Dünya!'), pageWords('salam dünya'))).toBe(1)
    expect(wordSimilarity(pageWords(''), pageWords(''))).toBeNull()
  })
  it('image similarity is 1 for equal fingerprints and 0 for opposite', () => {
    expect(imageSimilarity(new Uint8Array([0, 255]), new Uint8Array([0, 255]))).toBe(1)
    expect(imageSimilarity(new Uint8Array([0, 0]), new Uint8Array([255, 255]))).toBe(0)
  })
})
