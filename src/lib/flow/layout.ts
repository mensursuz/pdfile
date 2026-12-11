import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, PDFString, degrees, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib'
import { A4, type Align, type Block, type FlowDoc, type FlowImage, type Inline, type Para, type ParaTag, type Style, type Table } from './types'

export type Fonts = { regular: PDFFont; bold: PDFFont }
export type Ctx = { doc: PDFDocument; fonts: Fonts; base: number; images: Map<FlowImage, PDFImage>; pageH: number }

/** One unbreakable piece of the flow: a line of text, an image, a table row. */
type Item = {
  h: number
  before: number
  after: number
  draw: (page: PDFPage, x: number, top: number) => void
  pageBreak?: boolean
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

export function color(hex?: string) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex ?? '')
  if (!m) return rgb(0.07, 0.07, 0.07)
  const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]
  return rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255)
}

export type Tok = { text: string; font: PDFFont; size: number; style: Style; w: number; space?: boolean; br?: boolean }

const sameStyle = (a: Tok, b: Tok) => a.font === b.font && a.size === b.size && a.style.color === b.style.color &&
  !!a.style.italic === !!b.style.italic && !!a.style.underline === !!b.style.underline && !!a.style.strike === !!b.style.strike && a.style.link === b.style.link

/** Characters the font has no glyph for would draw as boxes; leave them out of measuring/drawing safely. */
export function safeWidth(font: PDFFont, text: string, size: number) {
  try { return font.widthOfTextAtSize(text, size) } catch { return text.length * size * 0.5 }
}

export function tokenize(inlines: Inline[], tag: ParaTag, ctx: Ctx, baseOverride?: number): Tok[] {
  const spec = TAG[tag]
  const base = (baseOverride ?? ctx.base) * spec.scale
  const pre = tag === 'pre'
  const toks: Tok[] = []
  for (const inl of inlines) {
    const st: Style = { ...inl.style, bold: inl.style?.bold || spec.bold, italic: inl.style?.italic || spec.italic, color: inl.style?.color ?? spec.color }
    const font = st.bold ? ctx.fonts.bold : ctx.fonts.regular
    const size = st.size ?? base
    const text = pre ? inl.text.replace(/\t/g, '    ') : inl.text
    for (const part of text.split(pre ? /(\n| )/ : /(\n|\s+)/)) {
      if (!part) continue
      if (part === '\n') toks.push({ text: '', font, size, style: st, w: 0, br: true })
      else if (/^\s+$/.test(part)) toks.push({ text: ' ', font, size, style: st, w: safeWidth(font, ' ', size), space: true })
      else toks.push({ text: part, font, size, style: st, w: safeWidth(font, part, size) })
    }
  }
  return toks
}

