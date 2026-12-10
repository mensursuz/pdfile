import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { extractPdfImages } from './extract-images'
import { fixture } from '@/test/images'
import { makePdf } from '@/test/fixtures'

async function pdfWithImages() {
  const doc = await PDFDocument.create()
  const jpg = await doc.embedJpg(fixture('plain.jpg'))
  const png = await doc.embedPng(fixture('img.png'))
  const alpha = await doc.embedPng(fixture('alpha.png'))
  const p1 = doc.addPage()
  p1.drawImage(jpg, { x: 0, y: 0 })
  p1.drawImage(png, { x: 100, y: 0 })
  p1.drawImage(alpha, { x: 200, y: 0 })
  doc.addPage().drawImage(jpg, { x: 0, y: 0 }) // same image again
  return doc.save()
}

describe('extractPdfImages', () => {
  it('finds each image once and excludes soft masks', async () => {
    const { images, skipped } = await extractPdfImages(await pdfWithImages())
    expect(images).toHaveLength(3)
    expect(skipped).toBe(0)
  })
  it('returns JPEG bytes unchanged', async () => {
    const { images } = await extractPdfImages(await pdfWithImages())
    const jpg = images.find((i) => i.kind === 'jpg')!
    expect(jpg.kind === 'jpg' && [...jpg.bytes]).toEqual([...fixture('plain.jpg')])
  })
  it('decodes Flate RGB pixels with correct size and colours', async () => {
    const { images } = await extractPdfImages(await pdfWithImages())
    const px = images.filter((i) => i.kind === 'pixels')
    const rgb = px.find((i) => i.kind === 'pixels' && i.width === 40)!
    if (rgb.kind !== 'pixels') throw new Error()
    expect(rgb.height).toBe(20)
    expect([...rgb.rgba.slice(0, 4)]).toEqual([30, 30, 200, 255]) // left half blue
    const last = (rgb.width * rgb.height - 1) * 4
    expect([...rgb.rgba.slice(last, last + 4)]).toEqual([200, 30, 30, 255]) // right half red
  })
  it('applies the soft mask as alpha', async () => {
    const { images } = await extractPdfImages(await pdfWithImages())
    const a = images.find((i) => i.kind === 'pixels' && i.width === 16)!
    if (a.kind !== 'pixels') throw new Error()
    expect([...a.rgba.slice(0, 4)]).toEqual([0, 128, 0, 128])
  })
  it('returns nothing for a PDF without images', async () => {
    expect((await extractPdfImages(await makePdf(2))).images).toEqual([])
  })
})
