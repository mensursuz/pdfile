import { drawChart } from './chart'
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, PDFString, degrees, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib'
import type { Face } from '@/lib/fonts'
import { faceOf, facesUsed, type FaceSet } from './faces'
import { A4, type Align, type Block, type Family, type FlowDoc, type FlowImage, type Inline, type Para, type ParaTag, type Style, type Tab, type Table } from './types'

type Fonts = { regular: PDFFont; bold: PDFFont }
export type Ctx = {
  doc: PDFDocument; base: number; images: Map<FlowImage, PDFImage>; pageH: number
  fonts: Fonts
  /** The font for a run's style, and whether it has to be slanted (no italic face). */
  font?: (st: Style) => { font: PDFFont; slant: boolean }
}

/** One unbreakable piece of the flow: a line of text, an image, a table row. */
type Item = {
  h: number
  before: number
  after: number
  draw: (page: PDFPage, x: number, top: number) => void
  pageBreak?: boolean
  columnBreak?: boolean
  keepWithNext?: boolean
  /** Table header rows to repeat when this row starts a new page. */
  repeat?: Item[]
}

const TAG: Record<ParaTag, { scale: number; bold?: boolean; italic?: boolean; before: number; after: number; color?: string }> = {
  h1: { scale: 2, bold: true, before: 16, after: 8 },
  h2: { scale: 1.6, bold: true, before: 14, after: 6 },
  h3: { scale: 1.35, bold: true, before: 12, after: 5 },
  h4: { scale: 1.15, bold: true, before: 10, after: 4 },
  h5: { scale: 1, bold: true, before: 8, after: 4 },
  h6: { scale: 0.9, bold: true, before: 8, after: 4, color: '#444444' },
  p: { scale: 1, before: 0, after: 7 },
  li: { scale: 1, before: 0, after: 3 },
  pre: { scale: 0.85, before: 4, after: 8 },
  quote: { scale: 1, italic: true, before: 4, after: 8, color: '#444444' },
}

export const LINE = 1.35
export const ASCENT = 1.07
const TAB = 36

export function color(hex?: string) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex ?? '')
  if (!m) return rgb(0.07, 0.07, 0.07)
  const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]
  return rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255)
}

export type Tok = { text: string; font: PDFFont; size: number; style: Style; w: number; space?: boolean; br?: boolean; tab?: boolean; slant?: boolean; rise?: number }

const sameStyle = (a: Tok, b: Tok) => a.font === b.font && a.size === b.size && a.style.color === b.style.color && a.rise === b.rise && a.slant === b.slant &&
  !!a.style.underline === !!b.style.underline && !!a.style.strike === !!b.style.strike && a.style.link === b.style.link && a.style.highlight === b.style.highlight

/** Characters the font has no glyph for would draw as boxes; leave them out of measuring/drawing safely. */
export function safeWidth(font: PDFFont, text: string, size: number) {
  try { return font.widthOfTextAtSize(text, size) } catch { return text.length * size * 0.5 }
}

function fontFor(ctx: Ctx, st: Style) {
  if (ctx.font) return ctx.font(st)
  return { font: st.bold ? ctx.fonts.bold : ctx.fonts.regular, slant: !!st.italic }
}

export function tokenize(inlines: Inline[], tag: ParaTag, ctx: Ctx, baseOverride?: number): Tok[] {
  const spec = TAG[tag]
  const base = (baseOverride ?? ctx.base) * spec.scale
  const pre = tag === 'pre'
  const toks: Tok[] = []
  for (const inl of inlines) {
    const st: Style = { ...inl.style, bold: inl.style?.bold || spec.bold, italic: inl.style?.italic || spec.italic, color: inl.style?.color ?? spec.color, mono: inl.style?.mono || pre }
    const { font, slant } = fontFor(ctx, st)
    let size = st.size ?? base
    let rise: number | undefined
    if (st.vert) { rise = st.vert === 'sup' ? size * 0.33 : -size * 0.12; size *= 0.65 }
    for (const part of inl.text.split(pre ? /(\n|\t| )/ : /(\n|\t|[^\S\t\n]+)/)) {
      if (!part) continue
      const common = { font, size, style: st, slant, rise }
      if (part === '\n') toks.push({ ...common, text: '', w: 0, br: true })
      else if (part === '\t') toks.push({ ...common, text: '', w: 0, tab: true })
      else if (/^\s+$/.test(part)) toks.push({ ...common, text: ' ', w: safeWidth(font, ' ', size), space: true })
      else toks.push({ ...common, text: part, w: safeWidth(font, part, size) })
    }
  }
  return toks
}

