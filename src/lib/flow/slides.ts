import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, rgb, type PDFImage, type PDFPage } from 'pdf-lib'
import { color, drawLine, tokenize, wrap, ASCENT, LINE, type Ctx } from './layout'
import type { Align, FlowImage, Inline } from './types'

// A slide deck as positioned shapes (from a .pptx), drawn one PDF page per slide.

export type SlidePara = { inlines: Inline[]; align?: Align; bullet?: string; indent?: number; /** Default size (pt) for runs without one. */ size: number; spaceBefore?: number; spaceAfter?: number; lineSpacing?: number }
export type SlideText = { paras: SlidePara[]; anchor?: 't' | 'ctr' | 'b'; inset?: [number, number, number, number]; /** Shrink text until it fits the box. */ autofit?: boolean; wrap?: boolean }
export type SlideShape = {
  /** Box in pt, origin at the slide's top-left. */
  x: number; y: number; w: number; h: number
  geom?: 'rect' | 'roundRect' | 'ellipse' | 'line'
  flipH?: boolean; flipV?: boolean
  fill?: string
  line?: { color: string; width: number }
  image?: FlowImage
  text?: SlideText
  table?: { cols: number[]; rows: { h: number; cells: { text: SlideText; fill?: string; span?: number }[] }[]; border?: string }
}
export type Slide = { bg?: string; bgImage?: FlowImage; shapes: SlideShape[] }
export type Deck = { width: number; height: number; slides: Slide[]; title?: string }

type Laid = { lines: { toks: ReturnType<typeof wrap>[number]; size: number; para: SlidePara; first: boolean; last: boolean; before: number; after: number; lh: number }[]; height: number }

function layText(ctx: Ctx, text: SlideText, width: number, scale: number): Laid {
  const lines: Laid['lines'] = []
  let height = 0
  text.paras.forEach((p, pi) => {
    const inlines = p.inlines.map((i) => ({ ...i, style: { ...i.style, size: (i.style?.size ?? p.size) * scale } }))
    const indent = (p.indent ?? 0) * scale
    const avail = Math.max(10, width - indent)
    const toks = tokenize(inlines.length ? inlines : [{ text: ' ', style: { size: p.size * scale } }], 'p', ctx, p.size * scale)
    const wrapped = text.wrap === false ? [toks.filter((t) => !t.br)] : wrap(toks, avail, false)
    const mult = (p.lineSpacing ?? 1) * (1 / LINE) * 1.2
    wrapped.forEach((toks, li) => {
      const size = Math.max(p.size * scale, ...toks.map((t) => t.size))
      const lh = size * LINE * mult
      const before = li === 0 && pi > 0 ? (p.spaceBefore ?? 0) * scale : 0
      const after = li === wrapped.length - 1 ? (p.spaceAfter ?? 0) * scale : 0
      lines.push({ toks, size, para: p, first: li === 0, last: li === wrapped.length - 1, before, after, lh })
      height += before + lh + after
    })
  })
  return { lines, height }
}

function drawText(ctx: Ctx, page: PDFPage, text: SlideText, x: number, top: number, w: number, h: number) {
  const [l, t, r, b] = text.inset ?? [7.2, 3.6, 7.2, 3.6]
  const width = Math.max(10, w - l - r)
  const room = h - t - b
  let scale = 1
  let laid = layText(ctx, text, width, scale)
  if (text.autofit) {
    while (laid.height > room && scale > 0.3) { scale *= 0.9; laid = layText(ctx, text, width, scale) }
  }
  let y = top - t
  if (text.anchor === 'ctr') y -= Math.max(0, (room - laid.height) / 2)
  else if (text.anchor === 'b') y -= Math.max(0, room - laid.height)
  for (const ln of laid.lines) {
    y -= ln.before
    const indent = (ln.para.indent ?? 0) * scale
    if (ln.first && ln.para.bullet) {
      const bs = ln.size
      const bc = ln.toks.find((t) => !t.space)?.style.color
      try {
        page.drawText(ln.para.bullet, { x: x + l + indent - bs * 0.9, y: y - bs * ASCENT - (bs * (LINE - ASCENT - 0.2)) / 2, size: bs, font: ctx.fonts.regular, color: color(bc) })
      } catch { /* glyph missing */ }
    }
    // drawLine centres the line in size × LINE; shift for custom line spacing.
    drawLine(ctx, page, ln.toks, x + l + indent, y - (ln.lh - ln.size * LINE) / 2, width - indent, ln.para.align ?? 'left', ln.last, ln.size)
    y -= ln.lh + ln.after
  }
}

