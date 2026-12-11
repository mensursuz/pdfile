import JSZip from 'jszip'
import { relsOf } from './read-xlsx'
import { familyOf } from '@/lib/flow/faces'
import type { Align, Block, Cell, FlowDoc, FlowImage, PageSpec, Para, Row, Style, Tab, Table } from '@/lib/flow/types'

type Parser = { parseFromString(s: string, type: string): Document }
type ImageLoader = (bytes: Uint8Array, mime: string) => Promise<FlowImage | null>

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const kids = (e: Element | undefined | null, name?: string) => (e ? Array.from(e.childNodes).filter((n): n is Element => n.nodeType === 1 && (!name || (n as Element).localName === name)) : [])
const kid = (e: Element | undefined | null, name: string) => kids(e, name)[0]
const path = (e: Element | undefined | null, ...names: string[]) => names.reduce<Element | undefined>((cur, n) => kid(cur, n), e ?? undefined)
const desc = (e: Element | Document | undefined | null, name: string) => (e ? Array.from(e.getElementsByTagNameNS('*', name)) : [])
/** A w: attribute (namespaced or prefixed). */
const wa = (e: Element | undefined | null, name: string) => (e ? e.getAttributeNS(W, name) ?? e.getAttribute(`w:${name}`) : null)
const ra = (e: Element | undefined | null, name: string) => (e ? e.getAttributeNS(R, name) ?? e.getAttribute(`r:${name}`) : null)
const twip = (v: string | null | undefined) => (v == null || v === '' ? undefined : Number(v) / 20)
const on = (e: Element | undefined) => !!e && !['0', 'false', 'off'].includes(wa(e, 'val') ?? 'true')

const HIGHLIGHT: Record<string, string> = {
  yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000', darkBlue: '#000080', darkCyan: '#008080',
  darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000',
}
const hexColor = (v: string | null | undefined) => (v && /^[0-9a-f]{6}$/i.test(v) ? `#${v.toLowerCase()}` : undefined)
/** Symbol/Wingdings bullets live in the private use area; show them as plain bullets. */
const symbolChar = (c: string) => {
  const code = c.codePointAt(0) ?? 0
  if (code >= 0xf000 && code <= 0xf0ff) {
    const low = code - 0xf000
    return low === 0xa7 || low === 0xa8 || low === 0x6e ? '▪' : low === 0xd8 || low === 0xe8 ? '➢' : low === 0xfc ? '✓' : low === 0x76 ? '❖' : '•'
  }
  return c
}

type RProps = Style & { caps?: boolean; hidden?: boolean; font?: string }
type PProps = {
  align?: Align; left?: number; right?: number; firstLine?: number; before?: number; after?: number
  line?: number; lineExact?: number; keepNext?: boolean; pageBreakBefore?: boolean; tabs?: Tab[]; bg?: string
  numId?: string; ilvl?: number; contextual?: boolean; style?: string
}

function readR(r: Element | undefined, base: RProps = {}): RProps {
  if (!r) return base
  const o: RProps = { ...base }
  const b = kid(r, 'b'); if (b) o.bold = on(b)
  const i = kid(r, 'i'); if (i) o.italic = on(i)
  const u = kid(r, 'u'); if (u) o.underline = (wa(u, 'val') ?? 'single') !== 'none'
  const s = kid(r, 'strike') ?? kid(r, 'dstrike'); if (s) o.strike = on(s)
  const sz = kid(r, 'sz'); if (sz && wa(sz, 'val')) o.size = Number(wa(sz, 'val')) / 2
  const c = kid(r, 'color'); if (c) { const v = wa(c, 'val'); o.color = v === 'auto' ? undefined : hexColor(v) ?? o.color }
  const hl = kid(r, 'highlight'); if (hl) o.highlight = HIGHLIGHT[wa(hl, 'val') ?? ''] ?? undefined
  const shd = kid(r, 'shd'); if (shd && hexColor(wa(shd, 'fill'))) o.highlight = hexColor(wa(shd, 'fill'))
  const va = kid(r, 'vertAlign'); if (va) { const v = wa(va, 'val'); o.vert = v === 'superscript' ? 'sup' : v === 'subscript' ? 'sub' : undefined }
  const caps = kid(r, 'caps') ?? kid(r, 'smallCaps'); if (caps) o.caps = on(caps)
  const v = kid(r, 'vanish'); if (v) o.hidden = on(v)
  const f = kid(r, 'rFonts'); if (f) o.font = wa(f, 'ascii') ?? wa(f, 'hAnsi') ?? (wa(f, 'asciiTheme') ? `theme:${wa(f, 'asciiTheme')}` : o.font)
  return o
}

