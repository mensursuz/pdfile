import fontkit from '@pdf-lib/fontkit'
import { Encodings, Font as StdFont, type FontNames } from '@pdf-lib/standard-fonts'
import {
  PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFStream, PDFContentStream, decodePDFRawStream,
  degrees, rgb, pushGraphicsState, popGraphicsState, concatTransformationMatrix, type PDFDocument, type PDFFont, type PDFPage,
} from 'pdf-lib'
import type { Face } from '@/lib/fonts'
import { closestFace, embeddedProgram, fontEncoder } from './font-encode'
import { loadPdf } from './load'
import { formatNumber, lexContent, writeTJ, type Op, type Operand } from './content-lexer'

/**
 * A run of existing text to replace, in PDF user space (as pdf.js reports text items):
 * `origin` is the baseline start, `dir` the unit reading direction, `width`/`height` its size.
 */
export type TextEdit = { page: number; origin: [number, number]; dir: [number, number]; width: number; height: number; text: string }

export type TextEditResult = {
  bytes: Uint8Array
  /** Edits whose glyphs were removed from the content stream and redrawn. */
  replaced: number
  /** Edits whose text could not be found in the page content (e.g. inside a form XObject): covered with white instead. */
  covered: number
}

type M = [number, number, number, number, number, number]
const I: M = [1, 0, 0, 1, 0, 0]
const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
]
const apply = (m: M, x: number, y: number): [number, number] => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]]

type FontInfo = { twoByte: boolean; width: (code: number) => number; bold: boolean; supported: boolean }
type GState = { ctm: M; font: string; fs: number; tc: number; tw: number; th: number; tl: number; rise: number; fill: [number, number, number] }

const STD: Record<string, FontNames> = {
  Courier: 'Courier' as FontNames, 'Courier-Bold': 'Courier-Bold' as FontNames, 'Courier-Oblique': 'Courier-Oblique' as FontNames,
  'Courier-BoldOblique': 'Courier-BoldOblique' as FontNames, Helvetica: 'Helvetica' as FontNames, 'Helvetica-Bold': 'Helvetica-Bold' as FontNames,
  'Helvetica-Oblique': 'Helvetica-Oblique' as FontNames, 'Helvetica-BoldOblique': 'Helvetica-BoldOblique' as FontNames,
  'Times-Roman': 'Times-Roman' as FontNames, 'Times-Bold': 'Times-Bold' as FontNames, 'Times-Italic': 'Times-Italic' as FontNames,
  'Times-BoldItalic': 'Times-BoldItalic' as FontNames, Symbol: 'Symbol' as FontNames, ZapfDingbats: 'ZapfDingbats' as FontNames,
  Arial: 'Helvetica' as FontNames, 'Arial,Bold': 'Helvetica-Bold' as FontNames, TimesNewRoman: 'Times-Roman' as FontNames,
}

/** code → glyph name for a standard encoding (WinAnsi for text fonts). */
const codeNames = new Map<string, Map<number, string>>()
function namesFor(enc: 'WinAnsi' | 'Symbol' | 'ZapfDingbats') {
  let m = codeNames.get(enc)
  if (!m) {
    m = new Map()
    const mappings = (Encodings[enc] as unknown as { unicodeMappings: Record<number, [number, string]> }).unicodeMappings
    for (const [code, name] of Object.values(mappings)) m.set(code, name)
    codeNames.set(enc, m)
  }
  return m
}

const numAt = (a: PDFArray | undefined, i: number) => (a?.lookup(i) instanceof PDFNumber ? (a.lookup(i) as PDFNumber).asNumber() : 0)

