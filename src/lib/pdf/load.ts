import { PDFDocument } from 'pdf-lib'
import { PdfError } from './errors'

/** Parse PDF bytes, mapping every failure to a PdfError the UI can explain. */
export async function loadPdf(bytes: Uint8Array): Promise<PDFDocument> {
  if (bytes.byteLength === 0) throw new PdfError('empty')
  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false })
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    // pdf-lib's error classes are compiled to ES5, so `instanceof EncryptedPDFError` is unreliable.
    if (/is encrypted/i.test(message)) throw new PdfError('encrypted', message)
    throw new PdfError('invalid', message)
  }
  if (doc.getPageCount() === 0) throw new PdfError('invalid', 'PDF has no pages')
  return doc
}
