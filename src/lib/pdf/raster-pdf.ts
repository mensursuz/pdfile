import fontkit from '@pdf-lib/fontkit'
import {
  PDFDocument, PDFHexString, PDFName, PDFString, TextRenderingMode,
  beginText, endText, popGraphicsState, pushGraphicsState, rotateAndSkewTextDegreesAndTranslate,
  setCharacterSqueeze, setFontAndSize, setTextRenderingMode, showText,
} from 'pdf-lib'

/** A run of text on a page, in the new page's coordinates (pt, origin bottom-left, baseline start). */
export type LayerWord = { str: string; x: number; y: number; size: number; angle: number; width: number }
export type RasterPage = { jpg: Uint8Array; width: number; height: number; words: LayerWord[] }

export type PdfAOptions = { icc: Uint8Array; title?: string; author?: string }

const xmlEscape = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)
const pad = (n: number) => String(n).padStart(2, '0')

/**
 * Build a PDF from page pictures, each with its text as an invisible layer (searchable,
 * copyable). With `pdfa` it is written as PDF/A-2b: sRGB output intent, embedded font,
 * XMP metadata matching the document info, and a file identifier.
 */
export async function rasterPdf(pages: RasterPage[], font: Uint8Array, pdfa?: PdfAOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false })
  doc.registerFontkit(fontkit)
  const hasText = pages.some((p) => p.words.some((w) => w.str.trim()))
  const f = hasText ? await doc.embedFont(font, { subset: true }) : undefined

  for (const p of pages) {
    const page = doc.addPage([p.width, p.height])
    const img = await doc.embedJpg(p.jpg)
    page.drawImage(img, { x: 0, y: 0, width: p.width, height: p.height })
    if (!f) continue
    const key = page.node.newFontDictionary(f.name, f.ref)
    const ops = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible)]
    for (const w of p.words) {
      const str = w.str.replace(/\s+/g, ' ')
      if (!str.trim() || w.size <= 0) continue
      const natural = f.widthOfTextAtSize(str, w.size)
      // Stretch the invisible text to the original run's width, so selection lines up.
      const squeeze = natural > 0 && w.width > 0 ? Math.max(10, Math.min(1000, (w.width / natural) * 100)) : 100
      ops.push(
        setFontAndSize(key, w.size), setCharacterSqueeze(squeeze),
        rotateAndSkewTextDegreesAndTranslate(w.angle, 0, 0, w.x, w.y), showText(f.encodeText(str)),
      )
    }
    ops.push(endText(), popGraphicsState())
    page.pushOperators(...ops)
  }

  if (pdfa) {
    const now = new Date(Math.floor(Date.now() / 1000) * 1000)
    const producer = 'pdfile'
    doc.setProducer(producer)
    doc.setCreator(producer)
    doc.setCreationDate(now)
    doc.setModificationDate(now)
    if (pdfa.title) doc.setTitle(pdfa.title)
    if (pdfa.author) doc.setAuthor(pdfa.author)

    const iso = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}T${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())}Z`
    const xmp = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
   <pdfaid:part>2</pdfaid:part>
   <pdfaid:conformance>B</pdfaid:conformance>
   <xmp:CreateDate>${iso}</xmp:CreateDate>
   <xmp:ModifyDate>${iso}</xmp:ModifyDate>
   <xmp:MetadataDate>${iso}</xmp:MetadataDate>
   <xmp:CreatorTool>${producer}</xmp:CreatorTool>
   <pdf:Producer>${producer}</pdf:Producer>${pdfa.title ? `
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEscape(pdfa.title)}</rdf:li></rdf:Alt></dc:title>` : ''}${pdfa.author ? `
   <dc:creator><rdf:Seq><rdf:li>${xmlEscape(pdfa.author)}</rdf:li></rdf:Seq></dc:creator>` : ''}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`
    const ctx = doc.context
    const meta = ctx.stream(new TextEncoder().encode(xmp), { Type: 'Metadata', Subtype: 'XML' })
    doc.catalog.set(PDFName.of('Metadata'), ctx.register(meta))

    const icc = ctx.stream(pdfa.icc, { N: 3 })
    const intent = ctx.obj({
      Type: 'OutputIntent', S: 'GTS_PDFA1',
      OutputConditionIdentifier: PDFString.of('sRGB IEC61966-2.1'), Info: PDFString.of('sRGB IEC61966-2.1'),
      DestOutputProfile: ctx.register(icc),
    })
    doc.catalog.set(PDFName.of('OutputIntents'), ctx.obj([intent]))

    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
    ctx.trailerInfo.ID = ctx.obj([PDFHexString.of(id), PDFHexString.of(id)])
  }
  return doc.save({ useObjectStreams: false })
}
