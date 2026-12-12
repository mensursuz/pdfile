import { describe, expect, it } from 'vitest'
import { PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, degrees } from 'pdf-lib'
import fk from '@pdf-lib/fontkit'
import { addPageNumbers, addWatermark, cropPages, rotatePages, formatPageNumber } from './stamp'
import { makePdf } from '@/test/fixtures'
import { fontBytes, pageTexts } from '@/test/pdftext'
import { fixture } from '@/test/images'

const font = fontBytes()

describe('rotatePages', () => {
  it('rotates only the given pages, adding to existing rotation', async () => {
    const src = await PDFDocument.load(await makePdf(3))
    src.getPage(2).setRotation(degrees(270))
    const out = await PDFDocument.load(await rotatePages(await src.save(), [0, 2], 90))
    expect(out.getPages().map((p) => p.getRotation().angle)).toEqual([90, 0, 0])
  })
})

describe('formatPageNumber', () => {
  it('fills {n} and {total}', () => expect(formatPageNumber('Səhifə {n} / {total}', 3, 10)).toBe('Səhifə 3 / 10'))
})

describe('addPageNumbers', () => {
  it('writes Azerbaijani text that reads back correctly, bottom-centre, starting at 5', async () => {
    const out = await addPageNumbers(await makePdf(2), {
      indices: [0, 1], position: 'bottom-center', template: 'Səhifə {n}', start: 5, fontSize: 12, margin: 30, color: '#000000',
    }, font)
    const texts = await pageTexts(out)
    const nums = texts.map((p) => p.find((t) => t.str.includes('Səhifə')))
    expect(nums.map((n) => n?.str)).toEqual(['Səhifə 5', 'Səhifə 6'])
    // A4: centre ≈ 297, bottom margin 30 → viewport y ≈ 842-30
    expect(nums[0]!.x).toBeGreaterThan(250); expect(nums[0]!.x).toBeLessThan(297)
    expect(nums[0]!.y).toBeGreaterThan(800)
  })
  it('places numbers at the visual bottom of rotated pages', async () => {
    const src = await PDFDocument.load(await makePdf(1))
    src.getPage(0).setRotation(degrees(90))
    const out = await addPageNumbers(await src.save(), {
      indices: [0], position: 'bottom-right', template: '{n}', start: 1, fontSize: 12, margin: 20, color: '#000000',
    }, font)
    const [t] = (await pageTexts(out))[0].filter((x) => x.str === '1' && x.y > 500)
    // visual page is 842 wide × 595 tall: bottom-right
    expect(t.x).toBeGreaterThan(780)
    expect(t.y).toBeGreaterThan(560)
  })
  it('skips pages not in indices', async () => {
    const out = await addPageNumbers(await makePdf(2), {
      indices: [1], position: 'top-left', template: 'N{n}', start: 1, fontSize: 10, margin: 20, color: '#ff0000',
    }, font)
    const texts = await pageTexts(out)
    expect(texts[0].some((t) => t.str.startsWith('N'))).toBe(false)
    expect(texts[1].some((t) => t.str === 'N1')).toBe(true)
  })
})

describe('addWatermark', () => {
  it('stamps Cyrillic/Azerbaijani text', async () => {
    const out = await addWatermark(await makePdf(1), {
      indices: [0], text: 'MƏXFİ Секретно', fontSize: 48, color: '#cc0000', opacity: 0.3, angle: 45, layout: 'center',
    }, font)
    expect((await pageTexts(out))[0].map((t) => t.str).join(' ')).toContain('MƏXFİ Секретно')
  })
  it('tiles text across the page', async () => {
    const out = await addWatermark(await makePdf(1), {
      indices: [0], text: 'DRAFT', fontSize: 24, color: '#888888', opacity: 0.2, angle: 30, layout: 'tile',
    }, font)
    expect((await pageTexts(out))[0].filter((t) => t.str === 'DRAFT').length).toBeGreaterThan(4)
  })
  it('stamps an image', async () => {
    const out = await addWatermark(await makePdf(1), {
      indices: [0], image: { bytes: fixture('img.png'), kind: 'png', width: 40, height: 20 }, imageScale: 0.5,
      fontSize: 0, color: '#000000', opacity: 0.5, angle: 0, layout: 'center',
    }, font)
    const doc = await PDFDocument.load(out)
    expect(doc.getPageCount()).toBe(1)
    expect(out.length).toBeGreaterThan((await makePdf(1)).length)
  })
})

