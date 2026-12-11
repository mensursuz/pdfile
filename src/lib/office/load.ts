import { newId, type FileError, type InputFile } from '@/lib/files'

export type DocKind = 'docx' | 'xlsx' | 'pptx' | 'html'
/** `old`: a Word/Excel/PowerPoint 97–2003 file (.doc/.xls/.ppt). */
export type LoadedDoc = InputFile & { kind: DocKind; old?: boolean }

const EXT: Record<DocKind, RegExp> = { docx: /\.(docx|doc|dot|docm|dotx)$/i, xlsx: /\.(xlsx|xls|xlsm)$/i, pptx: /\.(pptx|ppt|pps|pptm)$/i, html: /\.html?$/i }
const OTHER = /\.(rtf|odt|ods|odp|wps|wpd)$/i

/** Check an old binary file can be read, so a bad one is refused with a clear reason before converting. */
async function checkOld(kind: DocKind, bytes: Uint8Array): Promise<FileError['code'] | undefined> {
  try {
    if (kind === 'docx') (await import('./read-doc')).readDoc(bytes)
    else if (kind === 'xlsx') (await import('./read-xls')).readXls(bytes)
    else if (kind === 'pptx') await (await import('./read-ppt')).readPpt(bytes, async () => null)
    return undefined
  } catch (e) {
    const code = (e as { code?: string }).code
    const msg = e instanceof Error ? e.message : ''
    return code === 'encrypted' || msg === 'encrypted' ? 'officeEncrypted' : code === 'tooOld' ? 'oldOffice' : 'officeInvalid'
  }
}

/** Load Word/Excel/PowerPoint files (OOXML or 97–2003) or HTML files. */
export const docLoader = (kind: DocKind) => async (files: File[]): Promise<{ loaded: LoadedDoc[]; errors: FileError[] }> => {
  const loaded: LoadedDoc[] = []
  const errors: FileError[] = []
  for (const file of files) {
    if (OTHER.test(file.name)) { errors.push({ fileName: file.name, code: 'oldOffice' }); continue }
    if (!EXT[kind].test(file.name)) { errors.push({ fileName: file.name, code: 'wrongType' }); continue }
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (!bytes.byteLength) { errors.push({ fileName: file.name, code: 'empty' }); continue }
    const zip = bytes[0] === 0x50 && bytes[1] === 0x4b
    const ole = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0
    if (kind !== 'html' && !zip && !ole) { errors.push({ fileName: file.name, code: 'officeInvalid' }); continue }
    if (ole) {
      const bad = await checkOld(kind, bytes)
      if (bad) { errors.push({ fileName: file.name, code: bad }); continue }
    }
    loaded.push({ id: newId(), file, bytes, pageCount: 0, kind, old: ole || undefined })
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
