import { describe, expect, it } from 'vitest'
import { DOMParser } from '@xmldom/xmldom'
import { readFileSync, writeFileSync } from 'node:fs'
import { pageTexts, facesFromDisk } from '@/test/pdftext'
import { layoutPdf } from '@/lib/flow/layout'
import { slidesPdf } from '@/lib/flow/slides'
import type { FlowImage } from '@/lib/flow/types'
import { readXlsx } from './read-xlsx'
import { readPptx } from './read-pptx'
import { readDocx } from './read-docx'
import { sheetsToFlow } from './sheets-flow'

const OUT = process.env.OFFICE_OUT
const xmldom = new DOMParser()
/** Browsers return null for a missing attribute; xmldom returns ''. Behave like a browser. */
const parser = {
  parseFromString(s: string, t: string): Document {
    const doc = xmldom.parseFromString(s, t) as unknown as Document
    const proto = Object.getPrototypeOf(doc.documentElement) as Element & { __nullAttr?: boolean }
    if (!proto.__nullAttr) {
      const get = proto.getAttribute, getNS = proto.getAttributeNS
      proto.getAttribute = function (this: Element, n: string) { return this.hasAttribute(n) ? get.call(this, n) : null }
      proto.getAttributeNS = function (this: Element, ns: string | null, n: string) { return this.hasAttributeNS(ns, n) ? getNS.call(this, ns, n) : null }
      proto.__nullAttr = true
    }
    return doc
  },
}
const fx = (name: string) => new Uint8Array(readFileSync(`src/test/fixtures/${name}`))
const faces = await facesFromDisk()
const fonts = () => faces
/** JPEG/PNG only, size from the header (no canvas in Node). */
const loadImage = async (bytes: Uint8Array, mime: string): Promise<FlowImage | null> => {
  if (mime === 'image/png') return { bytes, kind: 'png', width: (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19], height: (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23] }
  if (mime !== 'image/jpeg') return null
  for (let i = 2; i < bytes.length;) {
    const m = bytes[i + 1], len = (bytes[i + 2] << 8) | bytes[i + 3]
    if (m >= 0xc0 && m <= 0xc3) return { bytes, kind: 'jpg', height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] }
    i += 2 + len
  }
  return null
}

describe('readXlsx', () => {
  it('reads values with number, date, percent and boolean formatting; skips hidden sheets', async () => {
    const sheets = await readXlsx(fx('book.xlsx'), parser)
    expect(sheets.map((s) => s.name)).toEqual(['Satış', 'Boş deyil'])
    const [s] = sheets
    expect(s.rows[0].map((c) => c.text)).toEqual(['Ad', 'Məbləğ', 'Tarix', 'Faiz', 'Aktiv'])
    const r1 = s.rows[1].map((c) => c.text)
    expect(r1[0]).toBe('Əli')
    expect(r1[1]).toMatch(/^1.?234,50$/)
    expect(r1[2]).toBe('15.03.2026')
    expect(r1[3]).toBe('12.5%')
    expect(r1[4]).toBe('TRUE')
    expect(s.rows[2][3].text).toBe('50%')
    expect(s.rows[4][0]).toMatchObject({ text: 'Birləşmiş xana', colspan: 3 })
    expect(sheets[1].rows).toEqual([[{ text: '' }, { text: '' }], [{ text: '' }, { text: 'Salam' }]])
  })

  it('lays the sheets out as tables', async () => {
    const out = await layoutPdf(sheetsToFlow(await readXlsx(fx('book.xlsx'), parser)), fonts())
    if (OUT) writeFileSync(`${OUT}/book.pdf`, out)
    const pages = await pageTexts(out)
    expect(pages).toHaveLength(2)
    const text = pages[0].map((t) => t.str).join(' ')
    for (const s of ['Satış', 'Məbləğ', 'Əli', '15.03.2026', 'Birləşmiş xana']) expect(text).toContain(s)
  })
})