/** Width a left tab takes when it starts at `pos` (pt from the line's start; `origin` = the line's offset from the margin). */
function tabWidth(pos: number, tabs: Tab[] | undefined, origin: number) {
  const abs = pos + origin
  const stop = tabs?.find((t) => t.pos > abs + 0.5)
  const next = stop ? stop.pos : (Math.floor(abs / TAB) + 1) * TAB
  return Math.max(2, next - abs)
}

/** Break tokens into lines; `avail` may differ per line (first-line indents). */
export function wrap(toks: Tok[], avail: number | ((line: number) => number), pre: boolean, tabs?: Tab[], tabOrigin?: (line: number) => number): Tok[][] {
  const width = typeof avail === 'number' ? () => avail : avail
  const lines: Tok[][] = []
  let line: Tok[] = []
  let w = 0
  const push = () => {
    while (!pre && line.length && line[line.length - 1].space) line.pop()
    lines.push(line); line = []; w = 0
  }
  for (const t0 of toks) {
    if (t0.br) { push(); continue }
    const t = t0.tab ? { ...t0, w: tabWidth(w, tabs, tabOrigin?.(lines.length) ?? 0) } : t0
    const av = width(lines.length)
    if (t.space) {
      if (!line.length && !pre) continue
      line.push(t); w += t.w
      continue
    }
    if (w + t.w > av && line.some((x) => !x.space)) push()
    if (t.w > av && !t.tab) {
      // A word wider than the line: break it by characters.
      let part = ''
      for (const ch of t.text) {
        const nw = safeWidth(t.font, part + ch, t.size)
        if (part && nw > width(lines.length)) {
          line.push({ ...t, text: part, w: safeWidth(t.font, part, t.size) }); push(); part = ''
        }
        part += ch
      }
      if (part) { const pw = safeWidth(t.font, part, t.size); line.push({ ...t, text: part, w: pw }); w += pw }
      continue
    }
    line.push(t); w += t.w
  }
  if (line.length || !lines.length) push()
  return lines
}

/** Resolve tab widths on a finished line: left, centre and right stops. */
function placeTabs(toks: Tok[], tabs: Tab[] | undefined, origin: number) {
  if (!toks.some((t) => t.tab)) return toks
  const out = toks.map((t) => ({ ...t }))
  let pos = 0
  for (let i = 0; i < out.length; i++) {
    const t = out[i]
    if (!t.tab) { pos += t.w; continue }
    const abs = pos + origin
    const stop = tabs?.find((s) => s.pos > abs + 0.5)
    let seg = 0
    for (let k = i + 1; k < out.length && !out[k].tab; k++) seg += out[k].w
    if (!stop || stop.align === 'left') t.w = tabWidth(pos, tabs, origin)
    else t.w = Math.max(0, stop.pos - abs - (stop.align === 'right' ? seg : seg / 2))
    pos += t.w
  }
  return out
}

function addLink(ctx: Ctx, page: PDFPage, x: number, y: number, w: number, h: number, uri: string) {
  if (!/^(https?:|mailto:)/i.test(uri)) return
  const annot = ctx.doc.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [x, y, x + w, y + h], Border: [0, 0, 0],
    A: { Type: 'Action', S: 'URI', URI: PDFString.of(uri) },
  })
  page.node.addAnnot(ctx.doc.context.register(annot))
}

const baselineIn = (top: number, size: number, lineH: number) => top - (lineH - size * LINE) / 2 - size * ASCENT - (size * (LINE - ASCENT - 0.2)) / 2

