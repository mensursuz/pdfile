import type { LoadedPdf } from '@/lib/files'
import { openDoc } from '@/lib/pdfjs'
import type { VisualRect } from '@/lib/pdf/geometry'
import type { Progress } from '@/hooks/useJob'
import { findPatterns, type PatternKind, type Span } from './patterns'

export type TextHit = { page: number; rect: VisualRect; text: string; kind?: PatternKind }

const fold = (s: string) => s.toLocaleLowerCase('az')

/**
 * Find every occurrence of `query` (case-insensitive) and return its box in visual page
 * space (top-left origin). A match inside a text run is located proportionally to its
 * characters, which is close enough for redaction boxes (they are padded).
 */
export async function findText(pdf: LoadedPdf, query: string, progress?: Progress): Promise<TextHit[]> {
  const q = fold(query.trim())
  if (!q) return []
  return scan(pdf, (str) => {
    const s = fold(str), out: { span: Span }[] = []
    for (let at = s.indexOf(q); at !== -1; at = s.indexOf(q, at + q.length)) out.push({ span: [at, at + q.length] })
    return out
  }, progress)
}

/**
 * Find e-mails, phone numbers, card numbers, FİN codes and IBANs.
 * shortcut: matches within one text run, so a number split across runs is missed; join lines if users report misses.
 */
export const findSensitive = (pdf: LoadedPdf, kinds: PatternKind[], progress?: Progress) =>
  kinds.length ? scan(pdf, (str) => findPatterns(str, kinds), progress) : Promise.resolve([])

/** Every non-blank text run with its box. */
export const textRuns = (pdf: LoadedPdf, progress?: Progress) =>
  scan(pdf, (str) => (str.trim() ? [{ span: [0, str.length] }] : []), progress)

async function scan(pdf: LoadedPdf, match: (str: string) => { span: Span; kind?: PatternKind }[], progress?: Progress): Promise<TextHit[]> {
  const doc = await openDoc(pdf.id, pdf.bytes)
  const hits: TextHit[] = []
  for (let i = 0; i < doc.numPages; i++) {
    const page = await doc.getPage(i + 1)
    const vp = page.getViewport({ scale: 1 })
    const tc = await page.getTextContent()
    for (const raw of tc.items) {
      const it = raw as { str?: string; transform: number[]; width: number; height: number }
      if (!it.str) continue
      const n = it.str.length
      const [a, b, , , e, f] = it.transform
      const len = Math.hypot(a, b) || 1
      const ux = a / len, uy = b / len // text direction
      const size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10
      for (const { span: [from, to], kind } of match(it.str)) {
        const t0 = (from / n) * it.width, t1 = (to / n) * it.width
        // Corners of the run segment, from a bit below the baseline to the ascent.
        const corners = [[t0, -0.25 * size], [t1, -0.25 * size], [t0, 0.95 * size], [t1, 0.95 * size]].map(([u, v]) =>
          vp.convertToViewportPoint(e + u * ux - v * uy, f + u * uy + v * ux))
        const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1])
        const x = Math.min(...xs) - 1, y = Math.min(...ys) - 1
        hits.push({ page: i, kind, text: it.str.slice(from, to), rect: { x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1 } })
      }
    }
    page.cleanup()
    progress?.((i + 1) / doc.numPages)
  }
  return hits
}
