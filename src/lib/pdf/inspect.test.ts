import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import { configureQpdf } from '@/lib/qpdf'
import { analyzeSize, cleanPrivacy, countRevisions, parsePdfDate, readMetadata, scanPrivacy, writeMetadata, type Metadata } from './inspect'
import { makePdf } from '@/test/fixtures'
import { fixture } from '@/test/images'

configureQpdf(() => resolve('node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm'))

/** A PDF full of things a privacy check should find. */
async function leaky(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([400, 400])
  page.drawText('Secret plan', { x: 40, y: 300, size: 20, font })
  doc.setTitle('Plan'); doc.setAuthor('Əli Həsənov'); doc.setCreator('Word')
  doc.addJavaScript('hello', 'app.alert("hi")')
  await doc.attach(new TextEncoder().encode('salary,1000'), 'maaş.csv', { mimeType: 'text/csv' })
  const ctx = doc.context
  const note = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 30, 30], Contents: PDFString.of('remove me') }))
  const link = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [40, 40, 90, 60], A: { S: 'URI', URI: PDFString.of('https://tracker.example/x') } }))
  page.node.set(PDFName.of('Annots'), ctx.obj([note, link]))
  const extra = ctx.largestObjectNumber + 1
  const first = await doc.save({ useObjectStreams: false })
  // Append an incremental update: an older version stays in the file.
  const tail = new TextEncoder().encode(`\n${extra} 0 obj\n<< /Note (old) >>\nendobj\nstartxref\n0\n%%EOF\n`)
  const out = new Uint8Array(first.length + tail.length)
  out.set(first); out.set(tail, first.length)
  return out
}

describe('metadata', () => {
  it('parses PDF dates', () => {
    expect(parsePdfDate("D:20261212103000+04'00'")?.toISOString()).toBe('2026-12-12T06:30:00.000Z')
    expect(parsePdfDate('D:2026')?.getUTCFullYear()).toBe(2026)
    expect(parsePdfDate('garbage')).toBeUndefined()
  })
  it('reads and writes fields, with a matching XMP packet', async () => {
    const m: Metadata = { title: 'Hesabat', author: 'Aynur Əliyeva', subject: 'Rüblük', keywords: 'maliyyə, 2026', creator: 'pdfile', producer: 'pdfile', created: '2026-01-02T03:04:05.000Z', modified: '' }
    const out = await writeMetadata(await makePdf(1), m)
    const r = await readMetadata(out)
    expect(r).toMatchObject({ title: 'Hesabat', author: 'Aynur Əliyeva', keywords: 'maliyyə, 2026', created: '2026-01-02T03:04:05.000Z', modified: '', hasXmp: true })
    expect(new TextDecoder().decode(out)).toContain('Aynur') // XMP is uncompressed UTF-8
  })
  it('removes everything with removeAll', async () => {
    const out = await writeMetadata(await leaky(), {} as Metadata, { removeAll: true })
    const r = await readMetadata(out)
    expect([r.title, r.author, r.creator, r.hasXmp]).toEqual(['', '', '', false])
  })
})

describe('privacy', () => {
  it('finds metadata, scripts, attachments, comments, links and older versions', async () => {
    const r = await scanPrivacy(await leaky())
    expect(r.metadata.find((m) => m.key === 'Author')?.value).toBe('Əli Həsənov')
    expect(r.javascript).toBeGreaterThan(0)
    expect(r.attachments.map((a) => a.name)).toEqual(['maaş.csv'])
    expect(r.comments).toBe(1)
    expect(r.externalLinks).toEqual(['https://tracker.example/x'])
    expect(r.revisions).toBe(2)
  })
  it('cleans what was chosen and drops older versions', async () => {
    const out = await cleanPrivacy(await leaky(), { metadata: true, javascript: true, attachments: true, comments: true, links: true, layers: true, thumbnails: true })
    const r = await scanPrivacy(out)
    expect(r).toMatchObject({ metadata: [], javascript: 0, attachments: [], comments: 0, externalLinks: [], revisions: 1 })
    expect(countRevisions(out)).toBe(1)
  })
  it('keeps what was not chosen', async () => {
    const out = await cleanPrivacy(await leaky(), { metadata: false, javascript: true, attachments: false, comments: false, links: false, layers: false, thumbnails: false })
    const r = await scanPrivacy(out)
    expect(r.javascript).toBe(0)
    expect(r.attachments.length).toBe(1)
    expect(r.comments).toBe(1)
  })
})

describe('analyzeSize', () => {
  it('attributes bytes to images and fonts', async () => {
    const doc = await PDFDocument.create()
    doc.registerFontkit((await import('@pdf-lib/fontkit')).default)
    const img = await doc.embedJpg(fixture('big.jpg'))
    const font = await doc.embedFont(new Uint8Array((await import('node:fs')).readFileSync('src/assets/fonts/NotoSans-Regular.ttf')))
    const p = doc.addPage([500, 500])
    p.drawImage(img, { x: 0, y: 0, width: 200, height: 200 })
    p.drawText('Salam', { x: 10, y: 450, font, size: 12 })
    doc.addPage([500, 500]).drawImage(img, { x: 0, y: 0, width: 100, height: 100 })
    const r = await analyzeSize(await doc.save())
    expect(r.images.length).toBe(1)
    expect(r.images[0].pages).toEqual([1, 2])
    expect(r.images[0].filter).toBe('DCTDecode')
    expect(r.categories.images).toBeGreaterThan(fixture('big.jpg').length * 0.9)
    expect(r.fonts[0]?.name).toMatch(/Noto/)
    expect(r.categories.fonts).toBeGreaterThan(1000)
  })
})
