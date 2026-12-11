import fontkit from '@pdf-lib/fontkit'
import { Encodings } from '@pdf-lib/standard-fonts'
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFStream, decodePDFRawStream } from 'pdf-lib'
import type { Face } from '@/lib/fonts'

// Writing new text with a PDF's own font: map Unicode back to the font's codes,
// or reuse its embedded font program, or pick the closest bundled face.

const streamBytes = (s: unknown): Uint8Array | undefined =>
  s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s instanceof PDFStream ? (s as unknown as { getContents(): Uint8Array }).getContents?.() : undefined

const hexToCode = (h: string) => parseInt(h || '0', 16)
function hexToText(h: string) {
  let s = ''
  for (let i = 0; i + 4 <= h.length; i += 4) s += String.fromCharCode(parseInt(h.slice(i, i + 4), 16))
  if (h.length % 4 === 2) s += String.fromCharCode(parseInt(h.slice(-2), 16))
  return s
}

/** Parse a ToUnicode CMap: code → text, and how many bytes a code has. */
export function parseToUnicode(bytes: Uint8Array): { map: Map<number, string>; bytes: number } {
  const src = new TextDecoder('latin1').decode(bytes)
  const map = new Map<number, string>()
  let width = 1
  const cs = /begincodespacerange\s*<([0-9a-fA-F]+)>/.exec(src)
  if (cs) width = cs[1].length / 2
  for (const block of src.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) {
      map.set(hexToCode(m[1]), hexToText(m[2]))
      width = Math.max(width, m[1].length / 2)
    }
  }
  for (const block of src.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g)) {
      const lo = hexToCode(m[1]), hi = hexToCode(m[2])
      width = Math.max(width, m[1].length / 2)
      if (hi - lo > 65535) continue
      if (m[3].startsWith('[')) {
        const items = [...m[3].matchAll(/<([0-9a-fA-F]*)>/g)].map((x) => hexToText(x[1]))
        items.forEach((t, i) => { if (lo + i <= hi) map.set(lo + i, t) })
      } else {
        const start = hexToText(m[3].slice(1, -1))
        const last = start.charCodeAt(start.length - 1)
        for (let c = lo; c <= hi; c++) map.set(c, start.slice(0, -1) + String.fromCharCode(last + (c - lo)))
      }
    }
  }
  return { map, bytes: width }
}

// Glyph names → Unicode, from the standard encodings plus names common in Azerbaijani/Turkish text.
let glyphNames: Map<string, string> | undefined
function glyphToUnicode(name: string): string | undefined {
  if (!glyphNames) {
    glyphNames = new Map()
    for (const enc of ['WinAnsi', 'Symbol', 'ZapfDingbats'] as const) {
      const mappings = (Encodings[enc] as unknown as { unicodeMappings: Record<number, [number, string]> }).unicodeMappings
      for (const [u, [, n]] of Object.entries(mappings)) if (!glyphNames.has(n)) glyphNames.set(n, String.fromCodePoint(Number(u)))
    }
    const extra: Record<string, number> = {
      schwa: 0x259, Schwa: 0x18f, gbreve: 0x11f, Gbreve: 0x11e, scedilla: 0x15f, Scedilla: 0x15e, dotlessi: 0x131,
      Idotaccent: 0x130, Idot: 0x130, scommaaccent: 0x219, Scommaaccent: 0x218, afii10017: 0x410,
    }
    for (const [n, u] of Object.entries(extra)) glyphNames.set(n, String.fromCodePoint(u))
  }
  const known = glyphNames.get(name)
  if (known) return known
  const m = /^uni([0-9A-Fa-f]{4})$/.exec(name) ?? /^u([0-9A-Fa-f]{4,6})$/.exec(name)
  if (m) return String.fromCodePoint(parseInt(m[1], 16))
}

function baseEncoding(name: string | undefined): Map<number, string> {
  const mappings = (Encodings.WinAnsi as unknown as { unicodeMappings: Record<number, [number, string]> }).unicodeMappings
  const out = new Map<number, string>()
  // MacRoman and Standard share only ASCII with WinAnsi; their upper half is left out rather than guessed.
  const asciiOnly = name === '/MacRomanEncoding' || name === '/StandardEncoding'
  for (const [u, [code]] of Object.entries(mappings)) if (!asciiOnly || code < 128) out.set(code, String.fromCodePoint(Number(u)))
  return out
}

export type FontEncoder = {
  /** Encode text as the font's codes; undefined if some character has no glyph in it. */
  encode(text: string): Uint8Array | undefined
}

const num = (d: PDFDict | undefined, k: string) => { const v = d?.lookup(PDFName.of(k)); return v instanceof PDFNumber ? v.asNumber() : undefined }

