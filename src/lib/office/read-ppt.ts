import { readCfb, CfbError } from './cfb'
import type { Deck, Slide, SlidePara, SlideShape, SlideText } from '@/lib/flow/slides'
import type { FlowImage } from '@/lib/flow/types'

// PowerPoint 97–2003 (.ppt): slides found through the persist directory, shapes from the
// OfficeArt drawing of each slide and its master (position, preset, fill, line, rotation),
// text with sizes, bold/italic and colours, and pictures (PNG/JPEG) from the Pictures stream.

export class PptError extends Error {
  constructor(message: string, readonly code: 'encrypted' | 'broken' = 'broken') { super(message) }
}

type ImageLoader = (bytes: Uint8Array, mime: string) => Promise<FlowImage | null>
type TextItem = { type: number; text: string; style?: Uint8Array }
type Rec = { ver: number; inst: number; type: number; data: Uint8Array; kids?: Rec[] }

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const i16 = (b: Uint8Array, o: number) => (u16(b, o) << 16) >> 16
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
const i32 = (b: Uint8Array, o: number) => u32(b, o) | 0
const utf16 = new TextDecoder('utf-16le')
const latin1 = new TextDecoder('windows-1252')

function parse(b: Uint8Array, depth = 0): Rec[] {
  const out: Rec[] = []
  for (let o = 0; o + 8 <= b.length;) {
    const vi = u16(b, o), type = u16(b, o + 2), len = u32(b, o + 4)
    const data = b.subarray(o + 8, Math.min(b.length, o + 8 + len))
    const rec: Rec = { ver: vi & 0xf, inst: vi >> 4, type, data }
    if (rec.ver === 0xf && depth < 24) rec.kids = parse(data, depth + 1)
    out.push(rec)
    o += 8 + len
  }
  return out
}
const one = (b: Uint8Array, at: number): Rec | undefined => (at + 8 <= b.length ? parse(b.subarray(at, at + 8 + u32(b, at + 4)))[0] : undefined)
const kid = (r: Rec | undefined, type: number) => r?.kids?.find((k) => k.type === type)
const kidsOf = (r: Rec | undefined, type: number) => r?.kids?.filter((k) => k.type === type) ?? []
function* walk(r: Rec): Generator<Rec> { yield r; for (const k of r.kids ?? []) yield* walk(k) }

// Record types.
const T = {
  Document: 0x03e8, DocumentAtom: 0x03e9, Slide: 0x03ee, SlideAtom: 0x03ef, MainMaster: 0x03f8, SlidePersistAtom: 0x03f3,
  SlideListWithText: 0x0ff0, ColorScheme: 0x07f0, PPDrawing: 0x040c, PPDrawingGroup: 0x040b, TextHeader: 0x0f9f, TextChars: 0x0fa0,
  TextBytes: 0x0fa8, StyleTextProp: 0x0fa1, OutlineTextRef: 0x0f9e, TextMasterStyle: 0x0fa3,
  SpgrContainer: 0xf003, SpContainer: 0xf004, FSP: 0xf00a, FOPT: 0xf00b, ChildAnchor: 0xf00f, ClientAnchor: 0xf010, ClientData: 0xf011, ClientTextbox: 0xf00d,
  BStore: 0xf001, FBSE: 0xf007, Dgg: 0xf000, OEPlaceholder: 0x0bc3, UserEditAtom: 0x0ff5, PersistDirectory: 0x1772,
}

/** Shape types (MSOSPT) → DrawingML preset names. */
const SPT: Record<number, string> = {
  1: 'rect', 2: 'roundRect', 3: 'ellipse', 4: 'diamond', 5: 'triangle', 6: 'rtTriangle', 7: 'parallelogram', 8: 'trapezoid', 9: 'hexagon', 10: 'octagon',
  11: 'plus', 12: 'star5', 13: 'rightArrow', 15: 'homePlate', 20: 'line', 21: 'plaque', 22: 'can', 23: 'donut', 32: 'line', 33: 'line', 34: 'line', 38: 'line',
  55: 'chevron', 56: 'pentagon', 66: 'leftArrow', 67: 'downArrow', 68: 'upArrow', 69: 'leftRightArrow', 70: 'upDownArrow', 74: 'heart', 75: 'rect', 109: 'flowChartProcess',
  110: 'flowChartDecision', 116: 'flowChartTerminator', 176: 'flowChartAlternateProcess', 187: 'star4', 92: 'star8', 202: 'rect',
}

