import { PDFDocument, PDFDict, StandardFonts } from 'pdf-lib'

/**
 * Test PDF with `pageCount` pages; page i shows "i+1" and has size sizes[i] (default A4).
 * `encrypted` adds an /Encrypt entry to the trailer, which is how pdf-lib detects encryption.
 */
export async function makePdf(
  pageCount: number,
  opts: { encrypted?: boolean; sizes?: [number, number][] } = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < pageCount; i++) {
    const page = doc.addPage(opts.sizes?.[i] ?? [595, 842])
    page.drawText(String(i + 1), { x: 50, y: 50, size: 24, font })
  }
  if (opts.encrypted) {
    const enc = doc.context.obj({ Filter: 'Standard', V: 2, R: 3, Length: 128 }) as PDFDict
    doc.context.trailerInfo.Encrypt = doc.context.register(enc)
  }
  return doc.save({ useObjectStreams: false })
}

