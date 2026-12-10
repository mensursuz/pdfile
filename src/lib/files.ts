import { openDoc, releaseThumbnails } from './pdfjs'
import { sniffPdf } from './pdf/sniff'
import type { PdfErrorCode } from './pdf/errors'

export interface InputFile {
  id: string
  file: File
  bytes: Uint8Array
  pageCount: number
}

export type LoadedPdf = InputFile

export type FileError = { fileName: string; code: PdfErrorCode | 'notPdf' | 'notImage' | 'image' }

let seq = 0
export const newId = () => `f${Date.now().toString(36)}${(seq++).toString(36)}`

export async function loadPdfFiles(files: File[]): Promise<{ loaded: LoadedPdf[]; errors: FileError[] }> {
  const loaded: LoadedPdf[] = []
  const errors: FileError[] = []
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const sniffed = sniffPdf(bytes)
    if (sniffed) { errors.push({ fileName: file.name, code: sniffed }); continue }
    const id = newId()
    try {
      const doc = await openDoc(id, bytes)
      loaded.push({ id, file, bytes, pageCount: doc.numPages })
    } catch (e) {
      releaseThumbnails(id)
      const name = (e as { name?: string }).name
      errors.push({ fileName: file.name, code: name === 'PasswordException' ? 'encrypted' : 'invalid' })
    }
  }
  return { loaded, errors }
}

export const disposePdf = (pdf: LoadedPdf) => releaseThumbnails(pdf.id)