/** Draw one line. `lineH` is the line's height (default size × LINE). */
export function drawLine(ctx: Ctx, page: PDFPage, toks: Tok[], x: number, top: number, avail: number, align: Align, last: boolean, size: number, lineH?: number) {
  const width = toks.reduce((n, t) => n + t.w, 0)
  const extra = Math.max(0, avail - width)
  const spaces = toks.filter((t) => t.space).length
  const justify = align === 'justify' && !last && spaces > 0 && !toks.some((t) => t.tab)
  let cx = x + (align === 'center' ? extra / 2 : align === 'right' ? extra : 0)
  const gap = justify ? extra / spaces : 0
  const baseline = baselineIn(top, size, lineH ?? size * LINE)
  // Merge neighbours with the same style into one text run (not when justifying).
  const runs: Tok[][] = []
  for (const t of toks) {
    const last = runs[runs.length - 1]
    if (last && !justify && !t.tab && !last[last.length - 1].tab && sameStyle(last[last.length - 1], t)) last.push(t)
    else runs.push([t])
  }
  for (const run of runs) {
    const t0 = run[0]
    const text = run.map((t) => t.text).join('')
    const tw = run.reduce((n, t) => n + t.w, 0)
    const w = tw + (justify && t0.space ? gap : 0)
    if (t0.style.highlight && !t0.tab) page.drawRectangle({ x: cx, y: baseline - t0.size * 0.25, width: w, height: t0.size * 1.2, color: color(t0.style.highlight) })
    if (!t0.tab && !(t0.space && run.length === 1)) {
      const c = color(t0.style.color ?? (t0.style.link ? '#1d4ed8' : undefined))
      const y = baseline + (t0.rise ?? 0)
      try {
        // Faux italic (no italic face): pdf-lib's ySkew sets Tm c = tan(angle), slanting glyphs to the right.
        page.drawText(text, { x: cx, y, size: t0.size, font: t0.font, color: c, ySkew: t0.slant ? degrees(12) : undefined })
      } catch { /* a glyph the font can't encode: skip the run */ }
      if (t0.style.underline || t0.style.link) page.drawLine({ start: { x: cx, y: y - t0.size * 0.12 }, end: { x: cx + tw, y: y - t0.size * 0.12 }, thickness: t0.size * 0.05, color: c })
      if (t0.style.strike) page.drawLine({ start: { x: cx, y: y + t0.size * 0.3 }, end: { x: cx + tw, y: y + t0.size * 0.3 }, thickness: t0.size * 0.05, color: c })
      if (t0.style.link) addLink(ctx, page, cx, y - t0.size * 0.25, tw, t0.size * 1.2, t0.style.link)
    }
    cx += w
  }
}

function paraItems(p: Para, width: number, ctx: Ctx, base?: number): Item[] {
  const spec = TAG[p.tag]
  const size = (base ?? ctx.base) * spec.scale
  const indent = (p.indent ?? 0) + (p.tag === 'li' ? 18 : 0) + (p.tag === 'quote' ? 14 : 0)
  const right = p.right ?? 0
  const first = p.firstLine ?? 0
  // A hanging marker sits in the hanging indent; the first line's text starts at the indent.
  const hangingMarker = !!p.marker && first < 0
  const firstOff = hangingMarker ? 0 : first
  const avail = Math.max(20, width - indent - right - (p.tag === 'pre' ? 8 : 0))
  const toks = tokenize(p.inlines.map((i) => (i.field ? { ...i, text: '' } : i)), p.tag, ctx, base)
  const lines = wrap(toks, (n) => Math.max(20, avail - (n === 0 ? firstOff : 0)), p.tag === 'pre', p.tabs, (n) => indent + (n === 0 ? firstOff : 0))
  const heading = /^h\d$/.test(p.tag)
  const items: Item[] = lines.map((line0, i) => {
    const off = i === 0 ? firstOff : 0
    const line = placeTabs(line0, p.tabs, indent + off)
    const ls = Math.max(line.length ? 0 : size, ...line.map((t) => t.size), p.inlines.length ? 0 : size)
    const lsz = ls || size
    const h = p.lineExact ?? (p.line ? lsz * 1.17 * p.line : lsz * LINE)
    return {
      h,
      before: i === 0 ? p.before ?? spec.before : 0,
      after: i === lines.length - 1 ? p.after ?? spec.after : 0,
      keepWithNext: heading || (!!p.keepNext && i === lines.length - 1),
      draw: (page, x, top) => {
        if (p.bg) page.drawRectangle({ x: x + indent, y: top - h, width: width - indent - right, height: h, color: color(p.bg) })
        if (p.tag === 'pre') page.drawRectangle({ x: x + indent, y: top - h, width: width - indent, height: h, color: rgb(0.96, 0.96, 0.97) })
        if (p.tag === 'quote') page.drawRectangle({ x: x + indent - 10, y: top - h, width: 2.5, height: h, color: rgb(0.8, 0.8, 0.82) })
        if (i === 0 && p.marker) {
          const mst = line.find((t) => !t.space && !t.tab)?.style ?? p.inlines[0]?.style ?? {}
          const { font } = fontFor(ctx, { ...mst, bold: mst.bold || spec.bold, italic: false })
          const ms = mst.size ?? lsz
          const mw = safeWidth(font, p.marker, ms)
          const mx = hangingMarker ? x + indent + first : x + indent - 6 - mw
          try { page.drawText(p.marker, { x: mx, y: baselineIn(top, ms, h), size: ms, font, color: color(mst.color ?? spec.color) }) } catch { /* skip */ }
        }
        drawLine(ctx, page, line, x + indent + off + (p.tag === 'pre' ? 4 : 0), top, avail - off, p.align ?? 'left', i === lines.length - 1, lsz, h)
      },
    }
  })
  if (p.pageBreakBefore) items.unshift({ h: 0, before: 0, after: 0, pageBreak: true, draw: () => {} })
  return items
}

