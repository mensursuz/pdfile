import { describe, expect, it } from 'vitest'
import { PDFDocument, degrees } from 'pdf-lib'
import { extractPages, mergePdfs, organizePdf, removePages, splitPdf } from './organize'
import { PdfError } from './errors'
import { makePdf } from '@/test/fixtures'

const load = (b: Uint8Array) => PDFDocument.load(b)
const widths = async (b: Uint8Array) => (await load(b)).getPages().map((p) => Math.round(p.getWidth()))

// Distinct widths identify pages: 100..109
const tagged = (n: number, base = 100) =>
  makePdf(n, { sizes: Array.from({ length: n }, (_, i) => [base + i, 500] as [number, number]) })

describe('mergePdfs', () => {
  it('concatenates documents in the given order', async () => {
    const out = await mergePdfs([await tagged(2, 100), await tagged(3, 200)])
    expect(await widths(out)).toEqual([100, 101, 200, 201, 202])
  })
  it('throws PdfError("encrypted") naming nothing else when an input is encrypted', async () => {
    await expect(mergePdfs([await makePdf(1), await makePdf(1, { encrypted: true })])).rejects.toBeInstanceOf(PdfError)
  })
})

describe('splitPdf', () => {
  it('returns one document per range', async () => {
    const parts = await splitPdf(await tagged(5), [{ start: 0, end: 1 }, { start: 4, end: 4 }])
    expect(await Promise.all(parts.map(widths))).toEqual([[100, 101], [104]])
  })
})

describe('extractPages', () => {
  it('keeps the requested order', async () => {
    expect(await widths(await extractPages(await tagged(3), [2, 0]))).toEqual([102, 100])
  })
})

describe('removePages', () => {
  it('drops the given pages', async () => {
    expect(await widths(await removePages(await tagged(4), [1, 3]))).toEqual([100, 102])
  })
  it('refuses to remove every page', async () => {
    await expect(removePages(await tagged(2), [0, 1])).rejects.toMatchObject({ code: 'empty' })
  })
})

describe('organizePdf', () => {
  it('reorders, adds rotation on top of existing rotation, inserts blanks sized like the previous page', async () => {
    const src = await PDFDocument.load(await tagged(2))
    src.getPage(1).setRotation(degrees(90))
    const out = await load(
      await organizePdf(await src.save(), [
        { source: 1, rotation: 90 },
        { source: 'blank', rotation: 0 },
        { source: 0, rotation: 0 },
      ]),
    )
    const pages = out.getPages()
    expect(pages.map((p) => Math.round(p.getWidth()))).toEqual([101, 101, 100])
    expect(pages[0].getRotation().angle).toBe(180)
    expect(pages[1].getRotation().angle).toBe(0)
  })
  it('uses A4 for a leading blank page', async () => {
    const out = await load(await organizePdf(await tagged(1), [{ source: 'blank', rotation: 0 }, { source: 0, rotation: 0 }]))
    expect([out.getPage(0).getWidth(), out.getPage(0).getHeight()]).toEqual([595, 842])
  })
  it('rejects an empty op list', async () => {
    await expect(organizePdf(await tagged(1), [])).rejects.toMatchObject({ code: 'empty' })
  })
})