async function embed(ctx: Ctx, img: FlowImage): Promise<PDFImage> {
  let e = ctx.images.get(img)
  if (!e) {
    e = img.kind === 'jpg' ? await ctx.doc.embedJpg(img.bytes) : await ctx.doc.embedPng(img.bytes)
    ctx.images.set(img, e)
  }
  return e
}

/** One PDF page per slide, the same size as the slide. */
export async function slidesPdf(deck: Deck, fonts: { regular: Uint8Array; bold: Uint8Array }, progress?: (f: number) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const ctx: Ctx = {
    doc, base: 18, images: new Map(), pageH: deck.height,
    fonts: { regular: await doc.embedFont(fonts.regular, { subset: true }), bold: await doc.embedFont(fonts.bold, { subset: true }) },
  }
  if (deck.title) doc.setTitle(deck.title)
  doc.setProducer('pdfile')
  const H = deck.height
  for (const [i, slide] of deck.slides.entries()) {
    const page = doc.addPage([deck.width, H])
    page.drawRectangle({ x: 0, y: 0, width: deck.width, height: H, color: color(slide.bg ?? '#ffffff') })
    if (slide.bgImage) page.drawImage(await embed(ctx, slide.bgImage), { x: 0, y: 0, width: deck.width, height: H })
    for (const s of slide.shapes) {
      const x = s.x, top = H - s.y, y = top - s.h
      const border = s.line ? { borderColor: color(s.line.color), borderWidth: s.line.width } : {}
      if (s.geom === 'line') {
        if (s.line) {
          const [x1, x2] = s.flipH ? [x + s.w, x] : [x, x + s.w]
          const [y1, y2] = s.flipV ? [y, top] : [top, y]
          page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: s.line.width, color: color(s.line.color) })
        }
      } else if (s.fill || s.line) {
        const fill = s.fill ? { color: color(s.fill) } : {}
        if (s.geom === 'ellipse') page.drawEllipse({ x: x + s.w / 2, y: y + s.h / 2, xScale: s.w / 2, yScale: s.h / 2, ...fill, ...border })
        else if (s.geom === 'roundRect') {
          const r = Math.min(s.w, s.h) * 0.16667
          const path = `M ${r} 0 H ${s.w - r} Q ${s.w} 0 ${s.w} ${r} V ${s.h - r} Q ${s.w} ${s.h} ${s.w - r} ${s.h} H ${r} Q 0 ${s.h} 0 ${s.h - r} V ${r} Q 0 0 ${r} 0 Z`
          page.drawSvgPath(path, { x, y: top, ...fill, ...border })
        } else page.drawRectangle({ x, y, width: s.w, height: s.h, ...fill, ...border })
      }
      if (s.image) page.drawImage(await embed(ctx, s.image), { x, y, width: s.w, height: s.h })
      if (s.table) {
        let ry = top
        for (const row of s.table.rows) {
          let cx = x
          let col = 0
          for (const cell of row.cells) {
            const span = cell.span ?? 1
            const cw = s.table.cols.slice(col, col + span).reduce((a, b) => a + b, 0)
            if (cell.fill) page.drawRectangle({ x: cx, y: ry - row.h, width: cw, height: row.h, color: color(cell.fill) })
            page.drawRectangle({ x: cx, y: ry - row.h, width: cw, height: row.h, borderColor: color(s.table.border ?? '#9ca3af'), borderWidth: 0.75 })
            drawText(ctx, page, cell.text, cx, ry, cw, row.h)
            cx += cw; col += span
          }
          ry -= row.h
        }
      }
      if (s.text) drawText(ctx, page, s.text, x, top, s.w, s.h)
    }
    progress?.((i + 1) / deck.slides.length)
  }
  if (!deck.slides.length) doc.addPage([deck.width, H]).drawRectangle({ x: 0, y: 0, width: deck.width, height: H, color: rgb(1, 1, 1) })
  return doc.save()
}
