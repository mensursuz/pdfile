import { openDoc } from './pdfjs'
import { renderPageCanvas } from './render'
import type { LoadedPdf } from './files'
import type { LayerWord, RasterPage } from './pdf/raster-pdf'

type Item = { str: string; transform: number[]; width: number; height: number }

/** A page as a JPEG picture plus its text runs (for an invisible text layer), in the page's visual orientation. */
export async function rasterizePage(pdf: LoadedPdf, index: number, dpi: number, quality = 0.85): Promise<RasterPage> {
  const doc = await openDoc(pdf.id, pdf.bytes)
  const page = await doc.getPage(index + 1)
  const vp = page.getViewport({ scale: 1 })
  const words: LayerWord[] = []
  try {
    const tc = await page.getTextContent()
    for (const it of tc.items as Item[]) {
      if (!('str' in it) || !it.str.trim()) continue
      const [a, b, , , e, f] = it.transform
      const len = Math.hypot(a, b) || 1
      const [ox, oy] = vp.convertToViewportPoint(e, f)
      const [dx, dy] = vp.convertToViewportPoint(e + a / len, f + b / len)
      words.push({
        str: it.str, x: ox, y: vp.height - oy, width: it.width,
        size: it.height || len, angle: (Math.atan2(-(dy - oy), dx - ox) * 180) / Math.PI,
      })
    }
  } catch { /* no text layer: picture only */ }
  const { canvas } = await renderPageCanvas(pdf, index, dpi)
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((bl) => (bl ? res(bl) : rej(new Error('encode failed'))), 'image/jpeg', quality))
  canvas.width = canvas.height = 0
  page.cleanup()
  return { jpg: new Uint8Array(await blob.arrayBuffer()), width: vp.width, height: vp.height, words }
}
