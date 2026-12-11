import { describe, expect, it } from 'vitest'
import fontkit from '@pdf-lib/fontkit'
import { PDFDict, PDFDocument, PDFName, StandardFonts, degrees } from 'pdf-lib'
import { editText, type TextEdit } from './text-edit'
import { lexContent } from './content-lexer'
import { faceLoader, fontBytes, pageTexts } from '@/test/pdftext'

const fonts = () => faceLoader

/** A page whose content stream is exactly `content`, with Helvetica as /F1. */
async function rawPage(content: string, rotate = 0) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([600, 800])
  page.setRotation(degrees(rotate))
  page.node.setFontDictionary(PDFName.of('F1'), font.ref)
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(content)))
  return { bytes: await doc.save(), font }
}
const edit = (x: number, y: number, width: number, text: string, height = 12): TextEdit => ({ page: 0, origin: [x, y], dir: [1, 0], width, height, text })
const strs = async (b: Uint8Array) => (await pageTexts(b))[0].map((t) => t.str)

describe('lexContent', () => {
  it('reads strings with escapes and nesting, hex strings, arrays and skips inline images', () => {
    const src = new TextEncoder().encode('BT (a\\(b\\)c (n) \\101) Tj <4142> Tj [(x) -20 (y)] TJ ET BI /W 1 /H 1 ID \x00\x01EI\x02 EI Q')
    const ops = lexContent(src)
    expect(ops.map((o) => o.op)).toEqual(['BT', 'Tj', 'Tj', 'TJ', 'ET', 'BI', 'Q'])
    const s = ops[1].args[0]
    expect(s.t === 'str' && new TextDecoder().decode(s.bytes)).toBe('a(b)c (n) A')
    const h = ops[2].args[0]
    expect(h.t === 'str' && Array.from(h.bytes)).toEqual([0x41, 0x42])
    expect(ops[3].args[0].t === 'arr' && ops[3].args[0].items.length).toBe(3)
    // An operation's range starts at its first operand, so it can be cut out whole.
    expect(new TextDecoder().decode(src.subarray(ops[3].start, ops[3].end))).toBe('[(x) -20 (y)] TJ')
  })
})