function fontInfo(dict: PDFDict | undefined): FontInfo {
  const unsupported: FontInfo = { twoByte: false, width: () => 0, bold: false, supported: false }
  if (!dict) return unsupported
  const subtype = dict.lookup(PDFName.of('Subtype'))?.toString()
  const baseFont = (dict.lookup(PDFName.of('BaseFont'))?.toString() ?? '').replace(/^\/([A-Z]{6}\+)?/, '')
  const bold = /bold|black|heavy|semibold|demi/i.test(baseFont)

  if (subtype === '/Type0') {
    const enc = dict.lookup(PDFName.of('Encoding'))?.toString()
    if (enc !== '/Identity-H' && enc !== '/Identity-V') return { ...unsupported, bold }
    const desc = dict.lookup(PDFName.of('DescendantFonts'), PDFArray)?.lookup(0, PDFDict)
    const dw = desc?.lookup(PDFName.of('DW')) instanceof PDFNumber ? (desc.lookup(PDFName.of('DW')) as PDFNumber).asNumber() : 1000
    const widths = new Map<number, number>()
    const w = desc?.lookup(PDFName.of('W'))
    if (w instanceof PDFArray) {
      for (let i = 0; i < w.size();) {
        const first = numAt(w, i)
        const next = w.lookup(i + 1)
        if (next instanceof PDFArray) {
          for (let k = 0; k < next.size(); k++) widths.set(first + k, numAt(next, k))
          i += 2
        } else {
          const last = numAt(w, i + 1), v = numAt(w, i + 2)
          for (let c = first; c <= last && c - first < 65536; c++) widths.set(c, v)
          i += 3
        }
      }
    }
    return { twoByte: true, width: (c) => (widths.get(c) ?? dw) / 1000, bold, supported: true }
  }

  const scale = subtype === '/Type3' ? numAt(dict.lookup(PDFName.of('FontMatrix'), PDFArray), 0) || 0.001 : 0.001
  const widthsArr = dict.lookup(PDFName.of('Widths'))
  if (widthsArr instanceof PDFArray) {
    const first = dict.lookup(PDFName.of('FirstChar')) instanceof PDFNumber ? (dict.lookup(PDFName.of('FirstChar')) as PDFNumber).asNumber() : 0
    const fd = dict.lookup(PDFName.of('FontDescriptor'))
    const missing = fd instanceof PDFDict && fd.lookup(PDFName.of('MissingWidth')) instanceof PDFNumber ? (fd.lookup(PDFName.of('MissingWidth')) as PDFNumber).asNumber() : 0
    return {
      twoByte: false, bold, supported: true,
      width: (c) => (c >= first && c - first < widthsArr.size() ? numAt(widthsArr, c - first) : missing) * scale,
    }
  }
  const std = STD[baseFont]
  if (std) {
    const metrics = StdFont.load(std)
    const names = namesFor(std === 'Symbol' ? 'Symbol' : std === 'ZapfDingbats' ? 'ZapfDingbats' : 'WinAnsi')
    return { twoByte: false, bold, supported: true, width: (c) => ((names.has(c) ? metrics.getWidthOfGlyph(names.get(c)!) : 0) || 0) / 1000 }
  }
  return { ...unsupported, bold }
}

function pageContent(page: PDFPage): Uint8Array {
  const contents = page.node.Contents()
  const streams: PDFStream[] = []
  if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) { const s = contents.lookup(i); if (s instanceof PDFStream) streams.push(s) }
  } else if (contents instanceof PDFStream) streams.push(contents)
  const parts = streams.map((s) => (s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s instanceof PDFContentStream ? s.getContents() : new Uint8Array()))
  const total = parts.reduce((n, p) => n + p.length + 1, 0)
  const out = new Uint8Array(total)
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length; out[o++] = 10 }
  return out
}

const nums = (args: Operand[]) => args.map((a) => (a.t === 'num' ? a.v : 0))
const cmyk = (c: number, m: number, y: number, k: number): [number, number, number] => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]

function inBox(e: TextEdit, p: [number, number]) {
  const dx = p[0] - e.origin[0], dy = p[1] - e.origin[1]
  const u = dx * e.dir[0] + dy * e.dir[1]
  const v = -dx * e.dir[1] + dy * e.dir[0]
  return u >= -0.5 && u <= e.width + 0.5 && v >= -e.height * 0.35 && v <= e.height * 0.6
}

