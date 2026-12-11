import { describe, expect, it } from 'vitest'
import { readFileSync, writeFileSync } from 'node:fs'
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { fixture } from '@/test/images'
import { fontBytes, pageTexts } from '@/test/pdftext'
import { rasterPdf } from './raster-pdf'

const icc = () => new Uint8Array(readFileSync('src/assets/icc/sRGB_IEC61966-2-1.icc'))

describe('rasterPdf', () => {
  it('puts the picture on the page with invisible, positioned text', async () => {
    const out = await rasterPdf([{
      jpg: fixture('plain.jpg'), width: 400, height: 500,
      words: [{ str: 'Salam Şəki', x: 40, y: 450, size: 14, angle: 0, width: 90 }, { str: 'Привет', x: 40, y: 400, size: 12, angle: 0, width: 50 }],
    }], fontBytes())
    const [t] = await pageTexts(out)
    expect(t.map((x) => x.str)).toEqual(['Salam Şəki', 'Привет'])
    expect(t[0].x).toBeCloseTo(40, 0)
    expect(t[0].y).toBeCloseTo(50, 0)
    expect(t[0].width).toBeCloseTo(90, 0)
  })

  it('writes PDF/A-2b essentials when asked', async () => {
    const out = await rasterPdf([{ jpg: fixture('plain.jpg'), width: 300, height: 300, words: [{ str: 'a', x: 1, y: 1, size: 5, angle: 0, width: 3 }] }], fontBytes(), { icc: icc(), title: 'Müqavilə' })
    writeFileSync('/tmp/claude-0/s/010908845430/scratchpad/pdfa-test.pdf', out)
    const doc = await PDFDocument.load(out, { updateMetadata: false })
    const meta = doc.catalog.lookup(PDFName.of('Metadata')) as PDFRawStream
    const xmp = new TextDecoder().decode(meta.contents)
    expect(xmp).toContain('<pdfaid:part>2</pdfaid:part>')
    expect(xmp).toContain('Müqavilə')
    expect(doc.catalog.lookup(PDFName.of('OutputIntents'))).toBeDefined()
    expect(doc.context.trailerInfo.ID).toBeDefined()
    expect(doc.getTitle()).toBe('Müqavilə')
  })
})
