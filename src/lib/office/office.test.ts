import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { DOMParser } from '@xmldom/xmldom'
import { writeFileSync } from 'node:fs'
import { fixture } from '@/test/images'
import { writeDocx } from './docx'
import { writeXlsx } from './xlsx'
import { writePptx } from './pptx'

const OUT = process.env.OFFICE_OUT // set to keep files for a manual check

/** Every XML part must be well-formed. */
async function parts(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes)
  const xml: Record<string, string> = {}
  for (const name of Object.keys(zip.files)) {
    if (!/\.(xml|rels)$/.test(name)) continue
    const text = await zip.file(name)!.async('string')
    const errors: string[] = []
    new DOMParser({ errorHandler: { error: (m: string) => errors.push(m), fatalError: (m: string) => errors.push(m) } }).parseFromString(text, 'text/xml')
    expect(errors, name).toEqual([])
    xml[name] = text
  }
  return xml
}

describe('office writers', () => {
  it('docx: headings, paragraphs, bullets, page breaks and pictures', async () => {
    const bytes = await writeDocx([
      { blocks: [{ kind: 'h1', text: 'Müqavilə № 42' }, { kind: 'p', text: 'Bakı & <Gəncə> "dırnaq"' }, { kind: 'li', text: 'Birinci bənd' }] },
      { blocks: [], image: { jpg: fixture('plain.jpg'), width: 600, height: 800 } },
    ], 'Sınaq')
    if (OUT) writeFileSync(`${OUT}/t.docx`, bytes)
    const xml = await parts(bytes)
    const doc = xml['word/document.xml']
    expect(doc).toContain('<w:pStyle w:val="Heading1"/>')
    expect(doc).toContain('Bakı &amp; &lt;Gəncə&gt; &quot;dırnaq&quot;')
    expect(doc).toContain('w:type="page"')
    expect(doc).toContain('r:embed="rIdImg2"')
    expect(xml['word/_rels/document.xml.rels']).toContain('media/page2.jpeg')
  })

  it('xlsx: text and numbers in cells, safe unique sheet names', async () => {
    const bytes = await writeXlsx([
      { name: 'Səhifə 1', rows: [['Ad', 'Məbləğ'], ['Əli', 1500.5], ['', 3]] },
      { name: 'Səhifə 1', rows: [] },
      { name: 'a/b:c', rows: [['x']] },
    ])
    if (OUT) writeFileSync(`${OUT}/t.xlsx`, bytes)
    const xml = await parts(bytes)
    expect(xml['xl/worksheets/sheet1.xml']).toContain('<c r="B2"><v>1500.5</v></c>')
    expect(xml['xl/worksheets/sheet1.xml']).toContain('<c r="B3"><v>3</v></c>')
    expect(xml['xl/workbook.xml']).toContain('name="Səhifə 1 2"')
    expect(xml['xl/workbook.xml']).toContain('name="a b c"')
  })

  it('pptx: one slide per picture', async () => {
    const bytes = await writePptx([
      { jpg: fixture('plain.jpg'), width: 842, height: 595, notes: 'Qeyd: Şəki' },
      { jpg: fixture('plain.jpg'), width: 842, height: 595 },
    ], 'Təqdimat')
    if (OUT) writeFileSync(`${OUT}/t.pptx`, bytes)
    const xml = await parts(bytes)
    expect(Object.keys(xml).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(2)
    expect(Object.values(xml).join('')).toContain('Qeyd: Şəki')
  })
})
