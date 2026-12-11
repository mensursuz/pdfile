import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { fillForm, readFields } from './forms'
import { fontBytes, pageTexts } from '@/test/pdftext'

async function formPdf() {
  const doc = await PDFDocument.create()
  const p1 = doc.addPage([600, 800])
  const p2 = doc.addPage([600, 800])
  const form = doc.getForm()
  form.createTextField('ad').addToPage(p1, { x: 50, y: 700, width: 300, height: 30 })
  form.createCheckBox('razıyam').addToPage(p1, { x: 50, y: 650, width: 20, height: 20 })
  const dd = form.createDropdown('şəhər')
  dd.addOptions(['Bakı', 'Gəncə', 'Şəki'])
  dd.addToPage(p2, { x: 50, y: 600, width: 200, height: 30 })
  const rg = form.createRadioGroup('cins')
  rg.addOptionToPage('kişi', p2, { x: 50, y: 550, width: 15, height: 15 })
  rg.addOptionToPage('qadın', p2, { x: 100, y: 550, width: 15, height: 15 })
  return doc.save()
}

describe('forms', () => {
  it('reads fields in page order with options', async () => {
    const f = await readFields(await formPdf())
    expect(f.map((x) => [x.name, x.type, x.page])).toEqual([['ad', 'text', 0], ['razıyam', 'checkbox', 0], ['şəhər', 'dropdown', 1], ['cins', 'radio', 1]])
    expect(f[2].options).toEqual(['Bakı', 'Gəncə', 'Şəki'])
  })

  it('fills with Azerbaijani text and reads it back', async () => {
    const out = await fillForm(await formPdf(), { ad: 'Əli Həsənov', razıyam: true, şəhər: 'Şəki', cins: 'qadın' }, { flatten: false }, fontBytes())
    const f = Object.fromEntries((await readFields(out)).map((x) => [x.name, x.value]))
    expect(f).toEqual({ ad: 'Əli Həsənov', razıyam: true, şəhər: 'Şəki', cins: 'qadın' })
  })

  it('flatten bakes values into the page and removes fields', async () => {
    const out = await fillForm(await formPdf(), { ad: 'Əli Həsənov', şəhər: 'Gəncə' }, { flatten: true }, fontBytes())
    expect(await readFields(out)).toEqual([])
    const texts = await pageTexts(out)
    expect(texts[0].map((t) => t.str).join(' ')).toContain('Əli Həsənov')
    expect(texts[1].map((t) => t.str).join(' ')).toContain('Gəncə')
  })
})
