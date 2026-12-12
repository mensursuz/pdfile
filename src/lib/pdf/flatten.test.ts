import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import { flattenPdf } from './flatten'
import { fontBytes, pageTexts } from '@/test/pdftext'

async function formPdf() {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([400, 400])
  const form = doc.getForm()
  const name = form.createTextField('name')
  name.setText('Leyla')
  name.addToPage(page, { x: 50, y: 300, width: 200, height: 24, font })
  const ok = form.createCheckBox('ok')
  ok.addToPage(page, { x: 50, y: 250, width: 16, height: 16 })
  ok.check()
  // A square comment with its own appearance (a note saying "Approved").
  const ctx = doc.context
  const ap = ctx.register(ctx.stream(`BT /F1 12 Tf 5 5 Td (Approved) Tj ET`, {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 30],
    Resources: { Font: { F1: font.ref } },
  }))
  const note = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'FreeText', Rect: [200, 100, 300, 130], Contents: PDFString.of('Approved'), AP: { N: ap } }))
  const link = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], A: { S: 'URI', URI: PDFString.of('https://example.org') } }))
  const annots = page.node.lookup(PDFName.of('Annots')) as import('pdf-lib').PDFArray
  annots.push(note); annots.push(link)
  doc.addJavaScript('x', 'app.alert(1)')
  return doc.save()
}

describe('flattenPdf', () => {
  it('bakes fields and comments into the page, keeps links, removes scripts', async () => {
    const r = await flattenPdf(await formPdf(), { forms: true, annotations: true, javascript: true }, fontBytes())
    expect(r.fields).toBe(2)
    expect(r.annotations).toBe(1)
    const doc = await PDFDocument.load(r.bytes)
    expect(doc.catalog.has(PDFName.of('AcroForm'))).toBe(false)
    const annots = doc.getPage(0).node.lookup(PDFName.of('Annots')) as import('pdf-lib').PDFArray
    expect(annots.size()).toBe(1) // the link
    const text = (await pageTexts(r.bytes))[0].map((t) => t.str).join(' ')
    expect(text).toContain('Leyla')
    expect(text).toContain('Approved')
    const placed = (await pageTexts(r.bytes))[0].find((t) => t.str === 'Approved')!
    expect(placed.x).toBeGreaterThan(200)
    expect(placed.x).toBeLessThan(220)
    expect(new TextDecoder('latin1').decode(r.bytes)).not.toContain('app.alert')
  })
  it('only forms: comments stay annotations', async () => {
    const r = await flattenPdf(await formPdf(), { forms: true, annotations: false, javascript: false })
    const doc = await PDFDocument.load(r.bytes)
    const annots = doc.getPage(0).node.lookup(PDFName.of('Annots')) as import('pdf-lib').PDFArray
    expect(annots.size()).toBe(2)
    expect(doc.getForm().getFields().length).toBe(0)
  })
})
