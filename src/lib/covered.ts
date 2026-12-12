import type { LoadedPdf } from './files'
import type { VisualRect } from './pdf/geometry'
import type { Progress } from '@/hooks/useJob'
import { renderPageCanvas } from './render'
import { pageSize } from './pdfjs'
import { textRuns, type TextHit } from './text/search'

export type Cover = 'dark' | 'light'
export type CoveredText = TextHit & { cover: Cover }

/**
 * Is this patch of rendered pixels (RGBA) one flat colour? Visible text always leaves glyph
 * edges; a box drawn on top leaves none. Returns the cover colour, or null when text shows.
 */
export function coverOf(rgba: Uint8ClampedArray): Cover | null {
  const n = rgba.length / 4
  if (n < 4) return null
  let sum = 0, sq = 0
  for (let i = 0; i < rgba.length; i += 4) {
    const l = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]
    sum += l; sq += l * l
  }
  const mean = sum / n
  const sd = Math.sqrt(Math.max(0, sq / n - mean * mean))
  return sd < 6 ? (mean < 128 ? 'dark' : 'light') : null
}

const SCALE = 2 // render at 144 dpi: enough to see the edges of small glyphs

/**
 * Find text that is in the file but not visible: covered by a box, an image or an
 * annotation (a "redaction" that only hides), or drawn in the background colour.
 */
export async function findCoveredText(pdf: LoadedPdf, progress?: Progress, signal?: AbortSignal): Promise<CoveredText[]> {
  const runs = await textRuns(pdf)
  const out: CoveredText[] = []
  const pages = [...new Set(runs.map((r) => r.page))]
  for (let k = 0; k < pages.length; k++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const index = pages[k]
    const size = await pageSize(pdf.id, pdf.bytes, index)
    const { canvas } = await renderPageCanvas(pdf, index, 72 * SCALE)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const sx = canvas.width / size.width, sy = canvas.height / size.height
    for (const run of runs.filter((r) => r.page === index)) {
      // The middle band of the run's box, where glyphs are (the box is padded for redaction).
      const x = Math.max(0, Math.round((run.rect.x + 1) * sx)), y = Math.max(0, Math.round((run.rect.y + run.rect.h * 0.3) * sy))
      const w = Math.min(canvas.width - x, Math.round((run.rect.w - 2) * sx)), h = Math.min(canvas.height - y, Math.round(run.rect.h * 0.45 * sy))
      if (w < 2 || h < 2) continue
      const cover = coverOf(ctx.getImageData(x, y, w, h).data)
      if (cover) out.push({ ...run, cover })
    }
    canvas.width = canvas.height = 0
    progress?.((k + 1) / pages.length)
  }
  return out
}

export const rectsOf = (hits: CoveredText[], page: number): VisualRect[] => hits.filter((h) => h.page === page).map((h) => h.rect)
