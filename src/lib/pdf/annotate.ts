import fontkit from '@pdf-lib/fontkit'
import { BlendMode, LineCapStyle, degrees, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib'
import { loadPdf } from './load'
import { placeRect, toUser, visualSize, type VisualRect } from './geometry'
import { hexColor } from './stamp'
import { wrapText } from '../text/wrap'

/** Things drawn onto pages. Positions are visual page points, top-left origin. */
export type EditItem = VisualRect & { page: number } & (
  | { kind: 'image'; image: { kind: 'png' | 'jpg'; bytes: Uint8Array }; opacity?: number }
  /** `wrap`: break lines to fit the box width (`w`); without it only explicit newlines break. */
  | { kind: 'text'; text: string; size: number; color: string; bold?: boolean; wrap?: boolean }
  | { kind: 'rect' | 'ellipse'; stroke: string; fill?: string; width: number }
  | { kind: 'line'; color: string; width: number; dir: 'h' | 'v' | 'down' | 'up' }
  | { kind: 'highlight'; color: string }
  | { kind: 'whiteout' }
)

import { LINE_HEIGHT } from './constants'
export { LINE_HEIGHT }

/** Draw the items onto the PDF. `fonts` (Noto Sans regular/bold) are needed only for text. */
export async function applyEdits(bytes: Uint8Array, items: EditItem[], fonts?: { regular: Uint8Array; bold: Uint8Array }): Promise<Uint8Array> {
  const doc = await loadPdf(bytes)
  let regular: PDFFont | undefined, bold: PDFFont | undefined
  if (items.some((i) => i.kind === 'text')) {
    if (!fonts) throw new Error('font required for text')
    doc.registerFontkit(fontkit)
    regular = await doc.embedFont(fonts.regular, { subset: false })
    if (items.some((i) => i.kind === 'text' && i.bold)) bold = await doc.embedFont(fonts.bold, { subset: false })
  }
  const images = new Map<Uint8Array, PDFImage>()
  const pages = doc.getPages()

  for (const it of items) {
    const page: PDFPage | undefined = pages[it.page]
    if (!page) continue
    const box = page.getCropBox()
    const rot = page.getRotation().angle
    const p = placeRect(box, rot, it)
    const rotate = degrees(p.angle)
    switch (it.kind) {
      case 'image': {
        let img = images.get(it.image.bytes)
        if (!img) {
          img = it.image.kind === 'jpg' ? await doc.embedJpg(it.image.bytes) : await doc.embedPng(it.image.bytes)
          images.set(it.image.bytes, img)
        }
        page.drawImage(img, { x: p.x, y: p.y, width: p.width, height: p.height, rotate, opacity: it.opacity ?? 1 })
        break
      }
      case 'whiteout':
        page.drawRectangle({ x: p.x, y: p.y, width: p.width, height: p.height, rotate, color: hexColor('#ffffff') })
        break
      case 'highlight':
        page.drawRectangle({ x: p.x, y: p.y, width: p.width, height: p.height, rotate, color: hexColor(it.color), opacity: 0.4, blendMode: BlendMode.Multiply })
        break
      case 'rect':
        page.drawRectangle({
          x: p.x, y: p.y, width: p.width, height: p.height, rotate,
          borderColor: hexColor(it.stroke), borderWidth: it.width, color: it.fill ? hexColor(it.fill) : undefined,
        })
        break
      case 'ellipse': {
        const vh = visualSize(box, rot).height
        const c = toUser(box, rot, it.x + it.w / 2, vh - it.y - it.h / 2)
        page.drawEllipse({
          x: c.x, y: c.y, xScale: it.w / 2, yScale: it.h / 2, rotate: degrees(c.angle),
          borderColor: hexColor(it.stroke), borderWidth: it.width, color: it.fill ? hexColor(it.fill) : undefined,
        })
        break
      }
      case 'line': {
        const vh = visualSize(box, rot).height
        const ends: Record<typeof it.dir, [number, number, number, number]> = {
          h: [it.x, it.y + it.h / 2, it.x + it.w, it.y + it.h / 2],
          v: [it.x + it.w / 2, it.y, it.x + it.w / 2, it.y + it.h],
          down: [it.x, it.y, it.x + it.w, it.y + it.h],
          up: [it.x, it.y + it.h, it.x + it.w, it.y],
        }
        const [x1, y1, x2, y2] = ends[it.dir]
        const a = toUser(box, rot, x1, vh - y1), b = toUser(box, rot, x2, vh - y2)
        page.drawLine({ start: a, end: b, thickness: it.width, color: hexColor(it.color), lineCap: LineCapStyle.Round })
        break
      }
      case 'text': {
        const font = it.bold && bold ? bold : regular!
        const vh = visualSize(box, rot).height
        const ascent = font.heightAtSize(it.size, { descender: false })
        const o = toUser(box, rot, it.x, vh - it.y - ascent)
        const text = it.wrap ? wrapText(it.text, it.w, (t) => font.widthOfTextAtSize(t, it.size)).join('\n') : it.text
        page.drawText(text, {
          x: o.x, y: o.y, size: it.size, font, color: hexColor(it.color), rotate: degrees(o.angle), lineHeight: it.size * LINE_HEIGHT,
        })
        break
      }
    }
  }
  return doc.save()
}
