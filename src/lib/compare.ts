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

/** Words of a page's text, for page similarity. */
export const pageWords = (text: string): Set<string> =>
  new Set(text.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 || /\p{N}/u.test(w)))

/** Dice similarity of two word sets (0..1). Two empty sets are unknown: null. */
export function wordSimilarity(a: Set<string>, b: Set<string>): number | null {
  if (!a.size && !b.size) return null
  let common = 0
  const [small, big] = a.size < b.size ? [a, b] : [b, a]
  for (const w of small) if (big.has(w)) common++
  return (2 * common) / (a.size + b.size)
}

/** Similarity (0..1) of two small grayscale fingerprints of equal length. */
export function imageSimilarity(a: Uint8Array, b: Uint8Array): number {
  let d = 0
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i])
  return 1 - d / (255 * a.length)
}

export type PagePair = { a?: number; b?: number }

/**
 * Pair pages of two documents by content, so an inserted or removed page shifts nothing.
 * Global alignment (Needleman–Wunsch) on `sim(i, j)`: pages pair when their similarity
 * beats `minSim`; otherwise they show as removed (only `a`) / added (only `b`).
 */
export function alignPages(n: number, m: number, sim: (i: number, j: number) => number, minSim = 0.35): PagePair[] {
  // score[i][j]: best total for a[i..], b[j..]; a pair earns sim - minSim, a gap 0.
  const W = m + 1
  const score = new Float64Array((n + 1) * W)
  const move = new Uint8Array((n + 1) * W) // 0 pair, 1 skip a, 2 skip b
  for (let i = n; i >= 0; i--) {
    for (let j = m; j >= 0; j--) {
      if (i === n && j === m) continue
      let best = -Infinity, mv = 0
      if (i < n && j < m) { best = sim(i, j) - minSim + score[(i + 1) * W + j + 1]; mv = 0 }
      // Prefer pairing on ties, then removing before adding.
      if (i < n && score[(i + 1) * W + j] > best) { best = score[(i + 1) * W + j]; mv = 1 }
      if (j < m && score[i * W + j + 1] > best) { best = score[i * W + j + 1]; mv = 2 }
      score[i * W + j] = best
      move[i * W + j] = mv
    }
  }
  const out: PagePair[] = []
  let i = 0, j = 0
  while (i < n || j < m) {
    const mv = i === n ? 2 : j === m ? 1 : move[i * W + j]
    if (mv === 0) out.push({ a: i++, b: j++ })
    else if (mv === 1) out.push({ a: i++ })
    else out.push({ b: j++ })
  }
  return out
}
