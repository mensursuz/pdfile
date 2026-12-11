import { PDFDocument, concatTransformationMatrix, popGraphicsState, pushGraphicsState, rgb, type PDFImage, type PDFPage } from 'pdf-lib'
import { drawChart } from './chart'
import { presetPath, textInsets } from './geometry'
import { color, drawLine, embedFaces, tokenize, wrap, ASCENT, LINE, type Ctx } from './layout'
import type { FaceSet } from './faces'
import { deckFaces } from './slides-faces'
import type { Align, Chart, FlowImage, Inline } from './types'

// A slide deck as positioned shapes (from a .pptx), drawn one PDF page per slide.

export type SlidePara = { inlines: Inline[]; align?: Align; bullet?: string; indent?: number; /** Default size (pt) for runs without one. */ size: number; spaceBefore?: number; spaceAfter?: number; lineSpacing?: number }
export type SlideText = { paras: SlidePara[]; anchor?: 't' | 'ctr' | 'b'; inset?: [number, number, number, number]; /** Shrink text until it fits the box. */ autofit?: boolean; wrap?: boolean }
export type SlideShape = {
  /** Box in pt, origin at the slide's top-left. */
  x: number; y: number; w: number; h: number
  /** DrawingML preset name ('rect', 'ellipse', 'rightArrow', …) or 'line'. */
  geom?: string
  /** Preset adjust values (1/100000). */
  adj?: Record<string, number>
  /** Custom geometry as an SVG path in the box (pt, y down). */
  path?: string
  flipH?: boolean; flipV?: boolean
  /** Clockwise rotation in degrees, around the box centre. */
  rot?: number
  fill?: string
  fillOpacity?: number
  shadow?: { dx: number; dy: number; color: string; opacity: number }
  /** Arrowheads on a line's start (head) and end (tail). */
  arrows?: { head?: boolean; tail?: boolean }
  chart?: Chart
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
export async function slidesPdf(deck: Deck, faces: FaceSet, progress?: (f: number) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const { font, fonts } = await embedFaces(doc, faces, deckFaces(deck))
  const ctx: Ctx = { doc, base: 18, images: new Map(), pageH: deck.height, fonts, font }
  if (deck.title) doc.setTitle(deck.title)
  doc.setProducer('pdfile')
  const H = deck.height
  for (const [i, slide] of deck.slides.entries()) {
    const page = doc.addPage([deck.width, H])
    page.drawRectangle({ x: 0, y: 0, width: deck.width, height: H, color: color(slide.bg ?? '#ffffff') })
    if (slide.bgImage) page.drawImage(await embed(ctx, slide.bgImage), { x: 0, y: 0, width: deck.width, height: H })
    for (const s of slide.shapes) {
      const x = s.x, top = H - s.y, y = top - s.h
      const cx = x + s.w / 2, cy = y + s.h / 2
      // Rotation (clockwise on the slide) around the box centre; flips mirror the shape but not its text.
      const rotate = () => {
        if (!s.rot) return false
        const t = (-s.rot * Math.PI) / 180, c = Math.cos(t), si = Math.sin(t)
        page.pushOperators(pushGraphicsState(), concatTransformationMatrix(c, si, -si, c, cx - c * cx + si * cy, cy - si * cx - c * cy))
        return true
      }
      const flip = () => {
        if (!s.flipH && !s.flipV) return false
        page.pushOperators(pushGraphicsState(), concatTransformationMatrix(s.flipH ? -1 : 1, 0, 0, s.flipV ? -1 : 1, s.flipH ? 2 * cx : 0, s.flipV ? 2 * cy : 0))
        return true
      }
      const rotated = rotate()
      const flipped = flip()
      const border = s.line ? { borderColor: color(s.line.color), borderWidth: s.line.width } : {}
      if (s.geom === 'line') {
        if (s.line) {
          const lc = color(s.line.color), lw = s.line.width
          page.drawLine({ start: { x, y: top }, end: { x: x + s.w, y }, thickness: lw, color: lc })
          const head = (px: number, py: number, dx: number, dy: number) => {
            const len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, k = Math.max(4, lw * 3)
            const bx = px - ux * k * 1.5, by = py - uy * k * 1.5
            page.drawSvgPath(`M${px} ${-py} L${bx - uy * k} ${-(by + ux * k)} L${bx + uy * k} ${-(by - ux * k)} Z`, { x: 0, y: 0, color: lc })
          }
          if (s.arrows?.tail) head(x + s.w, y, s.w, -s.h)
          if (s.arrows?.head) head(x, top, -s.w, s.h)
        }
      } else if (s.fill || s.line) {
        const d = s.path ?? presetPath(s.geom ?? 'rect', s.w, s.h, s.adj)
        const draw = (dx: number, dy: number, fill: ReturnType<typeof color> | undefined, opacity: number | undefined, withBorder: boolean) => {
          const opts = { ...(fill ? { color: fill, opacity } : {}), ...(withBorder ? border : {}) }
          if (d) page.drawSvgPath(d, { x: x + dx, y: top + dy, ...opts })
          else page.drawRectangle({ x: x + dx, y: y + dy, width: s.w, height: s.h, ...opts })
        }
        if (s.shadow && (s.fill || s.line)) draw(s.shadow.dx, -s.shadow.dy, color(s.shadow.color), Math.min(1, s.shadow.opacity), false)
        draw(0, 0, s.fill ? color(s.fill) : undefined, s.fillOpacity, !!s.line)
      }
      if (s.image) {
        if (s.shadow && !s.fill) page.drawRectangle({ x: x + s.shadow.dx, y: y - s.shadow.dy, width: s.w, height: s.h, color: color(s.shadow.color), opacity: Math.min(1, s.shadow.opacity) })
        page.drawImage(await embed(ctx, s.image), { x, y, width: s.w, height: s.h })
      }
      if (flipped) page.pushOperators(popGraphicsState())
      if (s.chart) drawChart(page, s.chart, x, top, s.w, s.h, { regular: font({}).font, bold: font({ bold: true }).font }, false)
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
      if (s.text) {
        const [il, it, ir, ib] = s.path ? [0, 0, 0, 0] : textInsets(s.geom, s.w, s.h, s.adj)
        drawText(ctx, page, s.text, x + il, top - it, s.w - il - ir, s.h - it - ib)
      }
      if (rotated) page.pushOperators(popGraphicsState())
    }
    progress?.((i + 1) / deck.slides.length)
  }
  if (!deck.slides.length) doc.addPage([deck.width, H]).drawRectangle({ x: 0, y: 0, width: deck.width, height: H, color: rgb(1, 1, 1) })
  return doc.save()
}