describe('readPptx', () => {
  it('reads slides, placeholders, shapes, tables and pictures', async () => {
    const { deck, skipped } = await readPptx(fx('deck.pptx'), parser, loadImage)
    expect(skipped).toBe(0)
    expect(deck.width).toBe(720)
    expect(deck.height).toBe(540)
    expect(deck.slides).toHaveLength(3)
    const texts = (i: number) => deck.slides[i].shapes.flatMap((s) => s.text?.paras.flatMap((p) => p.inlines.map((x) => x.text)) ?? [])
    expect(texts(0)).toEqual(['Rüblük hesabat', 'Bakı, 2026'])
    // Title placeholder takes its size from the master's title style (44pt).
    const title = deck.slides[0].shapes.find((s) => s.text?.paras[0].inlines[0].text === 'Rüblük hesabat')!
    expect(title.text!.paras[0].inlines[0].style!.size).toBe(44)
    expect(title.w).toBeGreaterThan(400)
    const body = deck.slides[1].shapes.find((s) => s.text?.paras[0].inlines[0]?.text === 'Satış 12% artıb')!
    expect(body.text!.paras[0].bullet).toBeTruthy()
    expect(body.text!.paras[1].indent!).toBeGreaterThan(body.text!.paras[0].indent!)
    const box = deck.slides[1].shapes.find((s) => s.geom === 'roundRect')!
    expect(box.fill).toBe('#1d4ed8')
    const table = deck.slides[2].shapes.find((s) => s.table)!.table!
    expect(table.rows).toHaveLength(3)
    expect(table.rows[0].cells[0].text.paras[0].inlines[0].text).toBe('H00')
    expect(deck.slides[2].shapes.some((s) => s.image)).toBe(true)

    const out = await slidesPdf(deck, fonts())
    if (OUT) writeFileSync(`${OUT}/deck.pdf`, out)
    const pages = await pageTexts(out)
    expect(pages).toHaveLength(3)
    expect(pages[1].map((t) => t.str).join(' ')).toContain('Qutu mətni')
    expect(pages[2].map((t) => t.str).join(' ')).toContain('21')
  })
})

describe('readDocx', () => {
  it('reads styles, lists, a text box, a table, sections with columns, and header/footer fields', async () => {
    const { flow } = await readDocx(fx('layout.docx'), parser, loadImage)
    expect(Math.round(flow.page!.width)).toBe(595)
    expect(flow.header?.length).toBeGreaterThan(0)
    expect(flow.footer!.flatMap((b) => (b.kind === 'para' ? b.inlines : [])).some((i) => i.field === 'page')).toBe(true)
    const paras = flow.blocks.filter((b) => b.kind === 'para')
    const red = paras.find((p) => p.inlines.some((i) => i.text.startsWith('Qırmızı')))!
    expect(red.inlines[0].style!.color).toBe('#c00000')
    expect(red.inlines.find((i) => i.text.startsWith('qalın'))!.style).toMatchObject({ bold: true, size: 16 })
    expect(red.inlines.find((i) => i.text.startsWith('Times'))!.style!.family ?? flow.family).toBe('serif')
    expect(red.inlines.find((i) => i.text.startsWith('sarı'))!.style!.highlight).toBe('#ffff00')
    expect(paras.find((p) => p.inlines.some((i) => i.text.includes('İkinci bənd')))!.marker ?? paras.find((p) => p.inlines.some((i) => i.text.includes('İkinci')))!.inlines[0].text).toMatch(/2\./)
    const tables = flow.blocks.filter((b) => b.kind === 'table')
    expect(tables).toHaveLength(2) // text box + grid table
    expect(tables[1].borders).toBe(true)
    expect(flow.blocks.some((b) => b.kind === 'columns' && b.count === 2)).toBe(true)

    const out = await layoutPdf(flow, fonts())
    if (OUT) writeFileSync(`${OUT}/layout-docx.pdf`, out)
    const pages = await pageTexts(out)
    const all = pages.flat().map((t) => t.str).join(' ')
    expect(all).toContain('Mətn qutusunun içi')
    expect(all).toMatch(/Səhifə 1 \/ \d/)
    expect(all).toContain('Hesabat başlığı')
    // Two columns: paragraph 8 starts right of the page middle.
    const s8 = pages.flat().find((t) => t.str.startsWith('Sütun mətni 8'))!
    expect(s8.x).toBeGreaterThan(297)
  })
})
