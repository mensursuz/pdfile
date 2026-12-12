import { PDFDocument, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { loadPdf } from './load'
import { marginsToUser, normRotation, toUser, visualSize, type Box, type Margins } from './geometry'
import type { PdfImage } from './images-to-pdf'

import { formatPageNumber, type Position } from './constants'
export { formatPageNumber, type Position }

export type PageNumberOpts = {
  indices: number[]
  position: Position
  /** "{n}" = page number, "{total}" = last number */
  template: string
  start: number
  fontSize: number
  margin: number
  color: string
}

export type WatermarkOpts = {
  indices: number[]
  text?: string
  image?: PdfImage
  /** Image width as a fraction of the visual page width. */
  imageScale?: number
  fontSize: number
  color: string
  opacity: number
  /** Counter-clockwise, as seen by the reader. */
  angle: number
  layout: 'center' | 'tile'
}

export function hexColor(hex: string) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  const [r, g, b] = m ? [m[1], m[2], m[3]].map((x) => parseInt(x, 16) / 255) : [0, 0, 0]
  return rgb(r, g, b)
}



async function withFont(bytes: Uint8Array, fontBytes: Uint8Array): Promise<[PDFDocument, PDFFont]> {
  const doc = await loadPdf(bytes)
  doc.registerFontkit(fontkit)
  // Embed whole: our font is pre-subset (59 KB); pdf-lib's subsetter drops glyph outlines.
  return [doc, await doc.embedFont(fontBytes, { subset: false })]
}

const pageBox = (page: PDFPage): Box => page.getCropBox()

/** Draw `w×h` content centred at visual point (cx, cy), rotated `angle` ° ccw (visual). */
function centredOrigin(box: Box, rotation: number, cx: number, cy: number, w: number, h: number, angle: number) {
  const c = toUser(box, rotation, cx, cy)
  const theta = ((c.angle + angle) * Math.PI) / 180
  const dx = (w / 2) * Math.cos(theta) - (h / 2) * Math.sin(theta)
  const dy = (w / 2) * Math.sin(theta) + (h / 2) * Math.cos(theta)
  return { x: c.x - dx, y: c.y - dy, rotate: degrees(c.angle + angle) }
}

export async function rotatePages(bytes: Uint8Array, indices: number[], by: 90 | 180 | 270): Promise<Uint8Array> {
  const doc = await loadPdf(bytes)
  for (const i of indices) {
    const p = doc.getPage(i)
    p.setRotation(degrees(normRotation(p.getRotation().angle + by)))
  }
  return doc.save()
}

/** Rotate page i by deltas[i] degrees (multiples of 90), keeping everything else intact. */
export async function rotateEach(bytes: Uint8Array, deltas: number[]): Promise<Uint8Array> {
  const doc = await loadPdf(bytes)
  deltas.forEach((d, i) => {
    if (!d) return
    const p = doc.getPage(i)
    p.setRotation(degrees(normRotation(p.getRotation().angle + d)))
  })
  return doc.save()
}

export type StampText = { page: number; position: Position; text: string }
export type StampStyle = { fontSize: number; margin: number; color: string }

/** Draw short texts at page corners/edges (as the reader sees the page). */
export async function addStampTexts(bytes: Uint8Array, items: StampText[], style: StampStyle, fontBytes: Uint8Array): Promise<Uint8Array> {
  const [doc, font] = await withFont(bytes, fontBytes)
  const color = hexColor(style.color)
  for (const it of items) {
    if (!it.text) continue
    const page = doc.getPage(it.page)
    const box = pageBox(page)
    const rot = page.getRotation().angle
    const { width: vw, height: vh } = visualSize(box, rot)
    const tw = font.widthOfTextAtSize(it.text, style.fontSize)
    const th = font.heightAtSize(style.fontSize, { descender: false })
    const [v, hz] = it.position.split('-') as ['top' | 'bottom', 'left' | 'center' | 'right']
    const cx = hz === 'left' ? style.margin + tw / 2 : hz === 'right' ? vw - style.margin - tw / 2 : vw / 2
    const cy = v === 'top' ? vh - style.margin - th / 2 : style.margin + th / 2
    const at = centredOrigin(box, rot, cx, cy, tw, th, 0)
    page.drawText(it.text, { x: at.x, y: at.y, rotate: at.rotate, size: style.fontSize, font, color })
  }
  return doc.save()
}