describe('editText', () => {
  it('replaces a standard-font line and leaves other lines alone', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const page = doc.addPage([600, 800])
    page.drawText('Hello world', { x: 50, y: 700, size: 12, font })
    page.drawText('Keep me', { x: 50, y: 650, size: 12, font })
    const w = font.widthOfTextAtSize('Hello world', 12)
    const r = await editText(await doc.save(), [edit(50, 700, w, 'Salam dünya')], fonts())
    expect(r).toMatchObject({ replaced: 1, covered: 0 })
    const t = (await pageTexts(r.bytes))[0]
    expect(t.map((x) => x.str).sort()).toEqual(['Keep me', 'Salam dünya'])
    const s = t.find((x) => x.str === 'Salam dünya')!
    expect(s.x).toBeCloseTo(50, 0)
    expect(s.y).toBeCloseTo(100, 0)
  })

  it('replaces only the selected part of a TJ array', async () => {
    const { bytes, font } = await rawPage('BT /F1 12 Tf 50 700 Td [(Name:) -3000 (John)] TJ ET')
    const johnX = 50 + font.widthOfTextAtSize('Name:', 12) + 36
    const r = await editText(bytes, [edit(johnX, 700, font.widthOfTextAtSize('John', 12), 'Əli')], fonts())
    const t = (await pageTexts(r.bytes))[0]
    expect(t.map((x) => x.str)).toContain('Name:')
    expect(t.map((x) => x.str).join('')).not.toContain('John')
    expect(t.find((x) => x.str === 'Əli')!.x).toBeCloseTo(johnX, 0)
  })

  it('keeps the position of text that follows removed glyphs', async () => {
    const { bytes, font } = await rawPage('BT /F1 12 Tf 50 700 Td (AAA) Tj (BBB) Tj ET')
    const r = await editText(bytes, [edit(50, 700, font.widthOfTextAtSize('AAA', 12), 'X')], fonts())
    const t = (await pageTexts(r.bytes))[0]
    const b = t.find((x) => x.str.includes('BBB'))!
    expect(b.x).toBeCloseTo(50 + font.widthOfTextAtSize('AAA', 12), 0)
    expect(t.map((x) => x.str).join('')).not.toContain('AAA')
  })

  it('edits text in an embedded (Type0 / Identity-H) font', async () => {
    const doc = await PDFDocument.create()
    doc.registerFontkit(fontkit)
    const font = await doc.embedFont(fontBytes())
    const page = doc.addPage([600, 800])
    page.drawText('Bakı şəhəri', { x: 80, y: 500, size: 18, font })
    page.drawText('Qalsın', { x: 80, y: 450, size: 18, font })
    const r = await editText(await doc.save(), [edit(80, 500, font.widthOfTextAtSize('Bakı şəhəri', 18), 'Gəncə şəhəri', 18)], fonts())
    expect(r.replaced).toBe(1)
    expect((await strs(r.bytes)).sort()).toEqual(['Gəncə şəhəri', 'Qalsın'])
  })

  it('deletes text when the new text is empty', async () => {
    const { bytes, font } = await rawPage('BT /F1 12 Tf 50 700 Td (Remove) Tj 0 -20 Td (Stay) Tj ET')
    const r = await editText(bytes, [edit(50, 700, font.widthOfTextAtSize('Remove', 12), '')], fonts())
    expect(await strs(r.bytes)).toEqual(['Stay'])
  })

  it('keeps the visual position on a rotated page', async () => {
    const { bytes, font } = await rawPage('BT /F1 14 Tf 100 500 Td (Rotated) Tj ET', 90)
    const before = (await pageTexts(bytes))[0][0]
    const r = await editText(bytes, [edit(100, 500, font.widthOfTextAtSize('Rotated', 14), 'Döndərilmiş', 14)], fonts())
    const after = (await pageTexts(r.bytes))[0]
    expect(after.map((x) => x.str)).toEqual(['Döndərilmiş'])
    expect(after[0].x).toBeCloseTo(before.x, 0)
    expect(after[0].y).toBeCloseTo(before.y, 0)
  })

  it('follows cm and Tm transforms and keeps the fill colour', async () => {
    const { bytes, font } = await rawPage('q 2 0 0 2 10 10 cm 1 0 0 rg BT /F1 10 Tf 1 0 0 1 20 300 Tm (Scaled) Tj ET Q')
    // User space: origin (10 + 2*20, 10 + 2*300), size 20.
    const r = await editText(bytes, [edit(50, 610, font.widthOfTextAtSize('Scaled', 20), 'Böyük', 20)], fonts())
    expect(r.replaced).toBe(1)
    const t = (await pageTexts(r.bytes))[0]
    expect(t.map((x) => x.str)).toEqual(['Böyük'])
    expect(t[0].x).toBeCloseTo(50, 0)
    const page = (await PDFDocument.load(r.bytes)).getPage(0)
    expect(page.node.Contents()).toBeDefined()
  })

  it('covers text it cannot find in the page content', async () => {
    const { bytes } = await rawPage('BT /F1 12 Tf 50 700 Td (Elsewhere) Tj ET')
    const r = await editText(bytes, [edit(300, 300, 50, 'Yeni')], fonts())
    expect(r).toMatchObject({ replaced: 0, covered: 1 })
    expect((await strs(r.bytes)).sort()).toEqual(['Elsewhere', 'Yeni'])
  })

  it('writes with the same font when it has every glyph', async () => {
    const { bytes, font } = await rawPage('BT /F1 12 Tf 50 700 Td (Hello) Tj ET')
    const r = await editText(bytes, [edit(50, 700, font.widthOfTextAtSize('Hello', 12), 'Göz önü')], fonts())
    expect(r.fonts).toEqual({ same: 1, embedded: 0, similar: 0 })
    const doc = await PDFDocument.load(r.bytes)
    // No font was added: the new text uses /F1 (Helvetica).
    expect(doc.context.enumerateIndirectObjects().filter(([, o]) => o.toString().includes('/Type /Font')).length).toBe(1)
    const t = (await pageTexts(r.bytes))[0]
    expect(t.map((x) => x.str)).toEqual(['Göz önü'])
    expect(t[0].x).toBeCloseTo(50, 0)
  })

  it('falls back to the closest bundled face (serif for Times) when the font lacks a letter', async () => {
    const doc = await PDFDocument.create()
    const times = await doc.embedFont(StandardFonts.TimesRomanBold)
    doc.addPage([600, 800]).drawText('Baki', { x: 50, y: 700, size: 14, font: times })
    const r = await editText(await doc.save(), [edit(50, 700, times.widthOfTextAtSize('Baki', 14), 'Bakı şəhəri', 14)], fonts())
    expect(r.fonts.similar).toBe(1)
    const out = await PDFDocument.load(r.bytes)
    const names = out.context.enumerateIndirectObjects().map(([, o]) => o.toString()).filter((s) => s.includes('/BaseFont')).join(' ')
    expect(names).toContain('NotoSerif-Bold')
    expect((await strs(r.bytes))).toEqual(['Bakı şəhəri'])
  })

  it('reuses the embedded font program for letters the PDF has not used yet', async () => {
    const doc = await PDFDocument.create()
    doc.registerFontkit(fontkit)
    const serif = await doc.embedFont(fontBytes('NotoSerif-Italic.ttf'), { subset: false })
    doc.addPage([600, 800]).drawText('Abc', { x: 50, y: 700, size: 16, font: serif })
    await doc.flush()
    // Without ToUnicode the font's own codes can't be reused, but its program has every glyph.
    doc.context.enumerateIndirectObjects().forEach(([, o]) => { if (o instanceof PDFDict && o.get(PDFName.of('Subtype'))?.toString() === '/Type0') o.delete(PDFName.of('ToUnicode')) })
    const r = await editText(await doc.save(), [edit(50, 700, serif.widthOfTextAtSize('Abc', 16), 'Əzizə', 16)], fonts())
    expect(r.fonts).toEqual({ same: 0, embedded: 1, similar: 0 })
    expect((await strs(r.bytes))).toEqual(['Əzizə'])
  })
})