export async function embedImage(ctx: Ctx, image: FlowImage) {
  let img = ctx.images.get(image)
  if (!img) {
    img = image.kind === 'jpg' ? await ctx.doc.embedJpg(image.bytes) : await ctx.doc.embedPng(image.bytes)
    ctx.images.set(image, img)
  }
  return img
}

async function imageItem(b: Extract<Block, { kind: 'image' }>, width: number, ctx: Ctx): Promise<Item> {
  const img = await embedImage(ctx, b.image)
  let w = Math.min(width, b.width ?? b.image.width * 0.75)
  let h = b.height && b.width ? (b.height * w) / b.width : (w * b.image.height) / b.image.width
  const maxH = ctx.pageH * 0.95
  if (h > maxH) { w *= maxH / h; h = maxH }
  const dx = b.align === 'center' ? (width - w) / 2 : b.align === 'right' ? width - w : 0
  return { h, before: 4, after: 6, draw: (page, x, top) => page.drawImage(img, { x: x + dx, y: top - h, width: w, height: h }) }
}

function chartItem(b: Extract<Block, { kind: 'chart' }>, width: number, ctx: Ctx): Item {
  let w = Math.min(width, b.width), h = (b.height * w) / b.width
  const maxH = ctx.pageH * 0.95
  if (h > maxH) { w *= maxH / h; h = maxH }
  const dx = b.align === 'center' ? (width - w) / 2 : b.align === 'right' ? width - w : 0
  const fonts = { regular: ctx.font?.({}).font ?? ctx.fonts.regular, bold: ctx.font?.({ bold: true }).font ?? ctx.fonts.bold }
  return { h, before: 4, after: 6, draw: (page, x, top) => drawChart(page, b.chart, x + dx, top, w, h, fonts) }
}

/** Natural (one line) and minimum (longest word) widths of a cell's text. */
function cellWidths(blocks: Block[], ctx: Ctx, base: number): { min: number; max: number } {
  let min = 0, max = 0
  for (const b of blocks) {
    if (b.kind === 'para') {
      const toks = tokenize(b.inlines, b.tag, ctx, base)
      let line = 0
      for (const t of toks) {
        if (t.br) { max = Math.max(max, line); line = 0; continue }
        line += t.tab ? TAB : t.w
        if (!t.space) min = Math.max(min, t.w)
      }
      const extra = (b.indent ?? 0) + (b.tag === 'li' ? 18 : 0)
      max = Math.max(max, line + extra)
    } else if (b.kind === 'image') {
      const w = b.width ?? b.image.width * 0.75
      min = Math.max(min, Math.min(w, 60)); max = Math.max(max, w)
    } else if (b.kind === 'table') { min = Math.max(min, 80); max = Math.max(max, 300) }
  }
  return { min, max: Math.max(max, min) }
}

