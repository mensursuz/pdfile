import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { imagesToPdf } from './images-to-pdf'
import { fixture } from '@/test/images'

const jpg = { bytes: fixture('plain.jpg'), kind: 'jpg' as const, width: 40, height: 20 }
const png = { bytes: fixture('img.png'), kind: 'png' as const, width: 40, height: 20 }

describe('imagesToPdf', () => {
  it('one page per image', async () => {
    const doc = await PDFDocument.load(await imagesToPdf([jpg, png], { size: 'a4', orientation: 'auto', margin: 'none' }))
    expect(doc.getPageCount()).toBe(2)
    expect(doc.getPage(0).getSize()).toEqual({ width: 842, height: 595 })
  })
  it('fit pages are image size plus margins', async () => {
    const doc = await PDFDocument.load(await imagesToPdf([png], { size: 'fit', orientation: 'auto', margin: 'large' }))
    expect(doc.getPage(0).getSize()).toEqual({ width: 120, height: 100 })
  })
})
