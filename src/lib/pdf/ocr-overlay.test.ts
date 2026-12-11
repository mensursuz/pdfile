import { describe, expect, it } from 'vitest'
import { PDFDocument, StandardFonts, degrees, pushGraphicsState, popGraphicsState, setTextRenderingMode, TextRenderingMode } from 'pdf-lib'
import { overlayTextLayers } from './ocr-overlay'
import { pageTexts } from '@/test/pdftext'

/** A text-only page like Tesseract's: invisible text, page in visual orientation. */
async function textPage(w: number, h: number, text: string) {
  const d = await PDFDocument.create()
  const font = await d.embedFont(StandardFonts.Helvetica)
  const p = d.addPage([w, h])
  p.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible))
  p.drawText(text, { x: 10, y: h - 30, size: 12, font })
  p.pushOperators(popGraphicsState())
  return d.save()
}

async function blank(rotations: number[]) {
  const d = await PDFDocument.create()
  for (const r of rotations) d.addPage([600, 800]).setRotation(degrees(r))
  return d.save()
}

describe('overlayTextLayers', () => {
  it('adds a searchable text layer and keeps pages', async () => {
    const out = await overlayTextLayers(await blank([0, 0]), [{ index: 1, pdf: await textPage(1200, 1600, 'Salam dunya') }])
    const texts = await pageTexts(out)
    expect(texts).toHaveLength(2)
    expect(texts[0]).toEqual([])
    expect(texts[1].map((t) => t.str).join(' ')).toContain('Salam dunya')
  })

  it.each([0, 90, 180, 270])('places text at the visual top-left on a page rotated %i°', async (r) => {
    const vw = r % 180 ? 800 : 600, vh = r % 180 ? 600 : 800
    // Text page at 2x the visual size (like a 144 dpi render): text at (10, 30 from top) → (5, 15) visually.
    const out = await overlayTextLayers(await blank([r]), [{ index: 0, pdf: await textPage(vw * 2, vh * 2, 'Kitab') }])
    const [[p]] = await pageTexts(out)
    expect(p.str).toBe('Kitab')
    expect(p.x).toBeCloseTo(5, 0)
    expect(p.y).toBeCloseTo(15, 0)
  })
})
