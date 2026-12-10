import type { LoadedPdf } from '@/lib/files'
import { openDoc } from '@/lib/pdfjs'
import type { VisualRect } from '@/lib/pdf/geometry'
import type { Progress } from '@/hooks/useJob'

export type TextHit = { page: number; rect: VisualRect; text: string }

const fold = (s: string) => s.toLocaleLowerCase('az')

/**
 * Find every occurrence of `query` (case-insensitive) and return its box in visual page
 * space (top-left origin). A match inside a text run is located proportionally to its
 * characters, which is close enough for redaction boxes (they are padded).
 */
export async function findText(pdf: LoadedPdf, query: string, progress?: Progress): Promise<TextHit[]> {
  const q = fold(query.trim())
  if (!q) return []
  const doc = await openDoc(pdf.id, pdf.bytes)
  const hits: TextHit[] = []
  for (let i = 0; i < doc.numPages; i++) {
    const page = await doc.getPage(i + 1)
    const vp = page.getViewport({ scale: 1 })
    const tc = await page.getTextContent()
    for (const raw of tc.items) {
      const it = raw as { str?: string; transform: number[]; width: number; height: number }
      if (!it.str) continue
      const s = fold(it.str)
      const [a, b, , , e, f] = it.transform
      const len = Math.hypot(a, b) || 1
      const ux = a / len, uy = b / len // text direction
      const size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10
      for (let at = s.indexOf(q); at !== -1; at = s.indexOf(q, at + q.length)) {
        const t0 = (at / s.length) * it.width, t1 = ((at + q.length) / s.length) * it.width
        // Corners of the run segment, from a bit below the baseline to the ascent.
        const corners = [[t0, -0.25 * size], [t1, -0.25 * size], [t0, 0.95 * size], [t1, 0.95 * size]].map(([u, v]) =>
          vp.convertToViewportPoint(e + u * ux - v * uy, f + u * uy + v * ux))
        const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1])
        const x = Math.min(...xs) - 1, y = Math.min(...ys) - 1
        hits.push({ page: i, text: it.str.slice(at, at + q.length), rect: { x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1 } })
      }
    }
    page.cleanup()
    progress?.((i + 1) / doc.numPages)
  }
  return hits
}