function readP(p: Element | undefined, base: PProps = {}): PProps {
  if (!p) return base
  const o: PProps = { ...base }
  const jc = wa(kid(p, 'jc'), 'val')
  if (jc) o.align = jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : jc === 'both' || jc === 'distribute' ? 'justify' : 'left'
  const ind = kid(p, 'ind')
  if (ind) {
    const l = twip(wa(ind, 'left') ?? wa(ind, 'start')); if (l !== undefined) o.left = l
    const r = twip(wa(ind, 'right') ?? wa(ind, 'end')); if (r !== undefined) o.right = r
    const h = twip(wa(ind, 'hanging')); const f = twip(wa(ind, 'firstLine'))
    if (h !== undefined) o.firstLine = -h; else if (f !== undefined) o.firstLine = f
  }
  const sp = kid(p, 'spacing')
  if (sp) {
    const b = twip(wa(sp, 'before')); if (b !== undefined && wa(sp, 'beforeAutospacing') !== '1') o.before = b
    const a = twip(wa(sp, 'after')); if (a !== undefined && wa(sp, 'afterAutospacing') !== '1') o.after = a
    const line = wa(sp, 'line')
    if (line) {
      const rule = wa(sp, 'lineRule') ?? 'auto'
      if (rule === 'auto') { o.line = Number(line) / 240; o.lineExact = undefined } else { o.lineExact = Number(line) / 20; o.line = undefined }
    }
  }
  if (kid(p, 'keepNext')) o.keepNext = on(kid(p, 'keepNext'))
  if (kid(p, 'pageBreakBefore')) o.pageBreakBefore = on(kid(p, 'pageBreakBefore'))
  if (kid(p, 'contextualSpacing')) o.contextual = on(kid(p, 'contextualSpacing'))
  const tabs = kid(p, 'tabs')
  if (tabs) {
    const list = [...(o.tabs ?? [])]
    for (const t of kids(tabs, 'tab')) {
      const pos = twip(wa(t, 'pos')) ?? 0
      const val = wa(t, 'val') ?? 'left'
      const i = list.findIndex((x) => Math.abs(x.pos - pos) < 0.5)
      if (i >= 0) list.splice(i, 1)
      if (val !== 'clear') list.push({ pos, align: val === 'center' ? 'center' : val === 'right' || val === 'end' || val === 'decimal' ? 'right' : 'left' })
    }
    o.tabs = list.sort((a, b) => a.pos - b.pos)
  }
  const shd = kid(p, 'shd'); if (shd && hexColor(wa(shd, 'fill'))) o.bg = hexColor(wa(shd, 'fill'))
  const num = kid(p, 'numPr')
  if (num) {
    const id = wa(kid(num, 'numId'), 'val'); if (id != null) o.numId = id
    const lvl = wa(kid(num, 'ilvl'), 'val'); if (lvl != null) o.ilvl = Number(lvl)
  }
  return o
}

// ---- numbering ----

type Level = { fmt: string; text: string; start: number; p: PProps; r: RProps }
const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
const roman = (n: number) => { let s = ''; for (const [v, r] of ROMAN) while (n >= v) { s += r; n -= v } return s }
const letters = (n: number) => { let s = ''; while (n > 0) { n--; s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26) } return s }
function formatNum(n: number, fmt: string) {
  switch (fmt) {
    case 'lowerLetter': return letters(n)
    case 'upperLetter': return letters(n).toUpperCase()
    case 'lowerRoman': return roman(n)
    case 'upperRoman': return roman(n).toUpperCase()
    case 'decimalZero': return String(n).padStart(2, '0')
    case 'none': return ''
    default: return String(n)
  }
}

// ---- reader ----

export type DocxResult = { flow: FlowDoc; skipped: number }

