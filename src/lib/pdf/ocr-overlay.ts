import { PDFDocument, degrees } from 'pdf-lib'
import { loadPdf } from './load'
import { toUser, visualSize } from './geometry'

export type TextLayer = { index: number; pdf: Uint8Array }

/**
 * Lay OCR text pages (invisible text, one page each, in the page's visual orientation)
 * over the matching pages so the PDF becomes searchable. The page content is untouched.
 */
export async function overlayTextLayers(bytes: Uint8Array, layers: TextLayer[]): Promise<Uint8Array> {
  const doc = await loadPdf(bytes)
  const pages = doc.getPages()
  for (const { index, pdf } of layers) {
    const page = pages[index]
    if (!page) continue
    const src = await PDFDocument.load(pdf)
    const [embedded] = await doc.embedPdf(src, [0])
    const box = page.getCropBox()
    const rot = page.getRotation().angle
    const vis = visualSize(box, rot)
    const o = toUser(box, rot, 0, 0)
    page.drawPage(embedded, {
      x: o.x, y: o.y, rotate: degrees(o.angle),
      xScale: vis.width / embedded.width, yScale: vis.height / embedded.height,
    })
  }
  return doc.save()
}
