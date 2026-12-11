import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PDFDocument } from 'pdf-lib'
import { configureQpdf } from '@/lib/qpdf'
import { makePdf } from '@/test/fixtures'
import { repairPdf } from './repair'

configureQpdf(() => resolve('node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm'))

const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('')
const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const pages = async (b: Uint8Array) => (await getDocument({ data: b.slice() }).promise).numPages

describe('repairPdf', () => {
  it('rebuilds a file whose cross-reference table points to the wrong places', async () => {
    const good = await PDFDocument.create()
    for (let i = 0; i < 3; i++) good.addPage([300, 400]).drawText(`page ${i + 1}`)
    const s = latin1(await good.save({ useObjectStreams: false }))
    // Shift every xref offset: readers that trust the table find garbage.
    const broken = bytesOf(s.replace(/(\d{10}) 00000 n/g, (_, n) => `${String(Number(n) + 7).padStart(10, '0')} 00000 n`))
    const r = await repairPdf(broken)
    expect(r.pageCount).toBe(3)
    expect(await pages(r.bytes)).toBe(3)
  })

  it('repairs a truncated file (missing xref and trailer)', async () => {
    const good = await PDFDocument.create()
    for (let i = 0; i < 2; i++) good.addPage([300, 400])
    const s = latin1(await good.save({ useObjectStreams: false }))
    const r = await repairPdf(bytesOf(s.slice(0, s.lastIndexOf('xref'))))
    expect(r.pageCount).toBe(2)
    expect(await pages(r.bytes)).toBe(2)
  })

  it('leaves a healthy file working', async () => {
    const r = await repairPdf(await makePdf(4))
    expect(r.pageCount).toBe(4)
    expect(r.warnings).toEqual([])
  })

  it('rejects something that is not a PDF', async () => {
    await expect(repairPdf(bytesOf('hello world, not a pdf'))).rejects.toMatchObject({ code: 'invalid' })
  })
})
