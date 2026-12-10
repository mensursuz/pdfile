/** Inclusive, 0-based page range. */
export type PageRange = { start: number; end: number }

export type RangeError = 'syntax' | 'outOfBounds' | 'reversed' | 'empty'
export type ParseResult = { ok: true; ranges: PageRange[] } | { ok: false; error: RangeError }

/** Parse user input like "1-3, 5, 8-10" (1-based) against a document of `pageCount` pages. */
export function parseRanges(input: string, pageCount: number): ParseResult {
  const parts = input.split(',').map((p) => p.trim()).filter(Boolean)
  if (parts.length === 0) return { ok: false, error: 'empty' }
  const ranges: PageRange[] = []
  for (const part of parts) {
    const m = /^(\d+)(?:\s*[-–—]\s*(\d+))?$/.exec(part)
    if (!m) return { ok: false, error: 'syntax' }
    const a = Number(m[1])
    const b = m[2] === undefined ? a : Number(m[2])
    if (a < 1 || b < 1 || a > pageCount || b > pageCount) return { ok: false, error: 'outOfBounds' }
    if (a > b) return { ok: false, error: 'reversed' }
    ranges.push({ start: a - 1, end: b - 1 })
  }
  return { ok: true, ranges }
}

export function everyN(pageCount: number, n: number): PageRange[] {
  const size = Math.max(1, Math.floor(n))
  const out: PageRange[] = []
  for (let s = 0; s < pageCount; s += size) out.push({ start: s, end: Math.min(s + size, pageCount) - 1 })
  return out
}

export function rangesToIndices(ranges: PageRange[]): number[] {
  const set = new Set<number>()
  for (const r of ranges) for (let i = r.start; i <= r.end; i++) set.add(i)
  return [...set].sort((a, b) => a - b)
}

/** Sorted 0-based indices → "1-3, 5" */
export function formatRanges(indices: number[]): string {
  const sorted = [...new Set(indices)].sort((a, b) => a - b)
  const out: string[] = []
  for (let i = 0; i < sorted.length; ) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++
    out.push(i === j ? `${sorted[i] + 1}` : `${sorted[i] + 1}-${sorted[j] + 1}`)
    i = j + 1
  }
  return out.join(', ')
}
