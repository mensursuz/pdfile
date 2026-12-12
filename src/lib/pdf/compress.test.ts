import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { compressPdf, compressToTarget, recompressImages, targetSize, type ImageEncoder } from './compress'
import { configureQpdf } from '@/lib/qpdf'
import { fixture } from '@/test/images'
import { makePdf } from '@/test/fixtures'

configureQpdf(() => resolve('node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm'))

async function pdfWithBigImages() {
  const doc = await PDFDocument.create()
  const page = doc.addPage([300, 200]) // small page: 600px image is ~144 DPI at full width
  page.drawImage(await doc.embedPng(fixture('big.png')), { x: 0, y: 0, width: 300, height: 200 })
  page.drawImage(await doc.embedJpg(fixture('big.jpg')), { x: 0, y: 0, width: 150, height: 100 })
  page.drawImage(await doc.embedPng(fixture('img.png')), { x: 0, y: 0 }) // tiny: untouched
  return doc.save()
}

const fakeJpeg = fixture('plain.jpg')
const encoder: ImageEncoder = async () => fakeJpeg

function imageDicts(doc: PDFDocument) {
  return doc.context.enumerateIndirectObjects()
    .map(([, o]) => o)
    .filter((o): o is PDFRawStream => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))
}

describe('targetSize', () => {
  it('caps the long side to page size at the target DPI', () => {
    expect(targetSize(3000, 2000, 842, 150)).toEqual([1754, 1169])
  })
  it('never upscales', () => expect(targetSize(100, 50, 842, 150)).toEqual([100, 50]))
})

describe('recompressImages', () => {
  it('replaces large images with smaller JPEGs, leaves tiny ones', async () => {
    const { bytes, replaced } = await recompressImages(await pdfWithBigImages(), { dpi: 100, quality: 0.6 }, encoder)
    expect(replaced).toBe(2)
    const doc = await PDFDocument.load(bytes)
    const dcts = imageDicts(doc).filter((s) => s.dict.get(PDFName.of('Filter')) === PDFName.of('DCTDecode'))
    expect(dcts.length).toBe(2)
    expect(dcts.every((s) => s.dict.get(PDFName.of('ColorSpace')) === PDFName.of('DeviceRGB'))).toBe(true)
  })
  it('keeps the original when the encoder returns null or something bigger', async () => {
    const src = await pdfWithBigImages()
    const { replaced } = await recompressImages(src, { dpi: 100, quality: 0.6 }, async () => null)
    expect(replaced).toBe(0)
  })
})

describe('compressPdf', () => {
  it('low level runs qpdf only and never returns something larger', async () => {
    const src = await makePdf(20)
    const r = await compressPdf(src, 'low', encoder)
    expect(r.bytes.length).toBeLessThanOrEqual(src.length)
    expect((await PDFDocument.load(r.bytes)).getPageCount()).toBe(20)
  })
  it('high level shrinks a PDF with big images', async () => {
    const src = await pdfWithBigImages()
    const r = await compressPdf(src, 'high', encoder)
    expect(r.bytes.length).toBeLessThan(src.length / 2)
  })
})

describe('compressToTarget', () => {
  // Output size grows with pixels and quality, like a real JPEG encoder.
  const sized: ImageEncoder = async (_s, t) => new Uint8Array(Math.round((t.width * t.height * t.quality) / 3)).fill(7)
  it('finds a setting that meets the target', async () => {
    const src = await pdfWithBigImages()
    const target = Math.round(src.length * 0.5)
    const r = await compressToTarget(src, target, sized)
    expect(r.reached).toBe(true)
    expect(r.after).toBeLessThanOrEqual(target)
    expect(r.step).toBeGreaterThan(0)
  })
  it('says so when the target cannot be reached', async () => {
    const src = await pdfWithBigImages()
    const r = await compressToTarget(src, 500, sized)
    expect(r.reached).toBe(false)
    expect(r.after).toBeGreaterThan(500)
    expect(r.after).toBeLessThan(src.length)
  })
  it('returns the file as it is when it is already small enough', async () => {
    const src = await makePdf(1)
    const r = await compressToTarget(src, 10_000_000, sized)
    expect(r).toMatchObject({ reached: true, step: 0, after: src.length })
  })
})
