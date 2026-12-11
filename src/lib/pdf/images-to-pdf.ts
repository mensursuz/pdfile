import { PDFDocument } from 'pdf-lib'
import { MARGINS, fitRect, pageFor, type MarginOpt, type OrientationOpt, type PageSizeOpt } from '@/lib/image/layout'

export type PdfImage = { bytes: Uint8Array; kind: 'jpg' | 'png'; width: number; height: number }
export type ImagePdfOptions = { size: PageSizeOpt; orientation: OrientationOpt; margin: MarginOpt }

export async function imagesToPdf(images: PdfImage[], opts: ImagePdfOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (const img of images) {
    const embedded = img.kind === 'jpg' ? await doc.embedJpg(img.bytes) : await doc.embedPng(img.bytes)
    const [pw, ph] = pageFor(img.width, img.height, opts.size, opts.orientation, opts.margin)
    const page = doc.addPage([pw, ph])
    page.drawImage(embedded, fitRect(img.width, img.height, pw, ph, MARGINS[opts.margin]))
  }
  return doc.save()
}