/** Default colour scheme (background, text, shadow, title, fill, accent, hyperlink, followed). */
const DEFAULT_SCHEME = ['#ffffff', '#000000', '#808080', '#000000', '#bbe0e3', '#333399', '#009999', '#99cc00']

export type PptResult = { deck: Deck; skipped: number }

export async function readPpt(bytes: Uint8Array, loadImage: ImageLoader): Promise<PptResult> {
  let files: Map<string, Uint8Array>
  try { files = readCfb(bytes) } catch (e) { throw e instanceof CfbError ? new PptError(e.message) : e }
  const doc = files.get('PowerPoint Document')
  const cur = files.get('Current User')
  if (!doc || !cur) throw new PptError('no PowerPoint Document stream')
  if (files.has('EncryptedSummary')) throw new PptError('encrypted', 'encrypted')

  // Persist directory: newest edit first, older entries fill in what is missing.
  const persist = new Map<number, number>()
  let edit = u32(cur, 16)
  let docRef = 0
  for (let guard = 0; edit && edit + 8 < doc.length && guard < 256; guard++) {
    const ue = one(doc, edit)
    if (!ue || ue.type !== T.UserEditAtom) break
    if (!docRef) docRef = u32(ue.data, 16)
    const dir = one(doc, u32(ue.data, 12))
    if (dir && dir.type === T.PersistDirectory) {
      for (let o = 0; o + 4 <= dir.data.length;) {
        const head = u32(dir.data, o), id = head & 0xfffff, n = head >>> 20
        o += 4
        for (let k = 0; k < n && o + 4 <= dir.data.length; k++, o += 4) if (!persist.has(id + k)) persist.set(id + k, u32(dir.data, o))
      }
    }
    const prev = u32(ue.data, 8)
    if (!prev || prev === edit) break
    edit = prev
  }
  const at = (ref: number) => { const off = persist.get(ref); return off === undefined ? undefined : one(doc, off) }
  const document = at(docRef)
  if (!document || document.type !== T.Document) throw new PptError('no document container')
  const da = kid(document, T.DocumentAtom)
  const width = da ? i32(da.data, 0) / 8 : 720, height = da ? i32(da.data, 4) / 8 : 540

  // Pictures: blip store entries point into the Pictures stream (or hold the blip themselves).
  const pics = files.get('Pictures')
  const blips: (Uint8Array | undefined)[] = []
  const bstore = kid(kid(kid(document, T.PPDrawingGroup), T.Dgg), T.BStore)
  for (const fbse of kidsOf(bstore, T.FBSE)) {
    const foDelay = u32(fbse.data, 28), cbName = fbse.data[33]
    const blip = fbse.data.length > 36 + cbName ? one(fbse.data, 36 + cbName) : pics ? one(pics, foDelay) : undefined
    blips.push(blip ? blipBytes(blip) : undefined)
  }
  const imageCache = new Map<number, Promise<FlowImage | null>>()
  const picture = (pib: number) => {
    let p = imageCache.get(pib)
    if (!p) {
      const b = blips[pib - 1]
      const mime = b && (b[0] === 0x89 ? 'image/png' : b[0] === 0xff ? 'image/jpeg' : undefined)
      p = b && mime ? loadImage(b, mime) : Promise.resolve(null)
      imageCache.set(pib, p)
    }
    return p
  }

  // Text of placeholders lives in the SlideListWithText, after each slide's SlidePersistAtom.
  const listTexts = new Map<number, TextItem[]>()
  const slideRefs: number[] = []
  for (const list of kidsOf(document, T.SlideListWithText)) {
    let curRef = -1
    let item: TextItem | undefined
    for (const r of list.kids ?? []) {
      if (r.type === T.SlidePersistAtom) {
        curRef = u32(r.data, 0)
        if (list.inst === 0) slideRefs.push(curRef)
        listTexts.set(curRef, [])
      } else if (r.type === T.TextHeader) { item = { type: u32(r.data, 0), text: '' }; listTexts.get(curRef)?.push(item) }
      else if (r.type === T.TextChars && item) item.text = utf16.decode(r.data)
      else if (r.type === T.TextBytes && item) item.text = latin1.decode(r.data)
      else if (r.type === T.StyleTextProp && item) item.style = r.data
    }
  }

  let skipped = 0
  const slides: Slide[] = []
  const schemeOf = (r: Rec | undefined) => {
    const cs = kid(r, T.ColorScheme)
    return cs ? Array.from({ length: 8 }, (_, i) => '#' + [0, 1, 2].map((k) => cs.data[i * 4 + k].toString(16).padStart(2, '0')).join('')) : undefined
  }

  const drawShapes = async (container: Rec, scheme: string[], texts: TextItem[] | undefined, masterOnly: boolean, out: SlideShape[]) => {
    const dg = kid(container, T.PPDrawing)
    const dgc = dg?.kids?.[0]
    const tree = kid(dgc, T.SpgrContainer)
    if (!tree) return
    const color = (v: number | undefined) => {
      if (v === undefined) return undefined
      const flag = v >>> 24
      if (flag & 0x08) return scheme[v & 0xff] ?? undefined
      if (flag & 0x10 || flag & 0x02 && !(v & 0xffffff)) return undefined
      return '#' + [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff].map((x) => x.toString(16).padStart(2, '0')).join('')
    }
    const visit = async (r: Rec, group?: { box: { x: number; y: number; w: number; h: number }; child: { x: number; y: number; w: number; h: number } }) => {
      if (r.type === T.SpgrContainer) {
        const [first, ...rest] = r.kids ?? []
        const fsp = kid(first, T.FSP)
        const anchor = kid(first, T.ClientAnchor) ?? kid(first, T.ChildAnchor)
        const childRect = first && kid(first, 0xf009)
        let g = group
        if (anchor && childRect && fsp && !(u32(fsp.data, 4) & 0x4)) {
          const box = anchorBox(anchor, group)
          const c = childRect.data
          g = { box, child: { x: i32(c, 0), y: i32(c, 4), w: i32(c, 8) - i32(c, 0), h: i32(c, 12) - i32(c, 4) } }
        }
        for (const k of rest) await visit(k, g)
        return
      }
      if (r.type !== T.SpContainer) return
      const fsp = kid(r, T.FSP)
      if (!fsp) return
      const flags = u32(fsp.data, 4)
      if (flags & 0x1 || flags & 0x4 || flags & 0x400 || flags & 0x8) return // group record, patriarch, background, deleted
      const anchor = kid(r, T.ClientAnchor) ?? kid(r, T.ChildAnchor)
      if (!anchor) return
      const box = anchorBox(anchor, group)
      const props = fopt(kid(r, T.FOPT))
      const placeholder = kid(kid(r, T.ClientData), T.OEPlaceholder)
      if (masterOnly && placeholder) return
      const shape: SlideShape = { ...box }
      const spt = fsp.inst
      shape.geom = SPT[spt] ?? 'rect'
      if (flags & 0x40) shape.flipH = true
      if (flags & 0x80) shape.flipV = true
      const rot = props.get(0x0004)
      if (rot) shape.rot = ((rot | 0) / 65536 + 360) % 360
      const fillBool = props.get(0x01bf) ?? 0
      const filled = fillBool & 0x100000 ? !!(fillBool & 0x10) : spt !== 202 && spt !== 75 && shape.geom !== 'line'
      if (filled) shape.fill = color(props.get(0x0181) ?? 0x08000004)
      const lineBool = props.get(0x01ff) ?? 0
      const lined = lineBool & 0x80000 ? !!(lineBool & 0x8) : spt !== 202 && spt !== 75
      if (lined) {
        const c = color(props.get(0x01c0) ?? 0x08000001)
        if (c) shape.line = { color: c, width: (props.get(0x01cb) ?? 9525) / 12700 }
      }
      if (shape.geom === 'line' && !shape.line) shape.line = { color: '#000000', width: 0.75 }
      const pib = props.get(0x0104)
      if (pib) {
        const img = await picture(pib)
        if (img) shape.image = img
        else skipped++
      }
      // Text: in the shape's client textbox, or a reference into the slide's text list.
      const tb = kid(r, T.ClientTextbox)
      let item: TextItem | undefined
      if (tb) {
        const ref = kid(tb, T.OutlineTextRef)
        if (ref && texts) item = texts[u32(ref.data, 0)]
        else {
          const head = kid(tb, T.TextHeader)
          const chars = kid(tb, T.TextChars) ?? kid(tb, T.TextBytes)
          if (chars) item = { type: head ? u32(head.data, 0) : 4, text: chars.type === T.TextChars ? utf16.decode(chars.data) : latin1.decode(chars.data), style: kid(tb, T.StyleTextProp)?.data }
        }
      }
      if (item?.text) shape.text = slideText(item, scheme, props)
      if (spt === 0 && !shape.text && !shape.image) return
      if (!shape.fill && !shape.line && !shape.image && !shape.text) return
      out.push(shape)
    }
    for (const k of tree.kids ?? []) await visit(k)
  }

  const masters = new Map<number, Rec>()
  for (const list of kidsOf(document, T.SlideListWithText).filter((l) => l.inst === 1)) {
    for (const r of list.kids ?? []) if (r.type === T.SlidePersistAtom) { const m = at(u32(r.data, 0)); if (m) masters.set(u32(r.data, 12), m) }
  }
  for (const ref of slideRefs) {
    const sc = at(ref)
    if (!sc || sc.type !== T.Slide) continue
    const sa = kid(sc, T.SlideAtom)
    const masterId = sa ? u32(sa.data, 12) : 0
    const master = masters.get(masterId) ?? [...masters.values()][0]
    const scheme = schemeOf(sc) ?? schemeOf(master) ?? DEFAULT_SCHEME
    const slide: Slide = { bg: scheme[0], shapes: [] }
    if (master && (sa ? (u16(sa.data, 20) & 0x1) !== 0 : true)) await drawShapes(master, scheme, undefined, true, slide.shapes)
    await drawShapes(sc, scheme, listTexts.get(ref), false, slide.shapes)
    for (const r of walk(sc)) if (r.type === 0x0fc3 || r.type === 0x1004) skipped++ // OLE objects, media
    slides.push(slide)
  }
  return { deck: { width, height, slides }, skipped }
}

