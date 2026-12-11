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
import { readDoc } from './read-doc'
import { readXls } from './read-xls'
import { readPpt } from './read-ppt'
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
    expect(sheets[1].rows.map((r) => r.map((c) => c.text))).toEqual([['', ''], ['', 'Salam']])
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

describe('readXlsx styles and drawings', () => {
  it('reads fills, fonts, widths, pictures and charts (values from the cells when uncached)', async () => {
    const [sheet] = await readXlsx(fx('charts.xlsx'), parser, loadImage)
    expect(sheet.rows[0][0].look).toMatchObject({ bg: '#1f4e78', align: 'center', font: { bold: true, color: '#ffffff' } })
    expect(sheet.rows[2][1].look).toMatchObject({ bg: '#ffc7ce', font: { italic: true, color: '#9c0006' } })
    expect(Math.round(sheet.widths![0])).toBe(77)
    const charts = sheet.drawings!.filter((d) => 'chart' in d).map((d) => ('chart' in d ? d.chart : undefined)!)
    expect(charts.map((c) => c.groups[0].type)).toEqual(['bar', 'line', 'pie'])
    expect(charts[0].title).toBe('Şəhərlər üzrə satış')
    expect(charts[0].categories).toEqual(['Yan', 'Fev', 'Mar', 'Apr', 'May', 'İyn'])
    expect(charts[0].groups[0].series.map((s) => s.name)).toEqual(['Bakı', 'Gəncə', 'Sumqayıt'])
    expect(charts[0].groups[0].series[0].values).toHaveLength(6)
    expect(sheet.drawings!.some((d) => 'image' in d)).toBe(true)

    const out = await layoutPdf(sheetsToFlow([sheet]), fonts())
    if (OUT) writeFileSync(`${OUT}/charts.pdf`, out)
    const text = (await pageTexts(out)).flat().map((t) => t.str).join(' ')
    expect(text).toContain('Şəhərlər üzrə satış')
    expect(text).toContain('Trend')
    expect(text).toContain('Sumqayıt')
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

describe('readPptx shapes, charts and SmartArt', () => {
  it('keeps rotation, preset shapes, shadows, arrows, charts and SmartArt shapes', async () => {
    const { deck, skipped } = await readPptx(fx('shapes.pptx'), parser, loadImage)
    expect(skipped).toBe(0)
    const s1 = deck.slides[0].shapes
    expect(s1.find((s) => s.geom === 'star5')!.rot).toBe(20)
    expect(s1.some((s) => s.geom === 'chevron')).toBe(true)
    const rr = s1.find((s) => s.geom === 'roundRect')!
    expect(rr.rot).toBe(-15 + 360)
    expect(rr.shadow).toMatchObject({ color: '#000000', opacity: 0.4 })
    expect(s1.find((s) => s.geom === 'line')!.arrows).toEqual({ tail: true })
    const s2 = deck.slides[1].shapes
    const charts = s2.filter((s) => s.chart).map((s) => s.chart!)
    expect(charts.map((c) => c.groups[0].type)).toEqual(['bar', 'pie'])
    expect(charts[0].groups[0].series[1].values).toEqual([12, 15, 13, 20])
    const smart = s2.filter((s) => s.text?.paras[0]?.inlines[0]?.text && ['Plan', 'İcra', 'Nəticə'].includes(s.text.paras[0].inlines[0].text))
    expect(smart).toHaveLength(3)
    expect(smart[1].x).toBeGreaterThan(smart[0].x)
    expect(smart[0].y).toBeCloseTo(396, 0)

    const out = await slidesPdf(deck, fonts())
    if (OUT) writeFileSync(`${OUT}/shapes.pdf`, out)
    const text = (await pageTexts(out)).flat().map((t) => t.str).join(' ')
    for (const w of ['Fırlanmış mətn', 'Nəticə', 'Q4', 'Pay']) expect(text).toContain(w)
  })
})

describe('Office 97–2003 files', () => {
  it('reads a .doc: runs, lists, tables, sections with columns, header and footer fields', async () => {
    const { flow } = readDoc(fx('old.doc'))
    const paras = flow.blocks.filter((b) => b.kind === 'para')
    const red = paras.find((p) => p.inlines.some((i) => i.text.startsWith('Qırmızı')))!
    expect(red.inlines[0].style!.color).toBe('#c00000')
    expect(red.inlines.find((i) => i.text.startsWith('qalın'))!.style).toMatchObject({ bold: true, size: 16 })
    expect(paras.some((p) => p.inlines.some((i) => i.text.startsWith('2.')) || p.marker === '2.')).toBe(true)
    expect(flow.blocks.some((b) => b.kind === 'table' && b.rows.length === 2)).toBe(true)
    expect(flow.blocks.some((b) => b.kind === 'columns' && b.count === 2)).toBe(true)
    expect(flow.footer!.flatMap((b) => (b.kind === 'para' ? b.inlines : [])).map((i) => i.field).filter(Boolean)).toEqual(['page', 'pages'])
    const out = await layoutPdf(flow, fonts())
    if (OUT) writeFileSync(`${OUT}/old-doc.pdf`, out)
    const text = (await pageTexts(out)).flat().map((t) => t.str).join(' ')
    for (const w of ['Sənədin başlığı', 'Hesabat başlığı', 'Sütun mətni 12', 'B2']) expect(text).toContain(w)
  })

  it('reads an .xls: formatted values, merges, hidden sheets left out', () => {
    const { sheets } = readXls(fx('old.xls'))
    expect(sheets.map((s) => s.name)).toEqual(['Satış', 'Boş deyil'])
    const r1 = sheets[0].rows[1].map((c) => c.text)
    expect(r1[0]).toBe('Əli')
    expect(r1[1]).toMatch(/^1.?234,50$/)
    expect(r1[2]).toBe('15.03.2026')
    expect(r1[3]).toBe('12.5%')
    expect(r1[4]).toBe('TRUE')
    expect(sheets[0].rows[4][0]).toMatchObject({ text: 'Birləşmiş xana', colspan: 3 })
  })

  it('reads a .ppt: slides, placeholder text, shapes', async () => {
    const { deck } = await readPpt(fx('old.ppt'), loadImage)
    expect(deck.slides).toHaveLength(2)
    expect(Math.round(deck.width)).toBe(720)
    const texts = deck.slides[0].shapes.flatMap((s) => s.text?.paras.map((p) => p.inlines.map((i) => i.text).join('')) ?? [])
    expect(texts).toEqual(expect.arrayContaining(['Köhnə təqdimat', 'Birinci bənd', 'İkinci bənd', 'Qutu']))
    const out = await slidesPdf(deck, fonts())
    if (OUT) writeFileSync(`${OUT}/old-ppt.pdf`, out)
    expect((await pageTexts(out))[1].map((t) => t.str).join(' ')).toContain('İkinci slayd')
  })
})
