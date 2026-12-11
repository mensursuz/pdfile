import type { LoadedPdf } from './files'
import type { VisualRect } from './pdf/geometry'
import type { FlatPage } from './pdf/redact'
import { renderPageCanvas } from './render'
import { pageSize } from './pdfjs'

export const FLATTEN_DPI = 200

/** Render a page, paint the boxes over it, and return it as a JPEG ready to replace the page. */
export async function flattenPage(pdf: LoadedPdf, index: number, rects: VisualRect[], color = '#000'): Promise<FlatPage> {
  const size = await pageSize(pdf.id, pdf.bytes, index)
  const { canvas } = await renderPageCanvas(pdf, index, FLATTEN_DPI)
  const ctx = canvas.getContext('2d')!
  const sx = canvas.width / size.width, sy = canvas.height / size.height
  ctx.fillStyle = color
  // Round outwards so no anti-aliased sliver of the original survives at the edges.
  for (const r of rects) {
    const x0 = Math.floor(r.x * sx), y0 = Math.floor(r.y * sy)
    ctx.fillRect(x0, y0, Math.ceil((r.x + r.w) * sx) - x0, Math.ceil((r.y + r.h) * sy) - y0)
  }
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', 0.92))
  canvas.width = canvas.height = 0
  return { index, jpg: new Uint8Array(await blob.arrayBuffer()), width: size.width, height: size.height }
}