const stackHeight = (items: Item[]) => items.reduce((n, it, i) => n + (i ? Math.max(it.before, items[i - 1].after) : 0) + it.h, 0)
function drawStack(page: PDFPage, items: Item[], x: number, top: number) {
  let y = top
  items.forEach((it, i) => {
    if (i) y -= Math.max(it.before, items[i - 1].after)
    it.draw(page, x, y)
    y -= it.h
  })
}

async function tableItems(t: Table, width: number, ctx: Ctx): Promise<Item[]> {
  const base = t.size ?? ctx.base
  const [padV, padH] = t.pad ?? [4, 4]
  const ncols = Math.max(1, t.widths?.length ?? 0, ...t.rows.map((r) => r.cells.reduce((n, c) => n + (c.colspan ?? 1), 0)))
  const avail = width - (t.indent ?? 0)
  let widths: number[]
  if (t.widths && t.widths.length === ncols && t.widths.every((w) => w >= 0)) {
    let fixed = t.widths
    if (t.fitWords) {
      // Widen a column that cannot hold its longest word (Excel would show ### there).
      fixed = [...fixed]
      for (const r of t.rows) {
        let col = 0
        for (const c of r.cells) {
          if ((c.colspan ?? 1) === 1 && col < ncols && fixed[col] > 0) fixed[col] = Math.max(fixed[col], cellWidths(c.blocks, ctx, base).min + 2 * padH)
          col += c.colspan ?? 1
        }
      }
    }
    const sum = fixed.reduce((a, b) => a + b, 0)
    widths = sum > avail ? fixed.map((w) => (w / sum) * avail) : fixed
  } else {
    const min = new Array(ncols).fill(12), max = new Array(ncols).fill(12)
    for (const r of t.rows) {
      let col = 0
      for (const c of r.cells) {
        const span = c.colspan ?? 1
        if (span === 1 && col < ncols) {
          const m = cellWidths(c.blocks, ctx, base)
          min[col] = Math.max(min[col], m.min + 2 * padH)
          max[col] = Math.max(max[col], m.max + 2 * padH)
        }
        col += span
      }
    }
    const sumMin = min.reduce((a, b) => a + b, 0), sumMax = max.reduce((a, b) => a + b, 0)
    if (sumMax <= avail) widths = max.map((m) => (m / sumMax) * avail)
    else if (sumMin >= avail) widths = min.map((m) => (m / sumMin) * avail)
    else widths = min.map((m, i) => m + ((max[i] - m) / (sumMax - sumMin)) * (avail - sumMin))
  }
  const total = widths.reduce((a, b) => a + b, 0)
  const offset = (t.indent ?? 0) + (t.align === 'center' ? (avail - total) / 2 : t.align === 'right' ? avail - total : 0)
  const border = t.borderColor ? color(t.borderColor) : rgb(0.6, 0.6, 0.63)

  const headers: Item[] = []
  const out: Item[] = []
  for (const r of t.rows) {
    let col = 0
    const cells: { x: number; w: number; items: Item[]; bg?: string; vAlign?: string }[] = []
    for (const c of r.cells) {
      if (col >= ncols) break
      const span = Math.max(1, Math.min(c.colspan ?? 1, ncols - col))
      const cx = widths.slice(0, col).reduce((a, b) => a + b, 0)
      const cw = widths.slice(col, col + span).reduce((a, b) => a + b, 0)
      const header = c.header || r.header
      const blocks = header
        ? c.blocks.map((b) => (b.kind === 'para' ? { ...b, inlines: b.inlines.map((i) => ({ ...i, style: { ...i.style, bold: true } })) } : b))
        : c.blocks
      const items = await blockItems(blocks.map((b) => (b.kind === 'para' && c.align && !b.align ? { ...b, align: c.align } : b)), Math.max(4, cw - 2 * padH), ctx, base)
      cells.push({ x: cx, w: cw, items, bg: c.bg ?? (header && !t.widths ? '#f1f1f3' : undefined), vAlign: c.vAlign })
      col += span
    }
    const h = Math.max(r.height ?? 0, base * LINE + 2 * padV, ...cells.map((c) => stackHeight(c.items) + 2 * padV))
    const item: Item = {
      h, before: 0, after: 0,
      draw: (page, x, top) => {
        for (const c of cells) {
          const cx = x + offset + c.x
          if (c.bg) page.drawRectangle({ x: cx, y: top - h, width: c.w, height: h, color: color(c.bg) })
          const sh = stackHeight(c.items)
          const dy = c.vAlign === 'center' ? (h - 2 * padV - sh) / 2 : c.vAlign === 'bottom' ? h - 2 * padV - sh : 0
          drawStack(page, c.items, cx + padH, top - padV - Math.max(0, dy))
          if (t.borders !== false) page.drawRectangle({ x: cx, y: top - h, width: c.w, height: h, borderColor: border, borderWidth: 0.5 })
        }
      },
    }
    if (r.header || (r.cells.length && r.cells.every((c) => c.header))) headers.push(item)
    else if (headers.length) item.repeat = headers
    out.push(item)
  }
  if (out.length) { out[0].before = 6; out[out.length - 1].after = 10 }
  return out
}

