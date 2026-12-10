import { diffWordsWithSpace } from 'diff'

export type Pixels = { width: number; height: number; data: Uint8ClampedArray }

/**
 * Visual diff of two equally sized RGBA images: unchanged pixels are a faded copy of `a`,
 * changed ones red (removed/changed) — `b` only adds green where `a` was blank.
 * Returns the overlay and the share of pixels that differ.
 */
export function pixelDiff(a: Pixels, b: Pixels, threshold = 48): { image: Pixels; changed: number } {
  const { width, height } = a
  const out = new Uint8ClampedArray(width * height * 4)
  let changed = 0
  for (let i = 0; i < out.length; i += 4) {
    const la = 0.299 * a.data[i] + 0.587 * a.data[i + 1] + 0.114 * a.data[i + 2]
    const lb = 0.299 * b.data[i] + 0.587 * b.data[i + 1] + 0.114 * b.data[i + 2]
    const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]))
    if (d > threshold) {
      changed++
      // Ink only in the new version → green; otherwise (removed or changed) → red.
      const added = la > 200 && lb <= 200
      out[i] = added ? 22 : 220
      out[i + 1] = added ? 163 : 38
      out[i + 2] = added ? 74 : 38
    } else {
      const f = 255 - (255 - la) * 0.25 // faded original
      out[i] = out[i + 1] = out[i + 2] = f
    }
    out[i + 3] = 255
  }
  return { image: { width, height, data: out }, changed: changed / (width * height) }
}

export type TextPart = { value: string; added?: boolean; removed?: boolean }

/** Word-level diff of two documents' text. */
export function textDiff(a: string, b: string): { parts: TextPart[]; added: number; removed: number } {
  const parts = diffWordsWithSpace(a, b).map((p) => ({ value: p.value, added: p.added || undefined, removed: p.removed || undefined }))
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length
  return {
    parts,
    added: parts.filter((p) => p.added).reduce((n, p) => n + words(p.value), 0),
    removed: parts.filter((p) => p.removed).reduce((n, p) => n + words(p.value), 0),
  }
}
