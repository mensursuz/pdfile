import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib'
import { configureQpdf, runQpdf } from '@/lib/qpdf'
import { fixture } from '@/test/images'
import { pageTexts } from '@/test/pdftext'
import { applyRedactions } from './redact'

configureQpdf(() => resolve('node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm'))

const SECRET = 'TOP SECRET 4711'
const hex = (s: string) => Array.from(s, (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('').toUpperCase()
const hex16 = (s: string) => Array.from(s, (c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('').toUpperCase()
/** Found as literal, hex or UTF-16 hex string. */
const has = (raw: string, s: string) => [s, hex(s), hex16(s)].some((x) => raw.includes(x))

async function source() {
  const doc = await PDFDocument.create()
  doc.setTitle('Gizli layihə')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const p1 = doc.addPage([600, 800])
  p1.drawText(SECRET, { x: 50, y: 700, size: 20, font })
  p1.setRotation(degrees(90))
  doc.addPage([600, 800]).drawText('public text', { x: 50, y: 700, size: 20, font })
  const form = doc.getForm()
  const f = form.createTextField('ssn')
  f.setText('AZE1234567')
  f.addToPage(p1, { x: 50, y: 600, width: 200, height: 30 })
  doc.addPage([600, 800]) // bookmark-free blank
  return doc.save()
}

/** Every stream decompressed, so a plain byte search finds any leftover text. */
async function rawText(bytes: Uint8Array) {
  const r = await runQpdf(bytes, (i, o) => [i, '--stream-data=uncompress', '--object-streams=disable', o])
  return Buffer.from(r.output!).toString('latin1').toUpperCase()
}

const flat = { index: 0, jpg: fixture('plain.jpg'), width: 800, height: 600 }

describe('applyRedactions', () => {
  it('leaves no trace of the redacted page text or its form values', async () => {
    const before = await rawText(await source())
    expect(has(before, 'SECRET')).toBe(true)
    expect(has(before, 'AZE1234567')).toBe(true)

    const out = await applyRedactions(await source(), [flat], { clean: false })
    const raw = await rawText(out)
    expect(has(raw, 'SECRET')).toBe(false)
    expect(has(raw, 'AZE1234567')).toBe(false)

    const texts = await pageTexts(out)
    expect(texts[0]).toEqual([])
    expect(texts[1].map((t) => t.str).join(' ')).toContain('public text')

    const doc = await PDFDocument.load(out)
    expect(doc.getPageCount()).toBe(3)
    const p = doc.getPage(0)
    expect(p.getRotation().angle).toBe(0)
    expect([p.getWidth(), p.getHeight()]).toEqual([800, 600])
    expect(doc.getTitle()).toBe('Gizli layihə') // kept without "clean"
  })

  it('clean removes metadata and the form', async () => {
    const out = await applyRedactions(await source(), [flat], { clean: true })
    const doc = await PDFDocument.load(out)
    expect(doc.getTitle()).toBeUndefined()
    expect(doc.catalog.get(doc.context.obj('AcroForm') as never)).toBeUndefined()
    const raw = await rawText(out)
    expect(has(raw, 'GIZLI')).toBe(false)
  })
})
