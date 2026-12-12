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


/** PDF whose pages show the given texts, with top-level bookmarks [title, 0-based page]. */
export async function makePdfWithOutline(texts: string[], bookmarks: [string, number][]): Promise<Uint8Array> {
  const { PDFName, PDFString, PDFHexString } = await import('pdf-lib')
  void PDFString
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  texts.forEach((t) => doc.addPage([400, 500]).drawText(t, { x: 40, y: 400, size: 18, font }))
  if (bookmarks.length) {
    const ctx = doc.context
    const outlinesRef = ctx.nextRef()
    const refs = bookmarks.map(() => ctx.nextRef())
    bookmarks.forEach(([title, page], i) => {
      const d: Record<string, unknown> = {
        Title: PDFHexString.fromText(title),
        Parent: outlinesRef,
        Dest: [doc.getPage(page).ref, 'XYZ', null, null, null],
      }
      if (i > 0) d.Prev = refs[i - 1]
      if (i < refs.length - 1) d.Next = refs[i + 1]
      ctx.assign(refs[i], ctx.obj(d as never))
    })
    ctx.assign(outlinesRef, ctx.obj({ Type: 'Outlines', First: refs[0], Last: refs[refs.length - 1], Count: refs.length }))
    doc.catalog.set(PDFName.of('Outlines'), outlinesRef)
  }
  return doc.save({ useObjectStreams: false })
}