/** Read a .docx into the flow model: styles, lists, tables, pictures, text boxes, sections, headers and footers. */
export async function readDocx(bytes: Uint8Array, parser: Parser, loadImage: ImageLoader): Promise<DocxResult> {
  const zip = await JSZip.loadAsync(bytes)
  const xml = async (p: string) => { const s = await zip.file(p)?.async('string'); return s ? parser.parseFromString(s, 'application/xml') : undefined }
  const main = (await xml('word/document.xml'))
  if (!main) throw new Error('not a docx document')
  const docRels = await relsOf(zip, parser, 'word/document.xml')
  let skipped = 0

  // Theme fonts.
  const theme = await xml([...docRels.values()].find((v) => /theme\d*\.xml$/.test(v)) ?? 'word/theme/theme1.xml')
  const minor = theme ? path(desc(theme, 'minorFont')[0], 'latin')?.getAttribute('typeface') : undefined
  const major = theme ? path(desc(theme, 'majorFont')[0], 'latin')?.getAttribute('typeface') : undefined
  const fontName = (f?: string) => (f?.startsWith('theme:') ? (/major/i.test(f) ? major : minor) ?? undefined : f)

  // Styles.
  const stylesDoc = await xml('word/styles.xml')
  const defs = stylesDoc ? desc(stylesDoc, 'docDefaults')[0] : undefined
  const defR = readR(path(defs, 'rPrDefault', 'rPr'), { size: 10 })
  const defP = readP(path(defs, 'pPrDefault', 'pPr'))
  const docFamily = familyOf(fontName(defR.font) ?? minor) ?? 'sans'
  type StyleDef = { type: string; basedOn?: string; p?: Element; r?: Element; tbl?: Element; name: string }
  const styleDefs = new Map<string, StyleDef>()
  let defaultPara: string | undefined
  for (const s of stylesDoc ? desc(stylesDoc, 'style') : []) {
    const id = wa(s, 'styleId') ?? ''
    styleDefs.set(id, { type: wa(s, 'type') ?? '', basedOn: wa(kid(s, 'basedOn'), 'val') ?? undefined, p: kid(s, 'pPr'), r: kid(s, 'rPr'), tbl: kid(s, 'tblPr'), name: wa(kid(s, 'name'), 'val') ?? id })
    if (wa(s, 'type') === 'paragraph' && wa(s, 'default') === '1') defaultPara = id
  }
  const chain = (id: string | undefined): StyleDef[] => {
    const out: StyleDef[] = []
    const seen = new Set<string>()
    while (id && styleDefs.has(id) && !seen.has(id)) { seen.add(id); const d = styleDefs.get(id)!; out.unshift(d); id = d.basedOn }
    return out
  }
  const pStyle = (id: string | undefined): { p: PProps; r: RProps } => {
    let p = { ...defP }, r = { ...defR }
    for (const d of chain(id ?? defaultPara)) { p = readP(d.p, p); r = readR(d.r, r) }
    return { p, r }
  }
  const rStyle = (id: string | undefined, base: RProps) => chain(id).reduce((r, d) => readR(d.r, r), base)

  // Numbering.
  const numDoc = await xml('word/numbering.xml')
  const abstract = new Map<string, Level[]>()
  const nums = new Map<string, { abs: string; starts: Map<number, number> }>()
  for (const a of numDoc ? desc(numDoc, 'abstractNum') : []) {
    const levels: Level[] = []
    for (const l of kids(a, 'lvl')) {
      levels[Number(wa(l, 'ilvl') ?? 0)] = {
        fmt: wa(kid(l, 'numFmt'), 'val') ?? 'decimal', text: wa(kid(l, 'lvlText'), 'val') ?? '',
        start: Number(wa(kid(l, 'start'), 'val') ?? 1), p: readP(kid(l, 'pPr')), r: readR(kid(l, 'rPr')),
      }
    }
    abstract.set(wa(a, 'abstractNumId') ?? '', levels)
  }
  for (const n of numDoc ? desc(numDoc, 'num') : []) {
    const starts = new Map<number, number>()
    for (const o of kids(n, 'lvlOverride')) { const s = wa(kid(o, 'startOverride'), 'val'); if (s) starts.set(Number(wa(o, 'ilvl') ?? 0), Number(s)) }
    nums.set(wa(n, 'numId') ?? '', { abs: wa(kid(n, 'abstractNumId'), 'val') ?? '', starts })
  }
  const counters = new Map<string, number[]>()
  const marker = (numId: string, ilvl: number): { text: string; level?: Level } => {
    const num = nums.get(numId)
    const levels = num ? abstract.get(num.abs) : undefined
    const level = levels?.[ilvl]
    if (!num || !level) return { text: '' }
    const c = counters.get(num.abs) ?? []
    for (let i = 0; i <= ilvl; i++) if (c[i] === undefined) c[i] = (num.starts.get(i) ?? levels![i]?.start ?? 1) - (i === ilvl ? 1 : 0)
    c[ilvl] = (c[ilvl] ?? 0) + 1
    c.length = ilvl + 1
    counters.set(num.abs, c)
    if (level.fmt === 'bullet') return { text: symbolChar(level.text || '•'), level }
    const text = level.text.replace(/%(\d)/g, (_, d) => formatNum(c[Number(d) - 1] ?? 1, levels![Number(d) - 1]?.fmt ?? 'decimal'))
    return { text, level }
  }

  // Images, cached per part.
  const imgCache = new Map<string, Promise<FlowImage | null>>()
  const image = (p: string | undefined) => {
    if (!p) return Promise.resolve(null)
    let c = imgCache.get(p)
    if (!c) {
      const ext = p.split('.').pop()?.toLowerCase() ?? ''
      const mime = ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' } as Record<string, string>)[ext]
      c = mime ? (zip.file(p)?.async('uint8array').then((b) => loadImage(b, mime)) ?? Promise.resolve(null)) : Promise.resolve(null)
      imgCache.set(p, c)
    }
    return c
  }

  // Footnotes, numbered in order of reference.
  const fnDoc = await xml('word/footnotes.xml')
  const footnoteBodies = new Map<string, Element>()
  for (const f of fnDoc ? desc(fnDoc, 'footnote') : []) footnoteBodies.set(wa(f, 'id') ?? '', f)
  const footnotes: { n: number; el: Element }[] = []

  type Ctx = { rels: Map<string, string>; out: Block[] }

  /** Body-level children (paragraphs, tables, content controls) into blocks. */
  const body = async (els: Element[], ctx: Ctx, sections?: (sectPr: Element) => void): Promise<void> => {
    for (const e of els) {
      switch (e.localName) {
        case 'p': {
          await paragraph(e, ctx)
          const sp = path(e, 'pPr', 'sectPr')
          if (sp && sections) sections(sp)
          break
        }
        case 'tbl': { const t = await table(e, ctx); if (t) ctx.out.push(t); break }
        case 'sdt': await body(kids(kid(e, 'sdtContent')), ctx, sections); break
        case 'customXml': case 'ins': case 'moveTo': await body(kids(e), ctx, sections); break
        case 'AlternateContent': await body(kids(kid(e, 'Choice') ?? kid(e, 'Fallback')), ctx, sections); break
      }
    }
  }

  let prevPara: { para: Para; style?: string; contextual?: boolean } | undefined

  const paragraph = async (pEl: Element, ctx: Ctx) => {
    const pPr = kid(pEl, 'pPr')
    const styleId = wa(kid(pPr, 'pStyle'), 'val') ?? undefined
    const st = pStyle(styleId)
    let pp = readP(pPr, st.p)
    const markR = readR(kid(pPr, 'rPr'), st.r)
    let mk: string | undefined
    let mkStyle: RProps | undefined
    if (pp.numId && pp.numId !== '0') {
      const m = marker(pp.numId, pp.ilvl ?? 0)
      if (m.level) {
        // Level indents apply unless the paragraph itself sets them.
        const own = readP(pPr)
        pp = { ...pp, left: own.left ?? m.level.p.left ?? pp.left, firstLine: own.firstLine ?? m.level.p.firstLine ?? pp.firstLine, tabs: pp.tabs ?? m.level.p.tabs }
        mk = m.text || undefined
        mkStyle = { ...markR, ...m.level.r }
      }
    }
    const blocks: Block[] = []
    let cur: Para = newPara()
    function newPara(): Para {
      return {
        kind: 'para', tag: 'p', inlines: [], align: pp.align, indent: pp.left || undefined, right: pp.right || undefined,
        firstLine: pp.firstLine || undefined, before: pp.before ?? 0, after: pp.after ?? 0, line: pp.line, lineExact: pp.lineExact,
        tabs: pp.tabs, bg: pp.bg, keepNext: pp.keepNext, pageBreakBefore: pp.pageBreakBefore,
      }
    }
    const flush = (force = false) => {
      if (cur.inlines.some((i) => i.text) || cur.marker || force) blocks.push(cur)
      cur = { ...newPara(), before: 0, firstLine: cur.marker ? pp.firstLine : undefined, pageBreakBefore: false }
    }
    if (mk) {
      cur.marker = mk
      // Word puts a tab after the marker; with no hanging indent, the text follows the marker.
      if (!pp.firstLine || pp.firstLine >= 0) cur.inlines.push({ text: mk + ' ', style: style(mkStyle!) })
      if (!pp.firstLine || pp.firstLine >= 0) cur.marker = undefined
      else cur.inlines = []
    }

    function style(r: RProps): Style {
      const s: Style = { bold: r.bold, italic: r.italic, underline: r.underline, strike: r.strike, size: r.size, color: r.color, highlight: r.highlight, vert: r.vert, link: r.link }
      const fam = familyOf(fontName(r.font))
      if (fam && fam !== docFamily) s.family = fam
      return s
    }
    const text = (t: string, r: RProps) => {
      if (r.hidden || !t) return
      if (r.caps) t = t.toUpperCase()
      const s = style(r)
      const last = cur.inlines[cur.inlines.length - 1]
      if (last && !last.field && JSON.stringify(last.style) === JSON.stringify(s)) last.text += t
      else cur.inlines.push({ text: t, style: s })
    }

    // Complex fields: PAGE/NUMPAGES become live fields; other fields show their cached result.
    const fields: { instr: string; sep: boolean }[] = []
    const inHiddenField = () => fields.some((f) => f.sep && /^\s*(PAGE|NUMPAGES|SECTIONPAGES)\b/.test(f.instr))

    const drawing = async (d: Element, rels: Map<string, string>) => {
      const ext = desc(d, 'extent')[0]
      const w = ext ? Number(ext.getAttribute('cx')) / 12700 : undefined
      const h = ext ? Number(ext.getAttribute('cy')) / 12700 : undefined
      // Text boxes (shapes with text), possibly inside groups.
      const boxes = desc(d, 'txbx').map((t) => kid(t, 'txbxContent')).filter(Boolean) as Element[]
      if (boxes.length) {
        for (const tb of boxes) {
          const shape = (tb.parentNode?.parentNode as Element | null)
          const spPr = kid(shape, 'spPr')
          const fill = hexColor(path(spPr, 'solidFill', 'srgbClr')?.getAttribute('val'))
          const ln = kid(spPr, 'ln')
          const lineColor = ln && !kid(ln, 'noFill') ? hexColor(path(ln, 'solidFill', 'srgbClr')?.getAttribute('val')) ?? '#000000' : undefined
          const sub: Block[] = []
          const saved = prevPara
          prevPara = undefined
          await body(kids(tb), { rels, out: sub })
          prevPara = saved
          const box: Table = { kind: 'table', rows: [{ cells: [{ blocks: sub, bg: fill }], height: boxes.length === 1 ? h : undefined }], widths: w ? [w] : undefined, borders: !!lineColor, borderColor: lineColor, pad: [3.6, 7.2] }
          flush(); blocks.push(box)
        }
        return
      }
      if (desc(d, 'chart').length) { skipped++; return }
      for (const blip of desc(d, 'blip')) {
        const img = await image(rels.get(ra(blip, 'embed') ?? ''))
        if (!img) { skipped++; continue }
        flush()
        blocks.push({ kind: 'image', image: img, width: w, height: h, align: pp.align === 'justify' ? undefined : pp.align })
        break
      }
    }

    const pict = async (c: Element, rels: Map<string, string>) => {
      const tb = desc(c, 'txbxContent')[0]
      if (tb) {
        const sub: Block[] = []
        const saved = prevPara
        prevPara = undefined
        await body(kids(tb), { rels, out: sub })
        prevPara = saved
        flush(); blocks.push({ kind: 'table', rows: [{ cells: [{ blocks: sub }] }], borders: true, pad: [3.6, 7.2] })
        return
      }
      const id = desc(c, 'imagedata')[0]
      const img = id ? await image(rels.get(ra(id, 'id') ?? '')) : null
      if (img) { flush(); blocks.push({ kind: 'image', image: img, align: pp.align === 'justify' ? undefined : pp.align }) } else if (id) skipped++
    }

    const runs = async (els: Element[], link?: string, rels = ctx.rels): Promise<void> => {
      for (const e of els) {
        switch (e.localName) {
          case 'r': {
            const rPr = kid(e, 'rPr')
            const r: RProps = { ...readR(rPr, rStyle(wa(kid(rPr, 'rStyle'), 'val') ?? undefined, { ...st.r })), link }
            for (const c of kids(e)) {
              switch (c.localName) {
                case 't': if (!inHiddenField()) text(c.textContent ?? '', r); break
                case 'tab': if (!inHiddenField()) text('\t', r); break
                case 'br': {
                  const type = wa(c, 'type')
                  if (type === 'page') { flush(); blocks.push({ kind: 'pagebreak' }) }
                  else if (type === 'column') { flush(); blocks.push({ kind: 'columnbreak' }) }
                  else text('\n', r)
                  break
                }
                case 'cr': text('\n', r); break
                case 'noBreakHyphen': text('-', r); break
                case 'sym': { const ch = wa(c, 'char'); if (ch) text(symbolChar(String.fromCharCode(parseInt(ch, 16))), r); break }
                case 'fldChar': {
                  const t = wa(c, 'fldCharType')
                  if (t === 'begin') fields.push({ instr: '', sep: false })
                  else if (t === 'separate') { const f = fields[fields.length - 1]; if (f) { f.sep = true; const m = /^\s*(PAGE|NUMPAGES|SECTIONPAGES)\b/.exec(f.instr); if (m) cur.inlines.push({ text: '', style: style(r), field: m[1] === 'PAGE' ? 'page' : 'pages' }) } }
                  else if (t === 'end') {
                    const f = fields.pop()
                    // A field without a separator (no cached result) that is a page field.
                    if (f && !f.sep) { const m = /^\s*(PAGE|NUMPAGES|SECTIONPAGES)\b/.exec(f.instr); if (m) cur.inlines.push({ text: '', style: style(r), field: m[1] === 'PAGE' ? 'page' : 'pages' }) }
                  }
                  break
                }
                case 'instrText': { const f = fields[fields.length - 1]; if (f && !f.sep) f.instr += c.textContent ?? ''; break }
                case 'footnoteReference': {
                  const id = wa(c, 'id') ?? ''
                  const el = footnoteBodies.get(id)
                  if (el) { const n = footnotes.length + 1; footnotes.push({ n, el }); text(String(n), { ...r, vert: 'sup' }) }
                  break
                }
                case 'drawing': await drawing(c, rels); break
                case 'pict': case 'object': await pict(c, rels); break
                case 'AlternateContent': {
                  const choice = kid(c, 'Choice')
                  const pick = choice && desc(choice, 'drawing').length ? choice : kid(c, 'Fallback') ?? choice
                  for (const x of kids(pick)) {
                    if (x.localName === 'drawing') await drawing(x, rels)
                    else if (x.localName === 'pict') await pict(x, rels)
                  }
                  break
                }
              }
            }
            break
          }
          case 'hyperlink': {
            const id = ra(e, 'id')
            const target = id ? rels.get(`ext:${id}`) : undefined
            await runs(kids(e), target ?? link, rels)
            break
          }
          case 'fldSimple': {
            const instr = wa(e, 'instr') ?? ''
            const m = /^\s*(PAGE|NUMPAGES|SECTIONPAGES)\b/.exec(instr)
            if (m) cur.inlines.push({ text: '', style: style(st.r), field: m[1] === 'PAGE' ? 'page' : 'pages' })
            else await runs(kids(e), link, rels)
            break
          }
          case 'ins': case 'smartTag': case 'customXml': case 'sdt': case 'moveTo': case 'sdtContent': case 'bdo': case 'dir':
            await runs(e.localName === 'sdt' ? kids(kid(e, 'sdtContent')) : kids(e), link, rels)
            break
          case 'oMath': case 'oMathPara': text(desc(e, 't').map((t) => t.textContent).join(''), st.r); break
          case 'AlternateContent': await runs(kids(kid(e, 'Choice') ?? kid(e, 'Fallback')), link, rels); break
        }
      }
    }
    await runs(kids(pEl))
    // The paragraph that only carries a section break takes no room.
    if (path(pEl, 'pPr', 'sectPr') && !blocks.length && !cur.inlines.some((i) => i.text || i.field) && !cur.marker) return
    if (!cur.inlines.length) cur.inlines.push({ text: '', style: { size: markR.size } })
    flush(blocks.length === 0 || cur.inlines.some((i) => i.text) || !!cur.marker)
    // Empty paragraphs keep their height through the paragraph mark's size.
    for (const b of blocks) if (b.kind === 'para' && !b.inlines.some((i) => i.text || i.field)) b.inlines = [{ text: '', style: { size: markR.size } }]

    // Word adds space after and before (contextual spacing drops it between paragraphs of one style).
    const firstPara = blocks.find((b): b is Para => b.kind === 'para')
    if (firstPara && prevPara && ctx.out[ctx.out.length - 1] === prevPara.para) {
      if (pp.contextual && prevPara.contextual && prevPara.style === styleId) { prevPara.para.after = 0; firstPara.before = 0 }
      else { prevPara.para.after = (prevPara.para.after ?? 0) + (firstPara.before ?? 0); firstPara.before = 0 }
    }
    ctx.out.push(...blocks)
    // A bottom border (as under the Title style) is drawn as a rule.
    const bdr = kid(kid(pPr, 'pBdr'), 'bottom') ?? chain(styleId ?? defaultPara).map((d) => kid(kid(d.p, 'pBdr'), 'bottom')).filter(Boolean).pop()
    if (bdr && !['nil', 'none'].includes(wa(bdr, 'val') ?? 'none')) ctx.out.push({ kind: 'hr' })
    const lastPara = [...blocks].reverse().find((b): b is Para => b.kind === 'para')
    prevPara = lastPara && blocks[blocks.length - 1] === lastPara ? { para: lastPara, style: styleId, contextual: pp.contextual } : undefined
  }

  const table = async (tbl: Element, ctx: Ctx): Promise<Table | undefined> => {
    const tblPr = kid(tbl, 'tblPr')
    const styleId = wa(kid(tblPr, 'tblStyle'), 'val') ?? undefined
    const styleTbl = chain(styleId).map((d) => d.tbl).filter(Boolean) as Element[]
    const borderSrc = kid(tblPr, 'tblBorders') ?? styleTbl.map((t) => kid(t, 'tblBorders')).filter(Boolean).pop()
    const hasBorder = (b?: Element) => !!b && kids(b).some((x) => !['nil', 'none'].includes(wa(x, 'val') ?? 'none'))
    const borderColor = borderSrc ? hexColor(wa(kids(borderSrc).find((x) => hexColor(wa(x, 'color'))), 'color')) : undefined
    const cellMar = kid(tblPr, 'tblCellMar') ?? styleTbl.map((t) => kid(t, 'tblCellMar')).filter(Boolean).pop()
    const padH = twip(wa(kid(cellMar, 'left') ?? kid(cellMar, 'start'), 'w')) ?? 5.4
    const widths = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => twip(wa(g, 'w')) ?? 0)
    const jc = wa(kid(tblPr, 'jc'), 'val')
    const rows: Row[] = []
    let anyCellBorders = false
    const saved = prevPara
    for (const tr of kids(tbl, 'tr')) {
      const trPr = kid(tr, 'trPr')
      const cells: Cell[] = []
      for (const tc of kids(tr).flatMap((x) => (x.localName === 'sdt' ? kids(kid(x, 'sdtContent')) : [x])).filter((x) => x.localName === 'tc')) {
        const tcPr = kid(tc, 'tcPr')
        const sub: Block[] = []
        prevPara = undefined
        const vm = kid(tcPr, 'vMerge')
        if (!(vm && (wa(vm, 'val') ?? 'continue') === 'continue')) await body(kids(tc), { rels: ctx.rels, out: sub })
        if (hasBorder(kid(tcPr, 'tcBorders'))) anyCellBorders = true
        const va = wa(kid(tcPr, 'vAlign'), 'val')
        cells.push({
          blocks: sub, colspan: Number(wa(kid(tcPr, 'gridSpan'), 'val') ?? 1) || undefined,
          bg: hexColor(wa(kid(tcPr, 'shd'), 'fill')), vAlign: va === 'center' ? 'center' : va === 'bottom' ? 'bottom' : undefined,
        })
      }
      const hr = kid(trPr, 'trHeight')
      rows.push({ cells, header: on(kid(trPr, 'tblHeader')) || undefined, height: hr && wa(hr, 'hRule') !== 'auto' ? twip(wa(hr, 'val')) : undefined })
    }
    prevPara = saved
    if (!rows.length) return
    prevPara = undefined
    return {
      kind: 'table', rows, widths: widths.length ? widths : undefined, borders: hasBorder(borderSrc) || anyCellBorders,
      borderColor, align: jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : undefined, pad: [1, padH],
      indent: twip(wa(kid(tblPr, 'tblInd'), 'w')) || undefined,
    }
  }

  // External hyperlink targets live in the rels too.
  const extRels = async (part: string) => {
    const map = await relsOf(zip, parser, part)
    const s = await zip.file(part.replace(/([^/]+)$/, '_rels/$1.rels'))?.async('string')
    if (s) for (const r of desc(parser.parseFromString(s, 'application/xml'), 'Relationship')) if (r.getAttribute('TargetMode') === 'External') map.set(`ext:${r.getAttribute('Id')}`, r.getAttribute('Target') ?? '')
    return map
  }
  const rels = await extRels('word/document.xml')

  const cols = (sp?: Element) => { const c = kid(sp, 'cols'); return { count: Number(wa(c, 'num') ?? 1) || 1, gap: twip(wa(c, 'space')) ?? 36 } }
  // Body. Sections end at a paragraph's sectPr; the next section's own sectPr says whether it starts
  // on a new page and how many columns it has.
  const bodyEl = desc(main, 'body')[0]
  const last = kid(bodyEl, 'sectPr')
  const sectPrs = [...kids(bodyEl, 'p').map((p) => path(p, 'pPr', 'sectPr')).filter(Boolean) as Element[], ...(last ? [last] : [])]
  const sections = sectPrs.map((sectPr) => ({ sectPr }))
  const blocks: Block[] = []
  let secIndex = 0
  await body(kids(bodyEl), { rels, out: blocks }, () => {
    const cur = sectPrs[secIndex], next = sectPrs[++secIndex]
    if (!next) return
    const type = wa(kid(next, 'type'), 'val') ?? 'nextPage'
    if (type !== 'continuous') blocks.push({ kind: 'pagebreak' })
    const a = cols(cur), b = cols(next)
    if (a.count !== b.count) blocks.push({ kind: 'columns', ...b })
    else if (type !== 'continuous' && b.count > 1) blocks.push({ kind: 'columns', ...b })
  })

  const pageOf = (sp?: Element): PageSpec => {
    const sz = kid(sp, 'pgSz'), mar = kid(sp, 'pgMar')
    const width = twip(wa(sz, 'w')) ?? 595.3, height = twip(wa(sz, 'h')) ?? 841.9
    return {
      width, height, margin: 72,
      top: Math.abs(twip(wa(mar, 'top')) ?? 72), bottom: Math.abs(twip(wa(mar, 'bottom')) ?? 72),
      left: twip(wa(mar, 'left') ?? wa(mar, 'start')) ?? 72, right: twip(wa(mar, 'right') ?? wa(mar, 'end')) ?? 72,
      header: twip(wa(mar, 'header')) ?? 36, footer: twip(wa(mar, 'footer')) ?? 36,
    }
  }

  // Headers and footers (first section that defines them; first-page variants with titlePg).
  const hf = async (kind: 'header' | 'footer', type: 'default' | 'first') => {
    for (const s of sections) {
      const ref = kids(s.sectPr, `${kind}Reference`).find((r) => (wa(r, 'type') ?? 'default') === type)
      const target = ref ? rels.get(ra(ref, 'id') ?? '') : undefined
      if (!target) continue
      const part = await xml(target)
      if (!part) continue
      const out: Block[] = []
      const saved = prevPara
      prevPara = undefined
      await body(kids(part.documentElement), { rels: await extRels(target), out })
      prevPara = saved
      return out
    }
  }
  const titlePg = sections.some((s) => kid(s.sectPr, 'titlePg') && on(kid(s.sectPr, 'titlePg')))

  const flow: FlowDoc = {
    blocks: [], page: pageOf(last ?? sectPrs[0]), size: defR.size ?? 10,
    family: docFamily,
    header: await hf('header', 'default'), footer: await hf('footer', 'default'),
  }
  if (titlePg) { flow.firstHeader = (await hf('header', 'first')) ?? []; flow.firstFooter = (await hf('footer', 'first')) ?? [] }
  flow.blocks = blocks
  const c0 = cols(sectPrs[0])
  if (c0.count > 1) flow.columns = c0
  // Footnotes at the end, under a rule.
  if (footnotes.length) {
    flow.blocks.push({ kind: 'hr' })
    for (const f of footnotes) {
      const out: Block[] = []
      prevPara = undefined
      await body(kids(f.el), { rels, out })
      const p = out.find((b): b is Para => b.kind === 'para')
      if (p) p.inlines.unshift({ text: `${f.n} `, style: { vert: 'sup', size: p.inlines[0]?.style?.size } })
      flow.blocks.push(...out)
    }
  }
  const title = (await zip.file('docProps/core.xml')?.async('string'))?.match(/<dc:title>([^<]*)<\/dc:title>/)?.[1]
  if (title) flow.title = title
  return { flow, skipped }
}