function anchorBox(a: Rec, group?: { box: { x: number; y: number; w: number; h: number }; child: { x: number; y: number; w: number; h: number } }) {
  const d = a.data
  let x: number, y: number, w: number, h: number
  if (a.type === 0xf010 && d.length === 8) { const top = i16(d, 0), left = i16(d, 2), right = i16(d, 4), bottom = i16(d, 6); x = left / 8; y = top / 8; w = (right - left) / 8; h = (bottom - top) / 8 }
  else if (a.type === 0xf010) { const top = i32(d, 0), left = i32(d, 4), right = i32(d, 8), bottom = i32(d, 12); x = left / 8; y = top / 8; w = (right - left) / 8; h = (bottom - top) / 8 }
  else {
    const left = i32(d, 0), top = i32(d, 4), right = i32(d, 8), bottom = i32(d, 12)
    if (!group) return { x: left / 8, y: top / 8, w: (right - left) / 8, h: (bottom - top) / 8 }
    const sx = group.box.w / (group.child.w || 1), sy = group.box.h / (group.child.h || 1)
    return { x: group.box.x + (left - group.child.x) * sx, y: group.box.y + (top - group.child.y) * sy, w: (right - left) * sx, h: (bottom - top) * sy }
  }
  return { x, y, w, h }
}

