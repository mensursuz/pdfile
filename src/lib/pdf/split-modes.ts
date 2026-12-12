import { PDFDocument } from 'pdf-lib'
import { loadPdf } from './load'
import { marginsToUser, visualSize } from './geometry'
import type { PageRange } from './ranges'

/** A bookmark that starts a section: title and 0-based page. */
export type SectionStart = { title: string; page: number }

/** Split points from bookmarks → ranges with names. Pages before the first bookmark join the first part. */
export function bookmarkRanges(starts: SectionStart[], pageCount: number): { ranges: PageRange[]; names: string[] } {
  const sorted = [...starts]
    .filter((s) => s.page >= 0 && s.page < pageCount)
    .sort((a, b) => a.page - b.page)
  // Several bookmarks on one page: keep the first title.
  const uniq: SectionStart[] = []
  for (const s of sorted) if (!uniq.length || uniq[uniq.length - 1].page !== s.page) uniq.push(s)
  if (!uniq.length) return { ranges: [], names: [] }
  uniq[0] = { ...uniq[0], page: 0 }
  const ranges = uniq.map((s, i) => ({ start: s.page, end: (i + 1 < uniq.length ? uniq[i + 1].page : pageCount) - 1 }))
  return { ranges, names: uniq.map((s) => s.title) }
}

/** Make a bookmark title safe as a file name. */
export function safeFileName(title: string, fallback: string): string {
  const s = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '')
  return s || fallback
}

/** Pages on which the text was found start a new part; pages before the first hit form part one. */
export function textSplitRanges(hits: boolean[]): PageRange[] {
  const n = hits.length
  if (!n) return []
  const starts = [0]
  hits.forEach((h, i) => { if (h && i > 0) starts.push(i) })
  return starts.map((s, i) => ({ start: s, end: (i + 1 < starts.length ? starts[i + 1] : n) - 1 }))
}

/** Normalise text for searching: case-insensitive; I, İ, ı and i all match, whitespace collapsed. */
export const normText = (s: string) => s.toLocaleLowerCase('az').replace(/ı/g, 'i').replace(/\s+/g, ' ')

async function subset(src: PDFDocument, start: number, end: number): Promise<Uint8Array> {
  const out = await PDFDocument.create()
  const pages = await out.copyPages(src, Array.from({ length: end - start + 1 }, (_, i) => start + i))
  pages.forEach((p) => out.addPage(p))
  return out.save()
}

export type SizePart = { range: PageRange; data: Uint8Array; tooBig: boolean }

/**
 * Split into consecutive parts each smaller than `maxBytes`. For every part the longest
 * fitting run is found by doubling then bisecting, so only O(log n) saves per part.
 * A single page bigger than the limit becomes its own part, marked `tooBig`.
 */
export async function splitBySize(bytes: Uint8Array, maxBytes: number, progress?: (f: number) => void): Promise<SizePart[]> {
  const src = await loadPdf(bytes)
  const n = src.getPageCount()
  const parts: SizePart[] = []
  let start = 0
  while (start < n) {
    const cache = new Map<number, Uint8Array>()
    const fits = async (end: number) => {
      let d = cache.get(end)
      if (!d) { d = await subset(src, start, end); cache.set(end, d) }
      return d.byteLength <= maxBytes
    }
    let good = -1
    let bad = n
    // Doubling: 1, 2, 4, … pages (capped at the last page).
    let len = 1
    let probe = start
    for (;;) {
      if (await fits(probe)) {
        good = probe
        if (probe === n - 1) break
        len *= 2
        probe = Math.min(n - 1, start + len - 1)
      } else { bad = probe; break }
    }
    // Bisect between good and bad.
    while (good >= 0 && bad - good > 1) {
      const mid = (good + bad) >> 1
      if (await fits(mid)) good = mid
      else bad = mid
    }
    if (good < 0) {
      parts.push({ range: { start, end: start }, data: cache.get(start)!, tooBig: true })
      start += 1
    } else {
      parts.push({ range: { start, end: good }, data: cache.get(good)!, tooBig: false })
      start = good + 1
    }
    progress?.(start / n)
  }
  return parts
}

/**
 * Cut every page in two (book scans): `vertical` gives a left and a right half,
 * `horizontal` a top and a bottom half. `rtl` puts the right half first.
 * Works on what the reader sees, so rotated pages are cut correctly.
 */
export async function splitHalves(bytes: Uint8Array, o: { direction: 'vertical' | 'horizontal'; rtl?: boolean; pages?: number[] }): Promise<Uint8Array> {
  const src = await loadPdf(bytes)
  const out = await PDFDocument.create()
  const n = src.getPageCount()
  const only = o.pages ? new Set(o.pages) : undefined
  const order: number[] = []
  for (let i = 0; i < n; i++) order.push(i, ...(only && !only.has(i) ? [] : [i]))
  const copies = await out.copyPages(src, order)
  let k = 0
  for (let i = 0; i < n; i++) {
    const cut = !only || only.has(i)
    if (!cut) { out.addPage(copies[k++]); continue }
    const a = copies[k++]
    const b = copies[k++]
    const box = a.getCropBox()
    const rot = a.getRotation().angle
    const { width: vw, height: vh } = visualSize(box, rot)
    const halves = o.direction === 'vertical'
      ? [{ top: 0, bottom: 0, left: 0, right: vw / 2 }, { top: 0, bottom: 0, left: vw / 2, right: 0 }]
      : [{ top: 0, bottom: vh / 2, left: 0, right: 0 }, { top: vh / 2, bottom: 0, left: 0, right: 0 }]
    if (o.rtl && o.direction === 'vertical') halves.reverse()
    ;[a, b].forEach((p, j) => {
      const m = marginsToUser(halves[j], rot)
      const w = box.width - m.left - m.right
      const h = box.height - m.top - m.bottom
      p.setCropBox(box.x + m.left, box.y + m.bottom, w, h)
      p.setMediaBox(box.x + m.left, box.y + m.bottom, w, h)
      out.addPage(p)
    })
  }
  return out.save()
}