type Found = {
  origin: [number, number]; size: number; angle: number; color: [number, number, number]; bold: boolean
  /** The original font (resource name and dict) and text state, to write the new text the same way. */
  font?: { key: string; dict?: PDFDict; matrix: M; fs: number; th: number; rise: number }
}

/** Remove the glyphs inside the edits' boxes from one page's content; report where each edit's text was. */
function stripPage(doc: PDFDocument, page: PDFPage, edits: TextEdit[]): (Found | null)[] {
  const src = pageContent(page)
  const ops = lexContent(src)
  const fontsDict = page.node.Resources()?.lookup(PDFName.of('Font'))
  const fonts = new Map<string, FontInfo>()
  const fontDict = (name: string) => (fontsDict instanceof PDFDict ? fontsDict.lookup(PDFName.of(name), PDFDict) : undefined)
  const font = (name: string) => {
    let f = fonts.get(name)
    if (!f) { f = fontInfo(fontsDict instanceof PDFDict ? fontsDict.lookup(PDFName.of(name), PDFDict) : undefined); fonts.set(name, f) }
    return f
  }

  const found: (Found | null)[] = edits.map(() => null)
  const replace = new Map<Op, string>()
  let g: GState = { ctm: I, font: '', fs: 0, tc: 0, tw: 0, th: 1, tl: 0, rise: 0, fill: [0, 0, 0] }
  const stack: GState[] = []
  let tm: M = I, tlm: M = I
  const td = (tx: number, ty: number) => { tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm }

  const show = (op: Op, items: Operand[], prefix: string) => {
    const f = font(g.font)
    if (!f.supported || !g.fs || !g.th) {
      for (const it of items) if (it.t === 'num') tm = mul([1, 0, 0, 1, (-it.v / 1000) * g.fs * g.th, 0], tm)
      return
    }
    const out: (Uint8Array | number)[] = []
    let kept: number[] = []
    let gap = 0
    let removed = false
    const flushKept = () => { if (kept.length) { out.push(new Uint8Array(kept)); kept = [] } }
    const flushGap = () => { if (gap) { out.push((-gap * 1000) / (g.fs * g.th)); gap = 0 } }
    for (const it of items) {
      if (it.t === 'num') {
        flushGap(); flushKept()
        out.push(it.v)
        tm = mul([1, 0, 0, 1, (-it.v / 1000) * g.fs * g.th, 0], tm)
        continue
      }
      if (it.t !== 'str') continue
      const b = it.bytes
      const step = f.twoByte ? 2 : 1
      for (let k = 0; k + step <= b.length; k += step) {
        const code = f.twoByte ? (b[k] << 8) | b[k + 1] : b[k]
        const w0 = f.width(code)
        const adv = (w0 * g.fs + g.tc + (!f.twoByte && code === 32 ? g.tw : 0)) * g.th
        const m = mul(tm, g.ctm)
        const center = apply(m, adv / 2, g.rise)
        const hit = edits.findIndex((e) => inBox(e, center))
        if (hit >= 0) {
          removed = true
          flushKept()
          gap += adv
          if (!found[hit]) {
            found[hit] = {
              origin: apply(m, 0, g.rise),
              size: Math.abs(g.fs) * Math.hypot(m[2], m[3]),
              angle: (Math.atan2(m[1], m[0]) * 180) / Math.PI,
              color: g.fill,
              bold: f.bold,
              font: { key: g.font, dict: fontDict(g.font), matrix: mul(tm, g.ctm), fs: g.fs, th: g.th, rise: g.rise },
            }
          }
        } else {
          flushGap()
          for (let s = 0; s < step; s++) kept.push(b[k + s])
        }
        tm = mul([1, 0, 0, 1, adv, 0], tm)
      }
    }
    if (!removed) return
    flushGap(); flushKept()
    replace.set(op, prefix + writeTJ(out))
  }

  for (const op of ops) {
    const a = op.args
    switch (op.op) {
      case 'q': stack.push({ ...g }); break
      case 'Q': g = stack.pop() ?? g; break
      case 'cm': if (a.length === 6) g.ctm = mul(nums(a) as M, g.ctm); break
      case 'BT': tm = tlm = I; break
      case 'Tf': if (a[0]?.t === 'name') g.font = a[0].v; if (a[1]?.t === 'num') g.fs = a[1].v; break
      case 'Tc': g.tc = nums(a)[0] ?? 0; break
      case 'Tw': g.tw = nums(a)[0] ?? 0; break
      case 'Tz': g.th = (nums(a)[0] ?? 100) / 100; break
      case 'TL': g.tl = nums(a)[0] ?? 0; break
      case 'Ts': g.rise = nums(a)[0] ?? 0; break
      case 'Td': { const [x, y] = nums(a); td(x ?? 0, y ?? 0); break }
      case 'TD': { const [x, y] = nums(a); g.tl = -(y ?? 0); td(x ?? 0, y ?? 0); break }
      case 'Tm': if (a.length === 6) tm = tlm = nums(a) as M; break
      case 'T*': td(0, -g.tl); break
      case 'g': g.fill = [nums(a)[0], nums(a)[0], nums(a)[0]]; break
      case 'rg': g.fill = nums(a).slice(0, 3) as [number, number, number]; break
      case 'k': { const [c, m, y, k] = nums(a); g.fill = cmyk(c, m, y, k); break }
      case 'sc': case 'scn': {
        const v = a.filter((x) => x.t === 'num').map((x) => (x as { v: number }).v)
        if (v.length === 1) g.fill = [v[0], v[0], v[0]]
        else if (v.length === 3) g.fill = v as [number, number, number]
        else if (v.length === 4) g.fill = cmyk(v[0], v[1], v[2], v[3])
        break
      }
      case 'Tj': show(op, a.slice(0, 1), ''); break
      case 'TJ': show(op, a[0]?.t === 'arr' ? a[0].items : [], ''); break
      case "'": td(0, -g.tl); show(op, a.slice(0, 1), 'T* '); break
      case '"': {
        const [aw, ac] = nums(a)
        g.tw = aw ?? 0; g.tc = ac ?? 0
        td(0, -g.tl)
        show(op, a.slice(2, 3), `${formatNumber(g.tw)} Tw ${formatNumber(g.tc)} Tc T* `)
        break
      }
    }
  }

  if (replace.size) {
    const enc = new TextEncoder()
    const parts: Uint8Array[] = [enc.encode('q\n')]
    let pos = 0
    for (const op of ops) {
      const r = replace.get(op)
      if (r === undefined) continue
      parts.push(src.subarray(pos, op.start), enc.encode(r))
      pos = op.end
    }
    parts.push(src.subarray(pos), enc.encode('\nQ\n'))
    const total = parts.reduce((n, p) => n + p.length, 0)
    const out = new Uint8Array(total)
    let o = 0
    for (const p of parts) { out.set(p, o); o += p.length }
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(out)))
  }
  return found
}

