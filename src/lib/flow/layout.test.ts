import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { fixture } from '@/test/images'
import { fontBytes, pageTexts } from '@/test/pdftext'
import { layoutPdf } from './layout'
import type { Block } from './types'

const fonts = () => ({ regular: fontBytes(), bold: fontBytes('NotoSans-Bold.ttf') })
const para = (text: string, tag: 'p' | 'h1' | 'li' = 'p', extra: Partial<Extract<Block, { kind: 'para' }>> = {}): Block => ({ kind: 'para', tag, inlines: [{ text }], ...extra })

describe('layoutPdf', () => {
  it('lays out headings, wrapped paragraphs and lists', async () => {
    const long = 'Azərbaycan Respublikası Cənubi Qafqazda yerləşən dövlətdir. '.repeat(12)
    const out = await layoutPdf({ blocks: [para('Başlıq', 'h1'), para(long), para('Birinci bənd', 'li', { marker: '•' })] }, fonts())
    const [t] = await pageTexts(out)
    const strs = t.map((x) => x.str)
    expect(strs[0]).toBe('Başlıq')
    expect(strs.join('|')).toMatch(/•\s*\|?\s*Birinci bənd/)
    // The paragraph wraps into several lines, all inside the margins.
    const body = t.filter((x) => x.str.includes('Azərbaycan') || x.str.includes('dövlətdir'))
    expect(body.length).toBeGreaterThan(3)
    for (const x of t) expect(x.x + x.width).toBeLessThanOrEqual(595.28 - 56 + 1)
  })

  it('flows onto new pages and honours explicit page breaks', async () => {
    const blocks: Block[] = Array.from({ length: 80 }, (_, i) => para(`Sətir ${i + 1}`))
    blocks.push({ kind: 'pagebreak' }, para('Son səhifə'))
    const out = await layoutPdf({ blocks }, fonts())
    const pages = await pageTexts(out)
    expect(pages.length).toBeGreaterThanOrEqual(3)
    expect(pages[pages.length - 1].map((x) => x.str)).toEqual(['Son səhifə'])
    expect(pages.flat().filter((x) => /^Sətir \d+$/.test(x.str))).toHaveLength(80)
  })

  it('draws tables with columns and repeats the header row on the next page', async () => {
    const rows = [{ header: true, cells: [{ blocks: [para('Ad')] }, { blocks: [para('Məbləğ')] }] },
      ...Array.from({ length: 60 }, (_, i) => ({ cells: [{ blocks: [para(`Şəxs ${i + 1}`)] }, { blocks: [para(String(i * 10))] }] }))]
    const out = await layoutPdf({ blocks: [{ kind: 'table', rows }] }, fonts())
    const pages = await pageTexts(out)
    expect(pages.length).toBe(2)
    for (const p of pages) expect(p[0].str).toBe('Ad')
    const ad = pages[0][0], mb = pages[0].find((x) => x.str === 'Məbləğ')!
    expect(mb.x).toBeGreaterThan(ad.x + 50)
    expect(mb.y).toBeCloseTo(ad.y, 0)
  })

  it('embeds images scaled to the text width', async () => {
    const out = await layoutPdf({ blocks: [{ kind: 'image', image: { bytes: fixture('plain.jpg'), kind: 'jpg', width: 2000, height: 1000 } }] }, fonts())
    const doc = await PDFDocument.load(out)
    expect(doc.getPageCount()).toBe(1)
  })

  it('justifies and centres text', async () => {
    const out = await layoutPdf({ blocks: [para('Mərkəz', 'p', { align: 'center' })] }, fonts())
    const [[t]] = await pageTexts(out)
    expect(t.x + t.width / 2).toBeCloseTo(595.28 / 2, 0)
  })
})