export function wrap(toks: Tok[], avail: number, pre: boolean): Tok[][] {
  const lines: Tok[][] = []
  let line: Tok[] = []
  let w = 0
  const push = () => {
    while (!pre && line.length && line[line.length - 1].space) line.pop()
    lines.push(line); line = []; w = 0
  }
  for (const t of toks) {
    if (t.br) { push(); continue }
    if (t.space) {
      if (!line.length && !pre) continue
      line.push(t); w += t.w
      continue
    }
    if (w + t.w > avail && line.some((x) => !x.space)) push()
    if (t.w > avail) {
      // A word wider than the line: break it by characters.
      let part = ''
      for (const ch of t.text) {
        const nw = safeWidth(t.font, part + ch, t.size)
        if (part && nw > avail) {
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

function addLink(ctx: Ctx, page: PDFPage, x: number, y: number, w: number, h: number, uri: string) {
  if (!/^(https?:|mailto:)/i.test(uri)) return
  const annot = ctx.doc.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [x, y, x + w, y + h], Border: [0, 0, 0],
    A: { Type: 'Action', S: 'URI', URI: PDFString.of(uri) },
  })
  page.node.addAnnot(ctx.doc.context.register(annot))
}

export function drawLine(ctx: Ctx, page: PDFPage, toks: Tok[], x: number, top: number, avail: number, align: Align, last: boolean, size: number) {
  const width = toks.reduce((n, t) => n + t.w, 0)
  const extra = Math.max(0, avail - width)
  const spaces = toks.filter((t) => t.space).length
  const justify = align === 'justify' && !last && spaces > 0
  let cx = x + (align === 'center' ? extra / 2 : align === 'right' ? extra : 0)
  const gap = justify ? extra / spaces : 0
  const baseline = top - size * ASCENT - (size * (LINE - ASCENT - 0.2)) / 2
  // Merge neighbours with the same style into one text run (not when justifying).
  const runs: Tok[][] = []
  for (const t of toks) {
    const last = runs[runs.length - 1]
    if (last && !justify && sameStyle(last[last.length - 1], t)) last.push(t)
    else runs.push([t])
  }
  for (const run of runs) {
    const t0 = run[0]
    const text = run.map((t) => t.text).join('')
    const w = run.reduce((n, t) => n + t.w, 0) + (justify && t0.space ? gap : 0)
    if (!(t0.space && run.length === 1)) {
      const c = color(t0.style.color ?? (t0.style.link ? '#1d4ed8' : undefined))
      try {
        // Faux italic: pdf-lib's ySkew sets Tm c = tan(angle), slanting glyphs to the right (xSkew would tilt the baseline).
        page.drawText(text, { x: cx, y: baseline, size: t0.size, font: t0.font, color: c, ySkew: t0.style.italic ? degrees(12) : undefined })
      } catch { /* a glyph the font can't encode: skip the run */ }
      const tw = run.reduce((n, t) => n + t.w, 0)
      if (t0.style.underline || t0.style.link) page.drawLine({ start: { x: cx, y: baseline - t0.size * 0.12 }, end: { x: cx + tw, y: baseline - t0.size * 0.12 }, thickness: t0.size * 0.05, color: c })
      if (t0.style.strike) page.drawLine({ start: { x: cx, y: baseline + t0.size * 0.3 }, end: { x: cx + tw, y: baseline + t0.size * 0.3 }, thickness: t0.size * 0.05, color: c })
      if (t0.style.link) addLink(ctx, page, cx, baseline - t0.size * 0.25, tw, t0.size * 1.2, t0.style.link)
    }
    cx += w
  }
}

function paraItems(p: Para, width: number, ctx: Ctx, base?: number): Item[] {
  const spec = TAG[p.tag]
  const size = (base ?? ctx.base) * spec.scale
  const indent = (p.indent ?? 0) + (p.tag === 'li' ? 18 : 0) + (p.tag === 'quote' ? 14 : 0)
  const avail = Math.max(20, width - indent - (p.tag === 'pre' ? 8 : 0))
  const toks = tokenize(p.inlines, p.tag, ctx, base)
  const lines = wrap(toks, avail, p.tag === 'pre')
  const heading = /^h\d$/.test(p.tag)
  return lines.map((line, i) => {
    const ls = Math.max(size, ...line.map((t) => t.size))
    const h = ls * LINE
    return {
      h,
      before: i === 0 ? spec.before : 0,
      after: i === lines.length - 1 ? spec.after : 0,
      keepWithNext: heading,
      draw: (page, x, top) => {
        if (p.tag === 'pre') page.drawRectangle({ x: x + indent, y: top - h, width: width - indent, height: h, color: rgb(0.96, 0.96, 0.97) })
        if (p.tag === 'quote') page.drawRectangle({ x: x + indent - 10, y: top - h, width: 2.5, height: h, color: rgb(0.8, 0.8, 0.82) })
        if (i === 0 && p.marker) {
          const mw = safeWidth(ctx.fonts.regular, p.marker, size)
          try { page.drawText(p.marker, { x: x + indent - 6 - mw, y: top - ls * ASCENT - (ls * (LINE - ASCENT - 0.2)) / 2, size, font: ctx.fonts.regular, color: color(spec.color) }) } catch { /* skip */ }
        }
        drawLine(ctx, page, line, x + indent + (p.tag === 'pre' ? 4 : 0), top, avail, p.align ?? 'left', i === lines.length - 1, ls)
      },
    }
  })
}

async function imageItem(b: Extract<Block, { kind: 'image' }>, width: number, ctx: Ctx): Promise<Item> {
  let img = ctx.images.get(b.image)
  if (!img) {
    img = b.image.kind === 'jpg' ? await ctx.doc.embedJpg(b.image.bytes) : await ctx.doc.embedPng(b.image.bytes)
    ctx.images.set(b.image, img)
  }
  let w = Math.min(width, b.width ?? b.image.width * 0.75)
  let h = (w * b.image.height) / b.image.width
  const maxH = ctx.pageH * 0.9
  if (h > maxH) { w *= maxH / h; h = maxH }
  const dx = b.align === 'center' ? (width - w) / 2 : b.align === 'right' ? width - w : 0
  return { h, before: 4, after: 8, draw: (page, x, top) => page.drawImage(img!, { x: x + dx, y: top - h, width: w, height: h }) }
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
        line += t.w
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

const stackHeight = (items: Item[]) => items.reduce((n, it, i) => n + (i ? it.before : 0) + it.h + (i < items.length - 1 ? it.after : 0), 0)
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
  const pad = 4
  const ncols = Math.max(1, ...t.rows.map((r) => r.cells.reduce((n, c) => n + (c.colspan ?? 1), 0)))
  const min = new Array(ncols).fill(12), max = new Array(ncols).fill(12)
  for (const r of t.rows) {
    let col = 0
    for (const c of r.cells) {
      const span = c.colspan ?? 1
      if (span === 1) {
        const m = cellWidths(c.blocks, ctx, base)
        min[col] = Math.max(min[col], m.min + 2 * pad)
        max[col] = Math.max(max[col], m.max + 2 * pad)
      }
      col += span
    }
  }
  const sumMin = min.reduce((a, b) => a + b, 0), sumMax = max.reduce((a, b) => a + b, 0)
  let widths: number[]
  if (sumMax <= width) widths = max.map((m) => (m / sumMax) * width)
  else if (sumMin >= width) widths = min.map((m) => (m / sumMin) * width)
  else widths = min.map((m, i) => m + ((max[i] - m) / (sumMax - sumMin)) * (width - sumMin))

  const headers: Item[] = []
  const out: Item[] = []
  for (const r of t.rows) {
    let col = 0
    const cells: { x: number; w: number; items: Item[]; bg?: string; header?: boolean }[] = []
    for (const c of r.cells) {
      const span = Math.min(c.colspan ?? 1, ncols - col)
      const cx = widths.slice(0, col).reduce((a, b) => a + b, 0)
      const cw = widths.slice(col, col + span).reduce((a, b) => a + b, 0)
      const header = c.header || r.header
      const blocks = header
        ? c.blocks.map((b) => (b.kind === 'para' ? { ...b, inlines: b.inlines.map((i) => ({ ...i, style: { ...i.style, bold: true } })) } : b))
        : c.blocks
      const items = await blockItems(blocks.map((b) => (b.kind === 'para' && c.align && !b.align ? { ...b, align: c.align } : b)), cw - 2 * pad, ctx, base)
      cells.push({ x: cx, w: cw, items, bg: c.bg ?? (header ? '#f1f1f3' : undefined), header })
      col += span
    }
    const h = Math.max(base * LINE, ...cells.map((c) => stackHeight(c.items))) + 2 * pad
    const item: Item = {
      h, before: 0, after: 0,
      draw: (page, x, top) => {
        for (const c of cells) {
          if (c.bg) page.drawRectangle({ x: x + c.x, y: top - h, width: c.w, height: h, color: color(c.bg) })
          drawStack(page, c.items, x + c.x + pad, top - pad)
          if (t.borders !== false) page.drawRectangle({ x: x + c.x, y: top - h, width: c.w, height: h, borderColor: rgb(0.6, 0.6, 0.63), borderWidth: 0.5 })
        }
      },
    }
    if (r.header || r.cells.every((c) => c.header)) headers.push(item)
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
      case 'table': out.push(...(await tableItems(b, width, ctx))); break
      case 'hr': out.push({ h: 1, before: 8, after: 8, draw: (page, x, top) => page.drawLine({ start: { x, y: top }, end: { x: x + width, y: top }, thickness: 0.75, color: rgb(0.75, 0.75, 0.78) }) }); break
      case 'pagebreak': out.push({ h: 0, before: 0, after: 0, pageBreak: true, draw: () => {} }); break
    }
  }
  return out
}

/** Lay a FlowDoc out on pages and return the PDF. Fonts: Noto Sans regular and bold. */
export async function layoutPdf(flow: FlowDoc, fonts: { regular: Uint8Array; bold: Uint8Array }): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const spec = flow.page ?? A4
  const ctx: Ctx = {
    doc, base: flow.size ?? 11, images: new Map(), pageH: spec.height - 2 * spec.margin,
    fonts: { regular: await doc.embedFont(fonts.regular, { subset: true }), bold: await doc.embedFont(fonts.bold, { subset: true }) },
  }
  if (flow.title) doc.setTitle(flow.title)
  doc.setProducer('pdfile')
  const width = spec.width - 2 * spec.margin
  const items = await blockItems(flow.blocks, width, ctx)

  const bottom = spec.margin
  let page = doc.addPage([spec.width, spec.height])
  let y = spec.height - spec.margin
  let first = true
  let prevAfter = 0
  const newPage = () => { page = doc.addPage([spec.width, spec.height]); y = spec.height - spec.margin; first = true; prevAfter = 0 }
  const place = (it: Item) => {
    const before = first ? 0 : Math.max(prevAfter, it.before)
    y -= before
    it.draw(page, spec.margin, y)
    y -= it.h
    prevAfter = it.after
    first = false
  }
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    if (it.pageBreak) { if (!first) newPage(); continue }
    const before = first ? 0 : Math.max(prevAfter, it.before)
    let need = before + it.h
    // Keep a heading with the line that follows it.
    const next = items[i + 1]
    if (it.keepWithNext && next && !next.pageBreak && !next.keepWithNext) need += Math.max(it.after, next.before) + next.h
    if (!first && y - need < bottom) {
      newPage()
      if (it.repeat) for (const hdr of it.repeat) place(hdr)
    }
    place(it)
  }
  return doc.save()
}