/** An encoder for the font's existing codes. Only codes the font is known to have a glyph for are used. */
export function fontEncoder(dict: PDFDict): FontEncoder | undefined {
  const subtype = dict.lookup(PDFName.of('Subtype'))?.toString()
  const baseFont = dict.lookup(PDFName.of('BaseFont'))?.toString() ?? ''
  const subset = /^\/[A-Z]{6}\+/.test(baseFont)
  const tu = streamBytes(dict.lookup(PDFName.of('ToUnicode')))
  const cmap = tu ? parseToUnicode(tu) : undefined

  if (subtype === '/Type0') {
    const enc = dict.lookup(PDFName.of('Encoding'))?.toString()
    if (!cmap || (enc !== '/Identity-H' && enc !== '/Identity-V')) return
    return reverse(cmap.map, 2)
  }

  const desc = dict.lookup(PDFName.of('FontDescriptor'))
  const embedded = desc instanceof PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some((k) => desc.has(PDFName.of(k)))
  const widths = dict.lookup(PDFName.of('Widths'))
  const first = num(dict, 'FirstChar') ?? 0
  const hasWidth = (c: number) => !(widths instanceof PDFArray) || (c >= first && c - first < widths.size() && (widths.lookup(c - first) as PDFNumber)?.asNumber?.() > 0)

  // code → text: ToUnicode if present, else the font's Encoding (+ Differences).
  let map = new Map<number, string>()
  if (cmap) map = cmap.map
  else {
    const enc = dict.lookup(PDFName.of('Encoding'))
    map = baseEncoding(enc instanceof PDFDict ? enc.lookup(PDFName.of('BaseEncoding'))?.toString() : enc?.toString())
    const diffs = enc instanceof PDFDict ? enc.lookup(PDFName.of('Differences')) : undefined
    if (diffs instanceof PDFArray) {
      let code = 0
      for (let i = 0; i < diffs.size(); i++) {
        const v = diffs.lookup(i)
        if (!v) continue
        if (v instanceof PDFNumber) code = v.asNumber()
        else {
          const u = glyphToUnicode(v.toString().slice(1))
          if (u) map.set(code, u); else map.delete(code)
          code++
        }
      }
    }
  }
  // An embedded subset only has the glyphs it used, which ToUnicode lists; a full or
  // non-embedded font can draw every code it has a width for.
  const usable = new Map<number, string>()
  for (const [c, t] of map) {
    if (c > 255 || !hasWidth(c)) continue
    if (embedded && subset && !cmap) continue
    usable.set(c, t)
  }
  return reverse(usable, 1)
}

function reverse(map: Map<number, string>, width: number): FontEncoder {
  const inv = new Map<string, number>()
  let longest = 1
  for (const [c, t] of map) {
    if (!t || inv.has(t)) continue
    inv.set(t, c)
    longest = Math.max(longest, [...t].length)
  }
  return {
    encode(text) {
      const out: number[] = []
      const chars = [...text.normalize('NFC')]
      for (let i = 0; i < chars.length;) {
        let hit = false
        for (let n = Math.min(longest, chars.length - i); n >= 1; n--) {
          const code = inv.get(chars.slice(i, i + n).join(''))
          if (code === undefined) continue
          if (width === 2) out.push(code >> 8, code & 255); else out.push(code)
          i += n; hit = true
          break
        }
        if (!hit) return
      }
      return new Uint8Array(out)
    },
  }
}

/** The font's own program (TrueType/OpenType) if it parses and has glyphs for every character of `text`. */
export function embeddedProgram(dict: PDFDict, text: string): Uint8Array | undefined {
  let fd = dict.lookup(PDFName.of('FontDescriptor'))
  if (dict.lookup(PDFName.of('Subtype'))?.toString() === '/Type0') {
    fd = dict.lookupMaybe(PDFName.of('DescendantFonts'), PDFArray)?.lookupMaybe(0, PDFDict)?.lookup(PDFName.of('FontDescriptor'))
  }
  if (!(fd instanceof PDFDict)) return
  const file = fd.lookup(PDFName.of('FontFile2')) ?? fd.lookup(PDFName.of('FontFile3'))
  if (file instanceof PDFStream && fd.lookup(PDFName.of('FontFile3')) && (file as PDFStream).dict.lookup(PDFName.of('Subtype'))?.toString() !== '/OpenType') return
  const bytes = streamBytes(file)
  if (!bytes) return
  try {
    const font = fontkit.create(bytes) as unknown as { hasGlyphForCodePoint(c: number): boolean }
    for (const ch of text) if (!/\s/.test(ch) && !font.hasGlyphForCodePoint(ch.codePointAt(0)!)) return
    return bytes
  } catch {
    return
  }
}

/** The bundled face closest to the font: serif/sans/mono from the name and flags, bold and italic. */
export function closestFace(dict: PDFDict | undefined): Face {
  if (!dict) return 'sans'
  let fd = dict.lookup(PDFName.of('FontDescriptor'))
  if (!(fd instanceof PDFDict)) fd = dict.lookupMaybe(PDFName.of('DescendantFonts'), PDFArray)?.lookupMaybe(0, PDFDict)?.lookup(PDFName.of('FontDescriptor'))
  const d = fd instanceof PDFDict ? fd : undefined
  const name = (dict.lookup(PDFName.of('BaseFont'))?.toString() ?? '').replace(/^\/([A-Z]{6}\+)?/, '')
  const flags = num(d, 'Flags') ?? 0
  const mono = /mono|courier|consol|code|typewriter|menlo/i.test(name) || !!(flags & 1)
  const serif = !mono && !/sans|arial|helvet|verdana|tahoma|calibri|segoe|roboto|open|lato/i.test(name) &&
    (/times|serif|roman|georgia|garamond|cambria|book|minion|palatino|baskerville|caslon|didot|bodoni|charter|liberationserif|ptserif|constantia/i.test(name) || !!(flags & 2))
  const bold = /bold|black|heavy|semibold|demi/i.test(name) || (num(d, 'FontWeight') ?? 400) >= 600 || !!(flags & (1 << 18))
  const italic = /italic|oblique|slanted/i.test(name) || !!(flags & 64) || Math.abs(num(d, 'ItalicAngle') ?? 0) > 1
  const family = mono ? 'mono' : serif ? 'serif' : 'sans'
  if (family === 'mono') return bold ? 'mono-b' : 'mono'
  const style = (bold ? 'b' : '') + (italic ? 'i' : '')
  return (style ? `${family}-${style}` : family) as Face
}
