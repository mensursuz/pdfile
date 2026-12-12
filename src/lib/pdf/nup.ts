import { PDFDocument, degrees, rgb } from 'pdf-lib'
import { loadPdf } from './load'
import { normRotation, visualSize } from './geometry'

export type PaperSize = 'A4' | 'A3' | 'A5' | 'Letter' | 'Legal' | 'source'
export type NupOpts = {
  perSheet: 2 | 4 | 6 | 9 | 16
  paper: PaperSize
  orientation: 'auto' | 'portrait' | 'landscape'
  /** Outer margin and gap between cells, pt. */
  margin: number
  gap: number
  border: boolean
  /** 'rows': left to right, then down; 'columns': top to bottom, then right. */
  order: 'rows' | 'columns'
}

export const PAPER: Record<Exclude<PaperSize, 'source'>, [number, number]> = {
  A4: [595.28, 841.89], A3: [841.89, 1190.55], A5: [419.53, 595.28], Letter: [612, 792], Legal: [612, 1008],
}

const GRID: Record<NupOpts['perSheet'], [number, number]> = { 2: [2, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3], 16: [4, 4] }

/** Columns and rows: the longer side of the grid follows the longer side of the sheet. */
export function gridFor(perSheet: NupOpts['perSheet'], landscape: boolean): { cols: number; rows: number } {
  const [big, small] = GRID[perSheet]
  return landscape ? { cols: big, rows: small } : { cols: small, rows: big }
}

/** Scale at which a page of size pw×ph fits a cell of a sheet. */
function fitScale(sheet: [number, number], cols: number, rows: number, o: NupOpts, pw: number, ph: number) {
  const cw = (sheet[0] - 2 * o.margin - (cols - 1) * o.gap) / cols
  const ch = (sheet[1] - 2 * o.margin - (rows - 1) * o.gap) / rows
  return Math.min(cw / pw, ch / ph)
}

/** Put several pages on each sheet. */
export async function nupPdf(bytes: Uint8Array, o: NupOpts): Promise<Uint8Array> {
  const src = await loadPdf(bytes)
  const out = await PDFDocument.create()
  const pages = src.getPages()
  if (!pages.length) return out.save()
  const first = visualSize(pages[0].getCropBox(), pages[0].getRotation().angle)
  const base = o.paper === 'source' ? [first.width, first.height] as [number, number] : PAPER[o.paper]
  const portrait: [number, number] = [Math.min(...base), Math.max(...base)]
  const landscape: [number, number] = [portrait[1], portrait[0]]
  let land: boolean
  if (o.orientation === 'auto') {
    const gl = gridFor(o.perSheet, true)
    const gp = gridFor(o.perSheet, false)
    land = fitScale(landscape, gl.cols, gl.rows, o, first.width, first.height) > fitScale(portrait, gp.cols, gp.rows, o, first.width, first.height)
  } else land = o.orientation === 'landscape'
  const sheet = land ? landscape : portrait
  const { cols, rows } = gridFor(o.perSheet, land)
  const cw = (sheet[0] - 2 * o.margin - (cols - 1) * o.gap) / cols
  const ch = (sheet[1] - 2 * o.margin - (rows - 1) * o.gap) / rows
  if (cw <= 0 || ch <= 0) throw new Error('Margins leave no room for pages')

  const embedded = await out.embedPages(pages, pages.map((p) => {
    const b = p.getCropBox()
    return { left: b.x, bottom: b.y, right: b.x + b.width, top: b.y + b.height }
  }))
  let sheetPage = out.addPage(sheet)
  pages.forEach((p, i) => {
    const k = i % o.perSheet
    if (i > 0 && k === 0) sheetPage = out.addPage(sheet)
    const col = o.order === 'rows' ? k % cols : Math.floor(k / rows)
    const row = o.order === 'rows' ? Math.floor(k / cols) : k % rows
    const cellX = o.margin + col * (cw + o.gap)
    const cellTop = sheet[1] - o.margin - row * (ch + o.gap)
    const box = p.getCropBox()
    const rot = normRotation(p.getRotation().angle)
    const v = visualSize(box, rot)
    const s = Math.min(cw / v.width, ch / v.height)
    const vw = v.width * s
    const vh = v.height * s
    const x0 = cellX + (cw - vw) / 2
    const y0 = cellTop - ch + (ch - vh) / 2
    const w = box.width * s
    const h = box.height * s
    // /Rotate turns the page clockwise; draw the content turned the same way.
    const at = rot === 90 ? { x: x0, y: y0 + w, r: -90 }
      : rot === 180 ? { x: x0 + w, y: y0 + h, r: 180 }
        : rot === 270 ? { x: x0 + h, y: y0, r: 90 }
          : { x: x0, y: y0, r: 0 }
    sheetPage.drawPage(embedded[i], { x: at.x, y: at.y, width: w, height: h, rotate: degrees(at.r) })
    if (o.border) sheetPage.drawRectangle({ x: x0, y: y0, width: vw, height: vh, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.5 })
  })
  return out.save()
}