async function blockItems(blocks: Block[], width: number, ctx: Ctx, base?: number): Promise<Item[]> {
  const out: Item[] = []
  for (const b of blocks) {
    switch (b.kind) {
      case 'para': out.push(...paraItems(b, width, ctx, base)); break
      case 'image': out.push(await imageItem(b, width, ctx)); break
      case 'chart': out.push(chartItem(b, width, ctx)); break
      case 'table': out.push(...(await tableItems(b, width, ctx))); break
      case 'hr': out.push({ h: 1, before: 8, after: 8, draw: (page, x, top) => page.drawLine({ start: { x, y: top }, end: { x: x + width, y: top }, thickness: 0.75, color: rgb(0.75, 0.75, 0.78) }) }); break
      case 'pagebreak': out.push({ h: 0, before: 0, after: 0, pageBreak: true, draw: () => {} }); break
      case 'columnbreak': out.push({ h: 0, before: 0, after: 0, columnBreak: true, draw: () => {} }); break
      case 'columns': break
    }
  }
  return out
}

const FALLBACK: Partial<Record<Face, Face[]>> = {
  'sans-b': ['sans'], 'sans-i': ['sans'], 'sans-bi': ['sans-b', 'sans'],
  serif: ['sans'], 'serif-b': ['sans-b', 'sans'], 'serif-i': ['serif', 'sans'], 'serif-bi': ['serif-b', 'sans-b', 'sans'],
  mono: ['sans'], 'mono-b': ['mono', 'sans-b', 'sans'],
}

/** Embed the faces a document uses; a missing face falls back to a near one (italics are then slanted). */
export async function embedFaces(doc: PDFDocument, faces: FaceSet, needed: Face[], family: Family = 'sans') {
  doc.registerFontkit(fontkit)
  const embedded = new Map<Face, PDFFont>()
  for (const f of new Set<Face>(['sans', ...needed])) {
    const bytes = faces[f]
    if (bytes) embedded.set(f, await doc.embedFont(bytes, { subset: false, features: { liga: false, clig: false, dlig: false } }))
  }
  const pick = (f: Face): { font: PDFFont; face: Face } => {
    for (const c of [f, ...(FALLBACK[f] ?? []), 'sans' as Face]) { const e = embedded.get(c); if (e) return { font: e, face: c } }
    throw new Error('no font')
  }
  const font = (st: Style) => {
    const got = pick(faceOf(st, family))
    return { font: got.font, slant: !!st.italic && !got.face.endsWith('i') }
  }
  return { font, fonts: { regular: pick(faceOf({}, family)).font, bold: pick(faceOf({ bold: true }, family)).font } }
}

const withFields = (blocks: Block[], page: number, pages: number): Block[] => blocks.map((b) => {
  if (b.kind === 'para') return { ...b, inlines: b.inlines.map((i) => (i.field ? { ...i, text: String(i.field === 'page' ? page : pages), field: undefined } : i)) }
  if (b.kind === 'table') return { ...b, rows: b.rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, blocks: withFields(c.blocks, page, pages) })) })) }
  return b
})

