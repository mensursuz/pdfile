import { newId, type FileError, type InputFile } from '@/lib/files'

export type DocKind = 'docx' | 'xlsx' | 'pptx' | 'html'
export type LoadedDoc = InputFile & { kind: DocKind }

const EXT: Record<DocKind, RegExp> = { docx: /\.docx$/i, xlsx: /\.xlsx$/i, pptx: /\.pptx$/i, html: /\.html?$/i }
const OLD = /\.(doc|xls|ppt|rtf|odt|ods|odp)$/i

/** Load Word/Excel/PowerPoint (OOXML, a zip) or HTML files; old binary formats get a clear error. */
export const docLoader = (kind: DocKind) => async (files: File[]): Promise<{ loaded: LoadedDoc[]; errors: FileError[] }> => {
  const loaded: LoadedDoc[] = []
  const errors: FileError[] = []
  for (const file of files) {
    if (OLD.test(file.name)) { errors.push({ fileName: file.name, code: 'oldOffice' }); continue }
    if (!EXT[kind].test(file.name)) { errors.push({ fileName: file.name, code: 'wrongType' }); continue }
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (!bytes.byteLength) { errors.push({ fileName: file.name, code: 'empty' }); continue }
    const zip = bytes[0] === 0x50 && bytes[1] === 0x4b
    if (kind !== 'html' && !zip) {
      // A .docx that is really an old .doc (OLE header D0 CF 11 E0), or something else entirely.
      errors.push({ fileName: file.name, code: bytes[0] === 0xd0 && bytes[1] === 0xcf ? 'oldOffice' : 'invalid' })
      continue
    }
    loaded.push({ id: newId(), file, bytes, pageCount: 0, kind })
  }
  return { loaded, errors }
}

export const disposeDoc = () => {}

/** Decode an HTML file: BOM, then <meta charset>, else UTF-8. */
export function decodeHtml(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048))
  const m = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)
  try { return new TextDecoder(m?.[1] ?? 'utf-8').decode(bytes) } catch { return new TextDecoder().decode(bytes) }
}