/** Bytes as a PDF hex string. */
const hex = (b: Uint8Array) => '<' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('') + '>'

export type FaceLoader = (face: Face) => Promise<Uint8Array>

/**
 * Replace existing text runs with new text at the same position, size and colour, in the same font:
 * the font's own codes when it has every glyph, else its embedded program, else the closest bundled face.
 */
export async function editText(bytes: Uint8Array, edits: TextEdit[], loadFace: FaceLoader): Promise<TextEditResult & { fonts: { same: number; embedded: number; similar: number } }> {
  const doc = await loadPdf(bytes)
  doc.registerFontkit(fontkit)
  const faces = new Map<string, Promise<PDFFont>>()
  const face = (f: Face) => {
    let p = faces.get(f)
    if (!p) { p = loadFace(f).then((b) => doc.embedFont(b, { subset: false })); faces.set(f, p) }
    return p
  }
  const programs = new Map<PDFDict, PDFFont | null>()

  const pages = doc.getPages()
  let replaced = 0, covered = 0
  const used = { same: 0, embedded: 0, similar: 0 }
  const byPage = new Map<number, TextEdit[]>()
  for (const e of edits) if (pages[e.page]) byPage.set(e.page, [...(byPage.get(e.page) ?? []), e])

  for (const [p, list] of byPage) {
    const page = pages[p]
    const found = stripPage(doc, page, list)
    const extra: string[] = []
    for (let i = 0; i < list.length; i++) {
      const e = list[i]
      let f = found[i]
      if (f) replaced++
      else {
        // Not in this page's own content: hide it under white and write over it.
        covered++
        const angle = (Math.atan2(e.dir[1], e.dir[0]) * 180) / Math.PI
        const n: [number, number] = [-e.dir[1], e.dir[0]]
        const pad = e.height * 0.3
        page.drawRectangle({
          x: e.origin[0] - n[0] * pad - e.dir[0], y: e.origin[1] - n[1] * pad - e.dir[1],
          width: e.width + 2, height: e.height + pad, rotate: degrees(angle), color: rgb(1, 1, 1),
        })
        f = { origin: e.origin, size: e.height, angle, color: [0, 0, 0], bold: false }
      }
      if (!e.text) continue
      const [r, g, b] = f.color.map((v) => Math.min(1, Math.max(0, v || 0)))

      // 1. The same font, through its own encoding.
      const codes = f.font?.dict ? fontEncoder(f.font.dict)?.encode(e.text) : undefined
      if (f.font && codes) {
        const m = f.font.matrix.map(formatNumber).join(' ')
        extra.push(`q BT /${f.font.key} ${formatNumber(f.font.fs)} Tf ${formatNumber(f.font.th * 100)} Tz ${formatNumber(f.font.rise)} Ts 0 Tc 0 Tw 0 Tr ` +
          `${[r, g, b].map(formatNumber).join(' ')} rg ${m} Tm ${hex(codes)} Tj ET Q`)
        used.same++
        continue
      }
      // 2. Its embedded font program, embedded again so the new characters can be drawn.
      let font: PDFFont | undefined
      const dict = f.font?.dict
      if (dict) {
        if (!programs.has(dict)) {
          const prog = embeddedProgram(dict, e.text)
          programs.set(dict, prog ? await doc.embedFont(prog, { subset: false }).catch(() => null) : null)
        }
        const pf = programs.get(dict)
        if (pf && embeddedProgram(dict, e.text)) { font = pf; used.embedded++ }
      }
      // 3. The closest bundled face.
      if (!font) { font = await face(closestFace(dict ?? undefined)); used.similar++ }
      const fm = f.font?.matrix
      // Keep the original horizontal scaling (Tz) by stretching through the text matrix.
      if (fm && f.font) {
        const th = f.font.th
        const [a, bb, c, d, x, y] = fm
        page.pushOperators(pushGraphicsState(), concatTransformationMatrix(a * th, bb * th, c, d, x, y))
        page.drawText(e.text, { x: 0, y: f.font.rise, size: f.font.fs, font, color: rgb(r, g, b) })
        page.pushOperators(popGraphicsState())
      } else {
        page.drawText(e.text, { x: f.origin[0], y: f.origin[1], size: f.size, font, color: rgb(r, g, b), rotate: degrees(f.angle) })
      }
    }
    if (extra.length) page.node.addContentStream(doc.context.register(doc.context.flateStream(new TextEncoder().encode(extra.join('\n')))))
  }
  return { bytes: await doc.save(), replaced, covered, fonts: used }
}