describe('cropPages', () => {
  it('sets a smaller crop box from visual margins', async () => {
    const out = await PDFDocument.load(await cropPages(await makePdf(2), [0], { top: 10, right: 20, bottom: 30, left: 40 }))
    expect(out.getPage(0).getCropBox()).toEqual({ x: 40, y: 30, width: 595 - 60, height: 842 - 40 })
    expect(out.getPage(1).getCropBox()).toEqual({ x: 0, y: 0, width: 595, height: 842 })
  })
  it('rejects margins that leave nothing', async () => {
    await expect(cropPages(await makePdf(1), [0], { top: 500, right: 0, bottom: 500, left: 0 })).rejects.toThrow()
  })
})

describe('embedded font', () => {
  it('contains real outlines for Azerbaijani and Cyrillic glyphs (regression: pdf-lib subsetting dropped them)', async () => {
    const out = await addWatermark(await makePdf(1), {
      indices: [0], text: 'əƏğış Ж', fontSize: 20, color: '#000000', opacity: 1, angle: 0, layout: 'center',
    }, font)
    const doc = await PDFDocument.load(out)
    const files = doc.context.enumerateIndirectObjects()
      .map(([, o]) => o)
      .filter((o) => o instanceof PDFDict && o.has(PDFName.of('FontFile2')))
      .map((d) => doc.context.lookup((d as PDFDict).get(PDFName.of('FontFile2'))))
    expect(files.length).toBe(1)
    const ttf = fk.create(decodePDFRawStream(files[0] as PDFRawStream).decode() as never) as unknown as {
      glyphForCodePoint(c: number): { path: { commands: unknown[] } }
    }
    for (const ch of 'əƏğışЖ') expect(ttf.glyphForCodePoint(ch.codePointAt(0)!).path.commands.length, ch).toBeGreaterThan(0)
  })
})

describe('tileCentres', () => {
  it('neighbouring tiles along the text direction are at least one text-width apart', async () => {
    const { tileCentres } = await import('./stamp')
    const pts = tileCentres(595, 842, 200, 40, 45)
    expect(pts.length).toBeGreaterThan(4)
    for (const p of pts) for (const q of pts) {
      if (p === q) continue
      const d = Math.hypot(p[0] - q[0], p[1] - q[1])
      expect(d).toBeGreaterThanOrEqual(40 * 3) // never overlapping rows
    }
  })
})

describe('header/footer and Bates', () => {
  it('fills the template variables', async () => {
    const { formatTemplate, batesLabel } = await import('./constants')
    expect(formatTemplate('{file} — {page}/{total} — {date} — {n}', { page: 3, total: 9, date: '12.12.2026', file: 'Müqavilə' }))
      .toBe('Müqavilə — 3/9 — 12.12.2026 — 3')
    expect(batesLabel('ABC-', 42, 6)).toBe('ABC-000042')
    expect(batesLabel('', 1234567, 3, '-X')).toBe('1234567-X')
  })
  it('draws texts in several slots with Azerbaijani letters', async () => {
    const { addStampTexts } = await import('./stamp')
    const out = await addStampTexts(await makePdf(1), [
      { page: 0, position: 'top-left', text: 'Şirkət' },
      { page: 0, position: 'bottom-right', text: 'ABC-0001' },
    ], { fontSize: 10, margin: 20, color: '#000000' }, fontBytes())
    const [p] = await pageTexts(out)
    const top = p.find((t) => t.str === 'Şirkət')!
    const bottom = p.find((t) => t.str === 'ABC-0001')!
    expect(top.y).toBeLessThan(60)
    expect(top.x).toBeLessThan(30)
    expect(bottom.y).toBeGreaterThan(800)
    expect(bottom.x).toBeGreaterThan(500)
  })
})