/** OfficeArt property table: simple properties by id (complex data is skipped). */
function fopt(r: Rec | undefined): Map<number, number> {
  const m = new Map<number, number>()
  if (!r) return m
  for (let i = 0; i < r.inst && 6 * i + 6 <= r.data.length; i++) m.set(u16(r.data, i * 6) & 0x3fff, u32(r.data, i * 6 + 2))
  return m
}

/** The image bytes of an OfficeArt blip record (PNG/JPEG; metafiles are left out). */
function blipBytes(b: Rec): Uint8Array | undefined {
  const two = (k: number) => (b.inst === k + 1 ? 16 : 0)
  switch (b.type) {
    case 0xf01d: case 0xf02a: return b.data.subarray(17 + (b.inst === 0x46b || b.inst === 0x6e3 ? 16 : 0))
    case 0xf01e: return b.data.subarray(17 + two(0x6e0))
    default: return undefined
  }
}

/** Text with its runs: StyleTextPropAtom gives paragraph and character runs. */
function slideText(item: TextItem, scheme: string[], props: Map<number, number>): SlideText {
  const raw = item.text.replace(/\r\n?/g, '\r')
  const title = item.type === 0 || item.type === 6
  const body = item.type === 1 || item.type === 7 || item.type === 8
  const defSize = title ? 40 : body || item.type === 5 ? 24 : 18
  type CRun = { len: number; bold?: boolean; italic?: boolean; underline?: boolean; size?: number; color?: string }
  type PRun = { len: number; align?: 'left' | 'center' | 'right' | 'justify'; bullet?: boolean; level: number }
  const pruns: PRun[] = [], cruns: CRun[] = []
  const st = item.style
  if (st) {
    try {
      let o = 0
      let total = 0
      while (total < raw.length + 1 && o + 6 <= st.length) {
        const len = u32(st, o), level = u16(st, o + 4)
        const mask = u32(st, o + 6)
        o += 10
        const run: PRun = { len, level }
        if (mask & 0x000f) { const bf = u16(st, o); o += 2; if (mask & 0x1) run.bullet = (bf & 1) === 1 }
        if (mask & 0x0080) o += 2 // bulletChar
        if (mask & 0x0010) o += 2 // bulletFontRef
        if (mask & 0x0040) o += 2 // bulletSize
        if (mask & 0x0020) o += 4 // bulletColor
        if (mask & 0x0800) { const a = u16(st, o); o += 2; run.align = (['left', 'center', 'right', 'justify'] as const)[a] }
        if (mask & 0x1000) o += 2 // lineSpacing
        if (mask & 0x2000) o += 2 // spaceBefore
        if (mask & 0x4000) o += 2 // spaceAfter
        if (mask & 0x0100) o += 2 // leftMargin
        if (mask & 0x0400) o += 2 // indent
        if (mask & 0x8000) o += 2 // defaultTabSize
        if (mask & 0x00100000) { const n = u16(st, o); o += 2 + n * 4 } // tabStops
        if (mask & 0x00010000) o += 2 // fontAlign
        if (mask & 0x000e0000) o += 2 // wrapFlags
        if (mask & 0x00200000) o += 2 // textDirection
        pruns.push(run)
        total += len
      }
      total = 0
      while (total < raw.length + 1 && o + 8 <= st.length) {
        const len = u32(st, o), mask = u32(st, o + 4)
        o += 8
        const run: CRun = { len }
        if (mask & 0xffff) { const f = u16(st, o); o += 2; if (mask & 1) run.bold = (f & 1) === 1; if (mask & 2) run.italic = (f & 2) === 2; if (mask & 4) run.underline = (f & 4) === 4 }
        if (mask & 0x00010000) o += 2 // font
        if (mask & 0x00200000) o += 2 // oldEA font
        if (mask & 0x00400000) o += 2 // ansi font
        if (mask & 0x00800000) o += 2 // symbol font
        if (mask & 0x00020000) { run.size = u16(st, o); o += 2 }
        if (mask & 0x00040000) {
          const v = u32(st, o); o += 4
          const flag = v >>> 24
          run.color = flag !== 0xfe ? scheme[flag] : '#' + [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff].map((x) => x.toString(16).padStart(2, '0')).join('')
        }
        if (mask & 0x00080000) o += 2 // position
        cruns.push(run)
        total += len
      }
    } catch { /* keep what was read */ }
  }
  // Split into paragraphs, assigning runs by character position.
  const paras: SlidePara[] = []
  const runAt = <R extends { len: number }>(runs: R[], pos: number) => { let t = 0; for (const r of runs) { t += r.len; if (pos < t) return r } return runs[runs.length - 1] }
  let pos = 0
  for (const line of raw.split('\r')) {
    const pr = runAt(pruns, pos)
    const para: SlidePara = { inlines: [], size: defSize, align: pr?.align ?? (title ? 'center' : undefined), indent: (pr?.level ?? 0) * 27 + (body && pr?.bullet !== false ? 27 : 0) }
    if (body && pr?.bullet !== false && line.trim()) para.bullet = '•'
    for (let i = 0; i < line.length; i++) {
      const cr = runAt(cruns, pos + i) ?? { len: 0 }
      const ch = line[i] === '\x0b' ? '\n' : line[i]
      const style = { bold: cr.bold || undefined, italic: cr.italic || undefined, underline: cr.underline || undefined, size: cr.size ?? defSize - (pr?.level ?? 0) * 4, color: cr.color && cr.color !== '#000000' ? cr.color : undefined }
      const last = para.inlines[para.inlines.length - 1]
      if (last && JSON.stringify(last.style) === JSON.stringify(style)) last.text += ch
      else para.inlines.push({ text: ch, style })
    }
    if (!para.inlines.length) para.inlines.push({ text: '', style: { size: defSize } })
    paras.push(para)
    pos += line.length + 1
  }
  const anchor = props.get(0x0087)
  return { paras, anchor: anchor === 1 || anchor === 4 ? 'ctr' : anchor === 2 || anchor === 5 ? 'b' : title ? 'ctr' : 't', wrap: true, autofit: true,
    inset: [(props.get(0x0081) ?? 91440) / 12700, (props.get(0x0082) ?? 45720) / 12700, (props.get(0x0083) ?? 91440) / 12700, (props.get(0x0084) ?? 45720) / 12700] }
}
