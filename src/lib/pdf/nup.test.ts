import { describe, expect, it } from 'vitest'
import { PDFDocument, degrees } from 'pdf-lib'
import { gridFor, nupPdf, PAPER, type NupOpts } from './nup'
import { alternatePdfs } from './organize'
import { makePdf } from '@/test/fixtures'
import { pageTexts } from '@/test/pdftext'

const opts = (o: Partial<NupOpts> = {}): NupOpts => ({ perSheet: 4, paper: 'A4', orientation: 'auto', margin: 20, gap: 10, border: false, order: 'rows', ...o })
const texts = async (b: Uint8Array) => (await pageTexts(b)).map((p) => p.map((t) => t.str))

describe('alternatePdfs', () => {
  it('interleaves pages and appends the rest', async () => {
    const out = await alternatePdfs(await makePdf(3), await makePdf(2, { sizes: [[300, 300], [301, 300]] }))
    expect((await PDFDocument.load(out)).getPages().map((p) => Math.round(p.getWidth()))).toEqual([595, 300, 595, 301, 595])
  })
  it('can read the second file backwards', async () => {
    const out = await alternatePdfs(await makePdf(2), await makePdf(2, { sizes: [[300, 300], [301, 300]] }), true)
    expect((await PDFDocument.load(out)).getPages().map((p) => Math.round(p.getWidth()))).toEqual([595, 301, 595, 300])
  })
})

describe('nupPdf', () => {
  it('grid follows the sheet orientation', () => {
    expect(gridFor(2, false)).toEqual({ cols: 1, rows: 2 })
    expect(gridFor(6, true)).toEqual({ cols: 3, rows: 2 })
  })
  it('puts 4 pages per A4 sheet in reading order', async () => {
    const out = await nupPdf(await makePdf(6), opts())
    const doc = await PDFDocument.load(out)
    expect(doc.getPageCount()).toBe(2)
    expect(Math.round(doc.getPage(0).getWidth())).toBe(Math.round(PAPER.A4[0]))
    const placed = (await pageTexts(out))[0]
    const pos = (s: string) => placed.find((t) => t.str === s)!
    expect(pos('2').x).toBeGreaterThan(pos('1').x)
    expect(pos('3').y).toBeGreaterThan(pos('1').y) // lower on the page (viewport y grows downwards)
    expect(await texts(out)).toEqual([['1', '2', '3', '4'], ['5', '6']])
  })
  it('2-up of portrait pages picks a landscape sheet', async () => {
    const doc = await PDFDocument.load(await nupPdf(await makePdf(2), opts({ perSheet: 2 })))
    expect(doc.getPage(0).getWidth()).toBeGreaterThan(doc.getPage(0).getHeight())
  })
  it('column order fills top to bottom first', async () => {
    const out = await nupPdf(await makePdf(4), opts({ order: 'columns' }))
    const placed = (await pageTexts(out))[0]
    const pos = (s: string) => placed.find((t) => t.str === s)!
    expect(Math.round(pos('2').x)).toBe(Math.round(pos('1').x))
    expect(pos('3').x).toBeGreaterThan(pos('1').x)
  })
  it('draws rotated pages upright', async () => {
    const src = await PDFDocument.load(await makePdf(1))
    src.getPage(0).setRotation(degrees(90))
    const out = await nupPdf(await src.save(), opts({ perSheet: 2, orientation: 'portrait' }))
    // The "1" sits at user-space bottom-left; rotated 90° cw it appears at the visual top-left of the cell.
    const t = (await pageTexts(out))[0][0]
    expect(t.str).toBe('1')
    expect(t.y).toBeLessThan(842 / 4)
  })
})