export async function addPageNumbers(bytes: Uint8Array, o: PageNumberOpts, fontBytes: Uint8Array): Promise<Uint8Array> {
  const total = o.start + o.indices.length - 1
  const items = [...o.indices].sort((a, b) => a - b).map((pi, k) => ({ page: pi, position: o.position, text: formatPageNumber(o.template, o.start + k, total) }))
  return addStampTexts(bytes, items, o, fontBytes)
}

export async function addWatermark(bytes: Uint8Array, o: WatermarkOpts, fontBytes: Uint8Array): Promise<Uint8Array> {
  const [doc, font] = o.text ? await withFont(bytes, fontBytes) : [await loadPdf(bytes), undefined]
  const color = hexColor(o.color)
  const img = o.image ? (o.image.kind === 'jpg' ? await doc.embedJpg(o.image.bytes) : await doc.embedPng(o.image.bytes)) : undefined
  for (const pi of o.indices) {
    const page = doc.getPage(pi)
    const box = pageBox(page)
    const rot = page.getRotation().angle
    const { width: vw, height: vh } = visualSize(box, rot)

    let w: number, h: number
    if (img && o.image) {
      w = vw * (o.imageScale ?? 0.5)
      h = (w * o.image.height) / o.image.width
    } else {
      w = font!.widthOfTextAtSize(o.text ?? '', o.fontSize)
      h = font!.heightAtSize(o.fontSize, { descender: false })
    }
    const centres: [number, number][] = []
    if (o.layout === 'center') centres.push([vw / 2, vh / 2])
    else centres.push(...tileCentres(vw, vh, w, h, o.angle))
    for (const [cx, cy] of centres) {
      const at = centredOrigin(box, rot, cx, cy, w, h, o.angle)
      if (img) page.drawImage(img, { x: at.x, y: at.y, width: w, height: h, rotate: at.rotate, opacity: o.opacity })
      else page.drawText(o.text ?? '', { x: at.x, y: at.y, rotate: at.rotate, size: o.fontSize, font, color, opacity: o.opacity })
    }
  }
  return doc.save()
}

/** Grid aligned with the text direction, covering the whole page (centres may lie slightly outside). */
export function tileCentres(vw: number, vh: number, w: number, h: number, angle: number): [number, number][] {
  const a = (angle * Math.PI) / 180
  const ux = [Math.cos(a), Math.sin(a)]   // along the text
  const uy = [-Math.sin(a), Math.cos(a)]  // across the text
  const along = w + Math.max(40, h)
  const across = h * 3 + 30
  const reach = Math.hypot(vw, vh) / 2 + Math.max(w, h)
  const out: [number, number][] = []
  for (let j = -Math.ceil(reach / across); j <= Math.ceil(reach / across); j++) {
    const shift = j % 2 ? along / 2 : 0
    for (let i = -Math.ceil(reach / along) - 1; i <= Math.ceil(reach / along) + 1; i++) {
      const s = i * along + shift
      const t = j * across
      const x = vw / 2 + s * ux[0] + t * uy[0]
      const y = vh / 2 + s * ux[1] + t * uy[1]
      if (x > -w / 2 && x < vw + w / 2 && y > -w / 2 && y < vh + w / 2) out.push([x, y])
    }
  }
  return out
}

const MIN_SIDE = 10

/** Crop by visual margins (pt). Throws if a page would become smaller than 10 pt. */
export async function cropPages(bytes: Uint8Array, indices: number[], visual: Margins): Promise<Uint8Array> {
  const doc = await loadPdf(bytes)
  for (const pi of indices) {
    const page = doc.getPage(pi)
    const b = page.getCropBox()
    const m = marginsToUser(visual, page.getRotation().angle)
    const width = b.width - m.left - m.right
    const height = b.height - m.top - m.bottom
    if (width < MIN_SIDE || height < MIN_SIDE) throw new Error(`Crop leaves page ${pi + 1} empty`)
    page.setCropBox(b.x + m.left, b.y + m.bottom, width, height)
  }
  return doc.save()
}
