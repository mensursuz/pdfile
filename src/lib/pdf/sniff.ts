import type { PdfErrorCode } from './errors'

const enc = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const HEADER = enc('%PDF-')
const ENCRYPT = enc('/Encrypt')

function indexOf(hay: Uint8Array, needle: Uint8Array, from = 0, to = hay.length): number {
  const first = needle[0]
  const last = Math.min(to, hay.length) - needle.length
  outer: for (let i = hay.indexOf(first, from); i !== -1 && i <= last; i = hay.indexOf(first, i + 1)) {
    for (let j = 1; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer
    return i
  }
  return -1
}

/**
 * Cheap pre-check before any parsing, so the user hears about a wrong or
 * password-protected file as soon as it is added. `/Encrypt` only ever appears in
 * an (uncompressed) trailer or xref-stream dictionary of encrypted files.
 */
export function sniffPdf(bytes: Uint8Array): PdfErrorCode | null {
  if (bytes.byteLength === 0) return 'empty'
  if (indexOf(bytes, HEADER, 0, 1024) === -1) return 'invalid'
  if (indexOf(bytes, ENCRYPT) !== -1) return 'encrypted'
  return null
}