/** Lay a FlowDoc out on pages and return the PDF. `faces` holds the font files (at least "sans"). */
export async function layoutPdf(flow: FlowDoc, faces: FaceSet): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const spec = flow.page ?? A4
  const top = spec.top ?? spec.margin, bottom = spec.bottom ?? spec.margin
  const left = spec.left ?? spec.margin, right = spec.right ?? spec.margin
  const { font, fonts } = await embedFaces(doc, faces, facesUsed(flow), flow.family)
  const ctx: Ctx = { doc, base: flow.size ?? 11, images: new Map(), pageH: spec.height - top - bottom, fonts, font }
  if (flow.title) doc.setTitle(flow.title)
  doc.setProducer('pdfile')
  const contentW = spec.width - left - right

  // Split the flow at column changes.
  const segments: { count: number; gap: number; blocks: Block[] }[] = [{ count: flow.columns?.count ?? 1, gap: flow.columns?.gap ?? 36, blocks: [] }]
  for (const b of flow.blocks) {
    if (b.kind === 'columns') segments.push({ count: Math.max(1, Math.min(b.count, 6)), gap: b.gap ?? 36, blocks: [] })
    else segments[segments.length - 1].blocks.push(b)
  }

  const pageTop = spec.height - top
  let page = doc.addPage([spec.width, spec.height])
  let regionTop = pageTop
  let lowest = pageTop
  let y = pageTop
  let col = 0
  let first = true
  let prevAfter = 0
  let cols = 1, colW = contentW, gap = 0
  const newPage = () => {
    page = doc.addPage([spec.width, spec.height])
    regionTop = lowest = y = pageTop
    col = 0; first = true; prevAfter = 0
  }
  const nextColumn = () => {
    if (col < cols - 1) { col++; y = regionTop; first = true; prevAfter = 0 } else newPage()
  }
  const place = (it: Item) => {
    const before = first ? 0 : Math.max(prevAfter, it.before)
    y -= before
    it.draw(page, left + col * (colW + gap), y)
    y -= it.h
    lowest = Math.min(lowest, y)
    prevAfter = it.after
    first = false
  }

  for (const seg of segments) {
    if (!seg.blocks.length) continue
    // A new column layout starts below everything already on the page.
    if (lowest < pageTop) { regionTop = lowest - 6; y = regionTop; col = 0; first = true; prevAfter = 0 }
    cols = seg.count; gap = cols > 1 ? seg.gap : 0
    colW = (contentW - gap * (cols - 1)) / cols
    const items = await blockItems(seg.blocks, colW, ctx)
    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      if (it.pageBreak) { if (lowest < pageTop || !first) newPage(); continue }
      if (it.columnBreak) { nextColumn(); continue }
      const before = first ? 0 : Math.max(prevAfter, it.before)
      let need = before + it.h
      // Keep a heading with the line that follows it.
      const next = items[i + 1]
      if (it.keepWithNext && next && !next.pageBreak && !next.columnBreak && !next.keepWithNext) need += Math.max(it.after, next.before) + next.h
      if (!first && y - need < bottom) {
        nextColumn()
        if (it.repeat) for (const hdr of it.repeat) place(hdr)
      }
      place(it)
    }
  }

  // Headers and footers, with page numbers.
  const pages = doc.getPages()
  for (const [i, pg] of pages.entries()) {
    const head = i === 0 && flow.firstHeader ? flow.firstHeader : flow.header
    const foot = i === 0 && flow.firstFooter ? flow.firstFooter : flow.footer
    if (head?.length) {
      const items = await blockItems(withFields(head, i + 1, pages.length), contentW, ctx)
      drawStack(pg, items, left, spec.height - (spec.header ?? Math.min(36, top / 2)))
    }
    if (foot?.length) {
      const items = await blockItems(withFields(foot, i + 1, pages.length), contentW, ctx)
      drawStack(pg, items, left, (spec.footer ?? Math.min(36, bottom / 2)) + stackHeight(items))
    }
  }
  return doc.save()
}
