import { describe, expect, it } from 'vitest'
import { PDFDocument, degrees } from 'pdf-lib'
import { applyEdits, type EditItem } from './annotate'
import { fixture } from '@/test/images'
import { fontBytes, pageTexts } from '@/test/pdftext'

async function blank(rotations: number[]) {
  const d = await PDFDocument.create()
  for (const r of rotations) d.addPage([600, 800]).setRotation(degrees(r))
  return d.save()
}
const fonts = () => ({ regular: fontBytes(), bold: fontBytes() })

describe('applyEdits', () => {
  it.each([0, 90, 180, 270])('places Azerbaijani text at its visual box on a page rotated %i°', async (r) => {
    const item: EditItem = { page: 0, kind: 'text', text: 'Şəki ğ', size: 20, color: '#000000', x: 100, y: 50, w: 80, h: 25 }
    const out = await applyEdits(await blank([r]), [item], fonts())
    const [[t]] = await pageTexts(out)
    expect(t.str).toBe('Şəki ğ')
    expect(t.x).toBeCloseTo(100, 0)
    // Baseline sits one ascent (≈ 1.07 em for Noto Sans) below the box top.
    expect(t.y).toBeGreaterThan(65)
    expect(t.y).toBeLessThan(75)
  })

  it('draws every kind without error', async () => {
    const base = { page: 0, x: 10, y: 10, w: 100, h: 50 }
    const items: EditItem[] = [
      { ...base, kind: 'image', image: { kind: 'png', bytes: fixture('img.png') } },
      { ...base, kind: 'image', image: { kind: 'jpg', bytes: fixture('plain.jpg') }, page: 1 },
      { ...base, kind: 'rect', stroke: '#ff0000', width: 2 },
      { ...base, kind: 'ellipse', stroke: '#0000ff', fill: '#00ff00', width: 1, page: 1 },
      { ...base, kind: 'line', color: '#000000', width: 3, dir: 'up' },
      { ...base, kind: 'highlight', color: '#ffeb3b' },
      { ...base, kind: 'whiteout', page: 1 },
      { ...base, kind: 'text', text: 'Qalın\nikinci sətir', size: 12, color: '#123456', bold: true },
    ]
    const out = await applyEdits(await blank([0, 90]), items, fonts())
    const doc = await PDFDocument.load(out)
    expect(doc.getPageCount()).toBe(2)
    const texts = await pageTexts(out)
    expect(texts[0].map((t) => t.str)).toEqual(['Qalın', 'ikinci sətir'])
  })

  it('wraps text to the box width when wrap is on', async () => {
    const item: EditItem = { page: 0, kind: 'text', text: 'Bakı Gəncə Şəki Quba Lənkəran', size: 12, color: '#000000', wrap: true, x: 50, y: 50, w: 70, h: 15 }
    const out = await applyEdits(await blank([0]), [item], fonts())
    const lines = (await pageTexts(out))[0]
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.map((t) => t.str).join(' ')).toBe('Bakı Gəncə Şəki Quba Lənkəran')
    for (const t of lines) expect(t.width).toBeLessThanOrEqual(70.5)
  })
})
