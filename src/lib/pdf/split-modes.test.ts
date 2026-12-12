import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { join } from 'node:path'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { bookmarkRanges, normText, safeFileName, splitBySize, splitHalves, textSplitRanges } from './split-modes'
import { pagesContaining, readBookmarks } from '../outline'
import { makePdf, makePdfWithOutline } from '@/test/fixtures'
import { pageTexts } from '@/test/pdftext'

const open = (b: Uint8Array) => getDocument({ data: b.slice(), disableFontFace: true, standardFontDataUrl: join(__dirname, '..', '..', '..', 'node_modules', 'pdfjs-dist', 'standard_fonts') + '/' }).promise

describe('bookmarkRanges', () => {
  it('makes a part per bookmark; leading pages join the first part', () => {
    expect(bookmarkRanges([{ title: 'B', page: 4 }, { title: 'A', page: 2 }], 7)).toEqual({
      ranges: [{ start: 0, end: 3 }, { start: 4, end: 6 }], names: ['A', 'B'],
    })
  })
  it('merges bookmarks on the same page and drops out-of-range ones', () => {
    expect(bookmarkRanges([{ title: 'A', page: 0 }, { title: 'A2', page: 0 }, { title: 'X', page: 9 }], 3).names).toEqual(['A'])
  })
})

describe('safeFileName', () => {
  it('strips characters not allowed in file names', () => {
    expect(safeFileName('Fəsil 1: Giriş / Ön söz?', 'x')).toBe('Fəsil 1 Giriş Ön söz')
    expect(safeFileName('  ...', 'part-1')).toBe('part-1')
  })
})

describe('textSplitRanges', () => {
  it('starts a new part on every page with a hit', () => {
    expect(textSplitRanges([false, true, false, true])).toEqual([{ start: 0, end: 0 }, { start: 1, end: 2 }, { start: 3, end: 3 }])
    expect(textSplitRanges([true, false])).toEqual([{ start: 0, end: 1 }])
  })
  it('matches Azerbaijani case-insensitively', () => {
    expect(normText('İNVOYS  №1')).toBe(normText('invoys №1'))
  })
})

describe('readBookmarks / pagesContaining', () => {
  it('reads bookmark titles and target pages', async () => {
    const pdf = await makePdfWithOutline(['a', 'b', 'c'], [['Giriş', 0], ['Fəsil 2', 2]])
    expect((await readBookmarks(await open(pdf))).map((b) => [b.title, b.page])).toEqual([['Giriş', 0], ['Fəsil 2', 2]])
  })
  it('finds pages containing a word', async () => {
    const pdf = await makePdfWithOutline(['Invoice 1', 'details', 'INVOICE 2'], [])
    expect(await pagesContaining(await open(pdf), normText('invoice'), normText)).toEqual([true, false, true])
  })
})

describe('splitBySize', () => {
  it('keeps every part under the limit and covers all pages in order', async () => {
    const src = await makePdf(12)
    const one = (await splitBySize(src, 10_000_000))
    expect(one.map((p) => p.range)).toEqual([{ start: 0, end: 11 }])
    const parts = await splitBySize(src, 1500)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every((p) => p.data.byteLength <= 1500 || p.tooBig)).toBe(true)
    expect(parts[0].range.start).toBe(0)
    expect(parts[parts.length - 1].range.end).toBe(11)
    for (let i = 1; i < parts.length; i++) expect(parts[i].range.start).toBe(parts[i - 1].range.end + 1)
  })
  it('marks a page bigger than the limit', async () => {
    const parts = await splitBySize(await makePdf(2), 100)
    expect(parts.map((p) => p.tooBig)).toEqual([true, true])
  })
})

describe('splitHalves', () => {
  it('cuts each page into left and right halves', async () => {
    const out = await PDFDocument.load(await splitHalves(await makePdf(2, { sizes: [[800, 500], [800, 500]] }), { direction: 'vertical' }))
    expect(out.getPageCount()).toBe(4)
    const boxes = out.getPages().map((p) => p.getCropBox())
    expect(boxes[0]).toMatchObject({ x: 0, width: 400, height: 500 })
    expect(boxes[1]).toMatchObject({ x: 400, width: 400 })
  })
  it('right-to-left puts the right half first; horizontal gives top then bottom', async () => {
    const src = await makePdf(1, { sizes: [[800, 600]] })
    const rtl = await PDFDocument.load(await splitHalves(src, { direction: 'vertical', rtl: true }))
    expect(rtl.getPage(0).getCropBox().x).toBe(400)
    const hz = await PDFDocument.load(await splitHalves(src, { direction: 'horizontal' }))
    expect(hz.getPages().map((p) => p.getCropBox().y)).toEqual([300, 0])
  })
  it('respects page rotation (cuts what the reader sees)', async () => {
    const doc = await PDFDocument.load(await makePdf(1, { sizes: [[500, 800]] }))
    const { degrees } = await import('pdf-lib')
    doc.getPage(0).setRotation(degrees(90)) // visually 800 wide × 500 high
    const out = await PDFDocument.load(await splitHalves(await doc.save(), { direction: 'vertical' }))
    const [l, r] = out.getPages().map((p) => p.getCropBox())
    expect([l.height, r.height]).toEqual([400, 400])
    // The text "1" is at the user-space bottom-left (x=50,y=50) → visual top-left half.
    expect((await pageTexts(await out.save()))[0].map((t) => t.str)).toContain('1')
  })
})
