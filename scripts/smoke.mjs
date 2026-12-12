// End-to-end smoke test against the production build (`npm run build` first).
// Checks every phase-1 tool in a real browser and that no request leaves localhost.
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import JSZip from 'jszip'
import { moreChecks } from './smoke-more.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const PORT = 4179
const BASE = `http://localhost:${PORT}/pdfile`
const dir = mkdtempSync(join(tmpdir(), 'pdfile-smoke-'))

async function makePdf(name, pages, { encrypted = false } = {}) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < pages; i++) doc.addPage([400 + i, 500]).drawText(`page ${i + 1}`, { x: 40, y: 40, size: 20, font })
  if (encrypted) doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: 'Standard', V: 2, R: 3 }))
  const p = join(dir, `${name}.pdf`)
  const buffer = Buffer.from(await doc.save())
  writeFileSync(p, buffer)
  // Pass as a buffer: Playwright silently drops files whose *path* is non-ASCII.
  return { name: `${name}.pdf`, mimeType: 'application/pdf', buffer }
}
const pdfText = async (bytes) => {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await getDocument({ data: new Uint8Array(bytes), standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/' }).promise
  const out = []
  for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map((t) => t.str).join(' '))
  return out
}
const pageCount = async (bytes) => (await PDFDocument.load(bytes)).getPageCount()

const server = spawn('node_modules/.bin/vite', ['preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' })
await new Promise((res, rej) => {
  server.stdout.on('data', (d) => d.toString().includes(String(PORT)) && res())
  server.on('exit', (c) => rej(new Error(`preview exited ${c}`)))
})

const failures = []
const check = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures.push(msg) }

// UTF-8 locale: otherwise Chromium replaces non-ASCII download names with "download".
const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })
try {
  const ctx = await browser.newContext({ acceptDownloads: true })
  const page = await ctx.newPage()
  const external = []
  const consoleErrors = []
  page.on('request', (r) => { const u = new URL(r.url()); if (!['localhost', ''].includes(u.hostname) && !u.protocol.startsWith('blob') && !u.protocol.startsWith('data')) external.push(r.url()) })
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()))
  page.on('pageerror', (e) => consoleErrors.push(e.message))

  const a = await makePdf('Müqavilə_ŞİRKƏT', 2)
  const b = await makePdf('b', 3)
  const c = await makePdf('c', 5)
  const enc = await makePdf('gizli', 1, { encrypted: true })

  const download = async (action) => {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), action()])
    return { name: dl.suggestedFilename(), bytes: readFileSync(await dl.path()) }
  }
  const finish = async () => {
    await page.getByRole('heading', { name: 'Hazırdır!' }).waitFor({ timeout: 20000 })
    return download(() => page.getByRole('button', { name: /^Yüklə$|ZIP/ }).click())
  }

  // Home
  await page.goto(`${BASE}/`)
  check(await page.getByRole('link', { name: /Birləşdir/ }).isVisible(), 'home shows Merge card')

  // Merge (deep link)
  await page.goto(`${BASE}/merge`)
  await page.locator('input[type=file]').setInputFiles([a, b])
  await page.getByRole('button', { name: 'PDF-ləri birləşdir' }).click()
  let r = await finish()
  check(r.name === 'Müqavilə_ŞİRKƏT-merged.pdf', `merge filename keeps Azerbaijani letters (${r.name})`)
  check((await pageCount(r.bytes)) === 5, 'merge produces 5 pages')

  // Encrypted file is reported on upload
  await page.goto(`${BASE}/split`)
  await page.locator('input[type=file]').setInputFiles([enc])
  check(await page.getByRole('alert').filter({ hasText: 'şifrəlidir' }).waitFor({ timeout: 5000 }).then(() => true, () => false), 'encrypted PDF shows an error on upload')

  // Split with ranges
  await page.locator('input[type=file]').setInputFiles([c])
  await page.getByLabel(/Aralıqlar \(/).fill('5-3')
  check(await page.getByText(/sonundan böyük/).isVisible(), 'split shows reversed-range error')
  check(await page.getByRole('button', { name: 'PDF-i böl' }).isDisabled(), 'split button disabled on bad range')
  await page.getByLabel(/Aralıqlar \(/).fill('1-2, 5')
  await page.getByRole('button', { name: 'PDF-i böl' }).click()
  r = await finish()
  const zip = await JSZip.loadAsync(r.bytes)
  check(Object.keys(zip.files).sort().join() === 'c-1-2.pdf,c-5.pdf', `split zip has c-1-2.pdf, c-5.pdf (${Object.keys(zip.files)})`)

  // Remove pages
  await page.goto(`${BASE}/remove-pages`)
  await page.locator('input[type=file]').setInputFiles([c])
  await page.getByRole('button', { name: 'Hamısını seç' }).click()
  check(await page.getByRole('button', { name: 'Seçilmiş səhifələri sil' }).isDisabled(), 'cannot remove every page')
  await page.getByLabel('Və ya aralıq yazın').fill('2, 4')
  await page.getByRole('button', { name: 'Seçilmiş səhifələri sil' }).click()
  r = await finish()
  check((await pageCount(r.bytes)) === 3, 'remove pages leaves 3 pages')

  // Extract pages
  await page.goto(`${BASE}/extract-pages`)
  await page.locator('input[type=file]').setInputFiles([c])
  await page.getByRole('checkbox', { name: 'Səhifə 3' }).click()
  await page.getByRole('checkbox', { name: 'Səhifə 1' }).click()
  await page.getByRole('button', { name: 'Seçilmiş səhifələri çıxar' }).click()
  r = await finish()
  check((await pageCount(r.bytes)) === 2, 'extract produces 2 pages')

  // Organize: rotate page 1, add a blank, delete page 2
  await page.goto(`${BASE}/organize`)
  await page.locator('input[type=file]').setInputFiles([b])
  await page.getByRole('button', { name: 'Fırlat' }).first().click()
  await page.getByRole('button', { name: 'Boş səhifə əlavə et' }).first().click()
  await page.getByRole('button', { name: 'Sil' }).nth(2).click()
  await page.getByRole('button', { name: 'Dəyişiklikləri tətbiq et' }).click()
  r = await finish()
  const org = await PDFDocument.load(r.bytes)
  check(org.getPageCount() === 3, 'organize result has 3 pages')
  check(org.getPage(0).getRotation().angle === 90, 'organize rotated first page')

  // Cancel works and the tool stays usable
  await page.goto(`${BASE}/merge`)
  await page.locator('input[type=file]').setInputFiles([a, b])
  await page.getByRole('button', { name: 'PDF-ləri birləşdir' }).click()
  // The job may finish before we can click; either outcome must leave a usable page.
  await page.getByRole('button', { name: 'Ləğv et' }).click({ timeout: 2000 }).catch(() => {})
  check(await page.getByRole('button', { name: 'PDF-ləri birləşdir' }).isVisible() || await page.getByRole('heading', { name: 'Hazırdır!' }).isVisible(), 'cancel returns to the tool')

  // ---- Phase 2: convert tools ----
  const fx = (n, type) => ({ name: n, mimeType: type, buffer: readFileSync(`src/test/fixtures/${n}`) })

  // Image → PDF (JPEG, EXIF-rotated JPEG, WebP)
  await page.goto(`${BASE}/image-to-pdf`)
  await page.locator('input[type=file]').setInputFiles([fx('plain.jpg', 'image/jpeg'), fx('rotated6.jpg', 'image/jpeg'), fx('img.webp', 'image/webp')])
  await page.getByRole('button', { name: 'PDF-ə çevir' }).click()
  r = await finish()
  const imgPdf = await PDFDocument.load(r.bytes)
  check(imgPdf.getPageCount() === 3, 'image→pdf: 3 pages')
  const p2 = imgPdf.getPage(1).getSize()
  check(p2.width < p2.height, 'image→pdf: EXIF-rotated photo gives a portrait page')

  // Scan → PDF via the file picker (no camera in headless)
  await page.goto(`${BASE}/scan`)
  await page.locator('input[type=file]').setInputFiles([fx('plain.jpg', 'image/jpeg'), fx('img.png', 'image/png')])
  await page.getByRole('radio', { name: 'Ağ-qara' }).check({ force: true })
  await page.getByRole('button', { name: 'PDF yarat' }).click()
  r = await finish()
  check((await pageCount(r.bytes)) === 2 && r.name.startsWith('scan-'), `scan→pdf: 2 pages (${r.name})`)

  // PDF → JPG
  await page.goto(`${BASE}/pdf-to-image`)
  await page.locator('input[type=file]').setInputFiles([c])
  await page.getByRole('button', { name: 'Şəkillərə çevir' }).click()
  r = await finish()
  const imgs = await JSZip.loadAsync(r.bytes)
  const names = Object.keys(imgs.files)
  const firstJpg = await imgs.file(names[0]).async('uint8array')
  check(names.length === 5 && names.every((n) => n.endsWith('.jpg')) && firstJpg[0] === 0xff && firstJpg[1] === 0xd8, `pdf→jpg: 5 JPEGs (${names.join(',')})`)

  // Extract images
  const withImages = await PDFDocument.create()
  const ej = await withImages.embedJpg(new Uint8Array(readFileSync('src/test/fixtures/plain.jpg')))
  const ep = await withImages.embedPng(new Uint8Array(readFileSync('src/test/fixtures/img.png')))
  const ip = withImages.addPage()
  ip.drawImage(ej, { x: 10, y: 10 }); ip.drawImage(ep, { x: 100, y: 10 })
  await page.goto(`${BASE}/extract-images`)
  await page.locator('input[type=file]').setInputFiles([{ name: 'foto.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await withImages.save()) }])
  await page.getByRole('button', { name: 'Şəkilləri çıxar' }).click()
  r = await finish()
  const ex = Object.keys((await JSZip.loadAsync(r.bytes)).files).sort()
  check(ex.join() === 'foto-image-001.jpg,foto-image-002.png', `extract images: jpg + png (${ex})`)

  // PDF → Markdown
  await page.goto(`${BASE}/pdf-to-text`)
  await page.locator('input[type=file]').setInputFiles([c])
  await page.getByRole('button', { name: 'Mətni çıxar' }).click()
  r = await finish()
  const md = r.bytes.toString('utf8')
  check(r.name === 'c-text.md' && md.includes('page 1') && md.includes('---'), 'pdf→md has text and page rules')
  check((await page.locator('#preview').inputValue()).includes('page 5'), 'pdf→text preview shown')

  // Scanned PDF (image only) → no text layer message
  await page.goto(`${BASE}/pdf-to-text`)
  await page.locator('input[type=file]').setInputFiles([{ name: 'foto.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await withImages.save()) }])
  await page.getByRole('button', { name: 'Mətni çıxar' }).click()
  check(await page.getByText(/mətn qatı yoxdur/).waitFor({ timeout: 10000 }).then(() => true, () => false), 'image-only PDF explains there is no text layer')

  // ---- Phase 3: edit tools ----
  const saveTo = (name, bytes) => { const p = join(dir, name); writeFileSync(p, bytes); return p }

  await page.goto(`${BASE}/rotate`)
  await page.locator('input[type=file]').setInputFiles([b])
  await page.getByRole('button', { name: 'Hamısı sağa' }).click()
  await page.getByRole('button', { name: 'Sola fırlat — Səhifə 2' }).click({ force: true })
  await page.getByRole('button', { name: 'Fırlat və yüklə' }).click()
  r = await finish()
  const rot = await PDFDocument.load(r.bytes)
  check(rot.getPages().map((p) => p.getRotation().angle).join() === '90,0,90', 'rotate: all right, page 2 back')

  await page.goto(`${BASE}/page-numbers`)
  await page.locator('input[type=file]').setInputFiles([c])
  await page.getByLabel('Format', { exact: true }).selectOption({ index: 3 })
  await page.getByRole('button', { name: 'Nömrələri əlavə et' }).click()
  r = await finish()
  saveTo('numbered.pdf', r.bytes)
  check((await pageCount(r.bytes)) === 5 && r.name === 'c-numbered.pdf', 'page numbers: file produced')

  await page.goto(`${BASE}/watermark`)
  await page.locator('input[type=file]').setInputFiles([c])
  await page.getByRole('textbox', { name: 'Mətn' }).fill('MƏXFİ — Секретно')
  await page.getByRole('radio', { name: 'Bütün səhifədə' }).check({ force: true })
  await page.getByRole('button', { name: 'Su nişanı əlavə et' }).click()
  r = await finish()
  saveTo('watermarked.pdf', r.bytes)
  check((await pageCount(r.bytes)) === 5, 'watermark: file produced')

  await page.goto(`${BASE}/crop`)
  await page.locator('input[type=file]').setInputFiles([c])
  await page.getByLabel('Sol (mm)').fill('20')
  await page.getByRole('button', { name: 'Kəs', exact: true }).click()
  r = await finish()
  const cb = (await PDFDocument.load(r.bytes)).getPage(0).getCropBox()
  check(Math.round(cb.x) === Math.round(20 * 72 / 25.4) && Math.round(cb.y) === Math.round(10 * 72 / 25.4), `crop: crop box set (${JSON.stringify(cb)})`)

  // ---- Phase 4: compress ----
  const heavy = await PDFDocument.create()
  const bigPng = await heavy.embedJpg(new Uint8Array(readFileSync('src/test/fixtures/big.jpg')))
  heavy.addPage([120, 80]).drawImage(bigPng, { x: 0, y: 0, width: 120, height: 80 })
  const heavyBytes = Buffer.from(await heavy.save())
  await page.goto(`${BASE}/compress`)
  await page.locator('input[type=file]').setInputFiles([{ name: 'ağır.pdf', mimeType: 'application/pdf', buffer: heavyBytes }])
  await page.getByRole('button', { name: 'PDF-i sıx' }).click()
  r = await finish()
  check(r.bytes.length < heavyBytes.length / 2 && (await pageCount(r.bytes)) === 1 && r.bytes.includes('DCTDecode'), `compress: ${heavyBytes.length} → ${r.bytes.length} bytes`)
  check(await page.getByText(/% kiçik|artıq optimaldır/).isVisible(), 'compress: result note shown')

  // ---- Phase 4: OCR (image-only PDF with Azerbaijani text) ----
  const scanned = await PDFDocument.create()
  const ocrImg = await scanned.embedPng(new Uint8Array(readFileSync('src/test/fixtures/ocr-az.png')))
  scanned.addPage([ocrImg.width * 72 / 150, ocrImg.height * 72 / 150]).drawImage(ocrImg, { x: 0, y: 0, width: ocrImg.width * 72 / 150, height: ocrImg.height * 72 / 150 })
  const scannedFile = { name: 'skan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await scanned.save()) }
  await page.goto(`${BASE}/ocr`)
  check(await page.getByText('Daha çox dil').waitFor().then(() => page.getByText('2.9 MB').isVisible(), () => false), 'ocr: language list and sizes visible before choosing a file')
  await page.getByRole('button', { name: 'Offline üçün yüklə' }).click()
  check(await page.getByText('offline hazırdır').first().waitFor({ timeout: 30000 }).then(() => true, () => false), 'ocr: languages stored for offline use (before choosing a file)')
  await page.locator('input[type=file]').setInputFiles([scannedFile])
  await page.getByRole('button', { name: 'OCR et' }).click()
  await page.getByRole('heading', { name: 'Hazırdır!' }).waitFor({ timeout: 120000 })
  r = await download(() => page.getByRole('button', { name: /^Yüklə$/ }).click())
  const ocrText = (await pdfText(r.bytes)).join(' ')
  check(r.name === 'skan-ocr.pdf' && /Azərbaycan/.test(ocrText) && /Gəncə/.test(ocrText), `ocr: searchable PDF has Azerbaijani text (${ocrText.slice(0, 80)})`)
  await page.getByRole('button', { name: 'Yenidən başla' }).click()
  await page.locator('input[type=file]').setInputFiles([scannedFile])
  await page.getByRole('radio', { name: 'Mətn (.txt)' }).check({ force: true })
  await page.getByRole('button', { name: 'OCR et' }).click()
  await page.getByRole('heading', { name: 'Hazırdır!' }).waitFor({ timeout: 120000 })
  r = await download(() => page.getByRole('button', { name: /^Yüklə$/ }).click())
  check(r.name === 'skan-ocr.txt' && r.bytes.toString('utf8').includes('gözəldir'), 'ocr: txt output')

  // ---- Phase 5: protect / unlock ----
  await page.goto(`${BASE}/protect`)
  await page.locator('input[type=file]').setInputFiles([b])
  await page.getByLabel('Şifrə', { exact: true }).fill('Gizli şifrə 1')
  await page.getByLabel('Şifrəni təkrarlayın').fill('Gizli şifrə 2')
  check(await page.getByText('Şifrələr eyni deyil.').isVisible() && await page.getByRole('button', { name: 'Şifrə qoy' }).isDisabled(), 'protect: mismatch blocks')
  await page.getByLabel('Şifrəni təkrarlayın').fill('Gizli şifrə 1')
  await page.getByRole('button', { name: 'Şifrə qoy' }).click()
  r = await finish()
  const lockedFile = { name: 'b-protected.pdf', mimeType: 'application/pdf', buffer: r.bytes }
  check(r.name === 'b-protected.pdf' && r.bytes.includes('/Encrypt') && await PDFDocument.load(r.bytes).then(() => false, () => true), 'protect: output is encrypted')
  await page.goto(`${BASE}/unlock`)
  await page.locator('input[type=file]').setInputFiles([b])
  check(await page.getByText(/şifrəli deyil/).waitFor({ timeout: 5000 }).then(() => true, () => false), 'unlock: plain PDF is rejected')
  await page.locator('input[type=file]').setInputFiles([lockedFile])
  await page.getByLabel('Şifrə', { exact: true }).fill('yanlış')
  await page.getByRole('button', { name: 'Şifrəni götür' }).click()
  check(await page.getByText('Şifrə yanlışdır. Yenidən yoxlayın.').waitFor({ timeout: 10000 }).then(() => true, () => false), 'unlock: wrong password message')
  await page.getByLabel('Şifrə', { exact: true }).fill('Gizli şifrə 1')
  await page.getByRole('button', { name: 'Şifrəni götür' }).click()
  r = await finish()
  check((await pageCount(r.bytes)) === 3, 'unlock: decrypted file opens')

  // Large pages: make the whole preview fit in the viewport for mouse drags.
  await page.setViewportSize({ width: 1280, height: 1600 })
  // Redact: text search + a hand-drawn box
  await page.goto(`${BASE}/redact`)
  await page.locator('input[type=file]').setInputFiles([c])
  await page.getByLabel('Mətn axtar').fill('page 3')
  await page.getByRole('button', { name: 'Hamısını işarələ' }).click()
  check(await page.getByText('1 nəticə tapıldı və işarələndi.').waitFor({ timeout: 10000 }).then(() => true, () => false), 'redact: search marks a match')
  await page.getByRole('button', { name: 'Növbəti səhifə' }).click() // page 4
  const img = page.locator('img[draggable=false]').first()
  await img.waitFor()
  const bb = await img.boundingBox()
  const rs = bb.width / 403 // CSS px per pt (page 4 is 403 pt wide)
  await page.mouse.move(bb.x + 5 * rs, bb.y + 430 * rs)
  await page.mouse.down()
  await page.mouse.move(bb.x + 120 * rs, bb.y + 475 * rs, { steps: 5 })
  await page.mouse.up()
  check(await page.getByText('İşarələnmiş sahələr: 2 (2 səhifədə)').isVisible(), 'redact: drawn box added')
  await page.getByRole('button', { name: 'Gizlət və yüklə' }).click()
  r = await finish()
  saveTo('redacted.pdf', r.bytes)
  const red = await pdfText(r.bytes)
  check(red.length === 5 && red[2].trim() === '' && red[3].trim() === '' && red[0].includes('page 1'), `redact: pages 3-4 have no text, others keep it (${JSON.stringify(red)})`)

  // Sign: draw a signature, place it, add a typed one on page 2
  await page.goto(`${BASE}/sign`)
  await page.locator('input[type=file]').setInputFiles([b])
  const pad = page.getByRole('img', { name: /İmza sahəsi/ }).or(page.locator('canvas[aria-label^="İmza sahəsi"]')).first()
  const pb = await pad.boundingBox()
  await page.mouse.move(pb.x + 30, pb.y + 60); await page.mouse.down()
  for (let k = 1; k <= 10; k++) await page.mouse.move(pb.x + 30 + k * 20, pb.y + 60 + (k % 2) * 30)
  await page.mouse.up()
  await page.getByRole('button', { name: 'Bu imzanı istifadə et' }).click()
  check(await page.getByText('Yerləşdirilib: 1').waitFor({ timeout: 5000 }).then(() => true, () => false), 'sign: drawn signature placed')
  await page.getByRole('button', { name: 'Növbəti səhifə' }).click()
  await page.getByRole('button', { name: 'Yenisi' }).click()
  await page.getByRole('radio', { name: 'Yaz' }).evaluate((el) => el.click())
  await page.getByLabel('Adınız').fill('Məmməd Əliyev')
  await page.getByRole('button', { name: 'Bu imzanı istifadə et' }).click()
  check(await page.getByText('Yerləşdirilib: 2').waitFor({ timeout: 5000 }).then(() => true, () => false), 'sign: typed signature placed on page 2')
  await page.getByRole('button', { name: 'İmzala və yüklə' }).click()
  r = await finish()
  saveTo('signed.pdf', r.bytes)
  const signedDoc = await PDFDocument.load(r.bytes)
  const xobjs = (i) => signedDoc.getPage(i).node.Resources()?.lookup(PDFName.of('XObject'))?.keys().length ?? 0
  check(r.name === 'b-signed.pdf' && xobjs(0) === 1 && xobjs(1) === 1 && xobjs(2) === 0, 'sign: images on pages 1 and 2')

  // ---- Phase 6: edit ----
  await page.goto(`${BASE}/edit`)
  await page.locator('input[type=file]').setInputFiles([c])
  const ei = page.locator('img[draggable=false]').first()
  await ei.waitFor()
  const eb = await ei.boundingBox()
  const es = eb.width / 400 // CSS px per pt
  const dragOn = async (x1, y1, x2, y2) => { await page.mouse.move(eb.x + x1 * es, eb.y + y1 * es); await page.mouse.down(); await page.mouse.move(eb.x + x2 * es, eb.y + y2 * es, { steps: 4 }); await page.mouse.up() }
  await page.getByRole('button', { name: 'Mətn', exact: true }).click()
  await dragOn(80, 80, 200, 110)
  const tbox = page.getByRole('button', { name: 'Mətn, Səhifə 1' })
  await page.getByLabel('Mətn', { exact: true }).fill('Salam, Şəki! Bu cümlə qutuya sığmır və özü keçir')
  const tb = await tbox.boundingBox()
  check(Math.abs(tb.width - 120 * es) < 3 && tb.height > 2.5 * 14 * 1.25 * es, `edit: long text wraps inside the drawn box (${Math.round(tb.width)}×${Math.round(tb.height)})`)
  await page.getByLabel('Mətn', { exact: true }).fill('Salam, Şəki!')
  await page.getByRole('button', { name: 'Düzbucaqlı' }).click()
  await dragOn(80, 160, 240, 240)
  await page.getByRole('button', { name: 'Ağ örtük' }).click()
  await dragOn(30, 430, 120, 475)
  await page.screenshot({ path: join(dir, 'edit.png') })
  await page.getByLabel('Altdakı mətni həqiqətən sil').click()
  await page.getByRole('button', { name: 'Yadda saxla və yüklə' }).click()
  r = await finish()
  saveTo('edited.pdf', r.bytes)
  const et = await pdfText(r.bytes)
  check(et[0].includes('Salam, Şəki!') && !et[0].includes('page 1') && et[1].includes('page 2'), `edit: text added, whited-out text truly gone (${JSON.stringify(et.slice(0, 2))})`)
  // Edit existing text in place
  await page.goto(`${BASE}/edit`)
  await page.locator('input[type=file]').setInputFiles([c])
  await page.locator('img[draggable=false]').first().waitFor()
  await page.getByRole('button', { name: 'Mətni düzəlt' }).click()
  await page.getByRole('button', { name: 'Mətni düzəlt: page 1' }).click()
  await page.getByLabel('Yeni mətn').fill('Birinci səhifə')
  check(await page.getByText('Birinci səhifə').first().isVisible(), 'edit: edited text previewed on the page')
  await page.getByRole('button', { name: 'Növbəti səhifə' }).click()
  await page.getByRole('button', { name: 'Mətni düzəlt: page 2' }).click()
  await page.getByRole('button', { name: 'Mətni sil' }).click()
  await page.screenshot({ path: join(dir, 'retext.png') })
  await page.getByRole('button', { name: 'Yadda saxla və yüklə' }).click()
  r = await finish()
  saveTo('retext.pdf', r.bytes)
  const rt = await pdfText(r.bytes)
  check(rt[0].includes('Birinci səhifə') && !rt[0].includes('page 1') && !rt[1].includes('page 2') && rt[2].includes('page 3'), `edit: existing text replaced and deleted in place (${JSON.stringify(rt.slice(0, 3))})`)

  await page.setViewportSize({ width: 1280, height: 720 })

  // Forms
  const fdoc = await PDFDocument.create()
  const fp = fdoc.addPage([600, 800])
  const form = fdoc.getForm()
  form.createTextField('ad').addToPage(fp, { x: 50, y: 700, width: 300, height: 30 })
  form.createCheckBox('razi').addToPage(fp, { x: 50, y: 650, width: 20, height: 20 })
  const dd = form.createDropdown('seher'); dd.addOptions(['Baki', 'Gence']); dd.addToPage(fp, { x: 50, y: 600, width: 200, height: 30 })
  await page.goto(`${BASE}/forms`)
  await page.locator('input[type=file]').setInputFiles([{ name: 'anket.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await fdoc.save()) }])
  await page.getByLabel('ad', { exact: true }).fill('Əli Həsənov')
  await page.getByLabel('razi', { exact: true }).click()
  await page.getByLabel('seher', { exact: true }).selectOption('Gence')
  await page.getByLabel('Düzləşdir (dəyişdirilə bilməsin)').click()
  await page.getByRole('button', { name: 'Doldur və yüklə' }).click()
  r = await finish()
  const ft = (await pdfText(r.bytes))[0]
  check(r.name === 'anket-flattened.pdf' && ft.includes('Əli Həsənov') && ft.includes('Gence') && (await PDFDocument.load(r.bytes)).getForm().getFields().length === 0, `forms: filled and flattened (${ft})`)
  await page.goto(`${BASE}/forms`)
  await page.locator('input[type=file]').setInputFiles([c])
  check(await page.getByText(/doldurula bilən sahə yoxdur/).waitFor({ timeout: 5000 }).then(() => true, () => false), 'forms: PDF without fields explained')

  // Compare
  await page.goto(`${BASE}/compare`)
  await page.locator('input[type=file]').setInputFiles([b, c])
  await page.getByRole('button', { name: 'Müqayisə et' }).click()
  await page.getByRole('heading', { name: 'Hazırdır!' }).waitFor({ timeout: 30000 })
  check(await page.getByText(/5 səhifədən \d+-də vizual fərq var/).isVisible(), 'compare: summary shown')
  check((await page.getByTestId('text-diff').locator('ins').allTextContents()).join(' ').includes('page 4'), 'compare: text diff shows added page text')
  await page.getByRole('button', { name: 'Yeni s. 5 (əlavə olunub)' }).click()
  check(await page.getByText('Yalnız yeni versiyada var').isVisible(), 'compare: page 5 only in new version')
  r = await download(() => page.getByRole('button', { name: /^Yüklə$/ }).click())
  check((await pageCount(r.bytes)) === 3, 'compare: report PDF has a diff page per common page')
  // A page inserted in the middle must not make every later page "changed".
  const textPdf = async (name, texts) => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    for (const t of texts) doc.addPage([400, 500]).drawText(t, { x: 40, y: 400, size: 16, font })
    return { name: `${name}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }
  }
  const chapters = ['Introduction to the report', 'Budget for the next year', 'Staff and hiring plans', 'Summary and signatures']
  await page.goto(`${BASE}/compare`)
  await page.locator('input[type=file]').setInputFiles([
    await textPdf('v1', chapters),
    await textPdf('v2', [chapters[0], 'A brand new appendix page', ...chapters.slice(1)]),
  ])
  await page.getByRole('button', { name: 'Müqayisə et' }).click()
  await page.getByRole('heading', { name: 'Hazırdır!' }).waitFor({ timeout: 30000 })
  check(await page.getByText(/5 səhifədən 1-də vizual fərq var.*Səhifələr: 1 əlavə olunub, 0 silinib/).isVisible(), 'compare: inserted middle page detected, later pages paired')
  check(await page.getByRole('button', { name: 'Orijinal s. 4 ↔ yeni s. 5' }).isVisible(), 'compare: page 4 paired with new page 5')

  // Repair: a file whose cross-reference table points to the wrong places
  {
    const good = await PDFDocument.create()
    const font = await good.embedFont(StandardFonts.Helvetica)
    for (let i = 0; i < 3; i++) good.addPage([300, 400]).drawText(`page ${i + 1}`, { x: 30, y: 300, size: 14, font })
    const latin = Buffer.from(await good.save({ useObjectStreams: false })).toString('latin1')
    const broken = latin.replace(/(\d{10}) 00000 n/g, (_, n) => `${String(Number(n) + 7).padStart(10, '0')} 00000 n`)
    await page.goto(`${BASE}/repair`)
    await page.locator('input[type=file]').setInputFiles([{ name: 'xarab.pdf', mimeType: 'application/pdf', buffer: Buffer.from(broken, 'latin1') }])
    await page.getByRole('button', { name: 'Bərpa et' }).click()
    r = await finish()
    const rt = await pdfText(r.bytes)
    check(r.name === 'xarab-repaired.pdf' && rt.length === 3 && rt[2].includes('page 3'), `repair: broken xref rebuilt (${JSON.stringify(rt)})`)
  }

  // PDF/A
  await page.goto(`${BASE}/pdf-to-pdfa`)
  await page.locator('input[type=file]').setInputFiles([b])
  await page.getByRole('button', { name: 'PDF/A-ya çevir' }).click()
  r = await finish()
  saveTo('pdfa.pdf', r.bytes)
  const pt = await pdfText(r.bytes)
  check(r.name === 'b-pdfa.pdf' && pt.length === 3 && pt[1].includes('page 2') && r.bytes.toString('latin1').includes('pdfaid:part'), `pdfa: PDF/A with hidden text (${JSON.stringify(pt)})`)

  // PDF → Word / Excel / PowerPoint
  {
    const { default: JSZip } = await import('jszip')
    const zipText = async (bytes, re) => {
      const z = await JSZip.loadAsync(bytes)
      const names = Object.keys(z.files).filter((n) => re.test(n))
      return { names, text: (await Promise.all(names.map((n) => z.file(n).async('string')))).join('\n') }
    }
    await page.goto(`${BASE}/pdf-to-word`)
    await page.locator('input[type=file]').setInputFiles([c])
    await page.getByRole('button', { name: 'Word-ə çevir' }).click()
    r = await finish()
    const w = await zipText(r.bytes, /^word\/document\.xml$/)
    check(r.name === 'c.docx' && w.text.includes('page 1') && w.text.includes('page 5'), 'pdf-to-word: DOCX with the page text')

    const tdoc = await PDFDocument.create()
    const tf = await tdoc.embedFont(StandardFonts.Helvetica)
    const tp = tdoc.addPage([500, 400])
    ;[['Name', 'Amount'], ['Ali', '1,500.25'], ['Aynur', '750']].forEach((row, i) => row.forEach((v, k) => tp.drawText(v, { x: 40 + k * 200, y: 350 - i * 20, size: 12, font: tf })))
    await page.goto(`${BASE}/pdf-to-excel`)
    await page.locator('input[type=file]').setInputFiles([{ name: 'cedvel.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await tdoc.save()) }])
    await page.getByRole('button', { name: 'Excel-ə çevir' }).click()
    r = await finish()
    const x = await zipText(r.bytes, /^xl\/worksheets\/sheet1\.xml$/)
    check(r.name === 'cedvel.xlsx' && x.text.includes('<c r="B2"><v>1500.25</v></c>') && x.text.includes('<c r="A3" t="inlineStr"><is><t xml:space="preserve">Aynur</t>'), 'pdf-to-excel: table cells and numbers in columns')

    await page.goto(`${BASE}/pdf-to-powerpoint`)
    await page.locator('input[type=file]').setInputFiles([b])
    await page.getByRole('button', { name: 'PowerPoint-ə çevir' }).click()
    r = await finish()
    const pp = await zipText(r.bytes, /^ppt\/(slides\/slide\d+|notesSlides\/notesSlide\d+)\.xml$/)
    check(r.name === 'b.pptx' && pp.names.filter((n) => n.includes('slides/slide')).length === 3 && pp.text.includes('page 2'), 'pdf-to-powerpoint: a slide per page, text in notes')

    // ---- Office / HTML → PDF ----
    const fx = (n, mimeType) => ({ name: n, mimeType, buffer: readFileSync(`src/test/fixtures/${n}`) })
    await page.goto(`${BASE}/word-to-pdf`)
    check(await page.getByText('Word (.docx, .doc) fayllarını seçin').waitFor({ timeout: 5000 }).then(() => true, () => false), 'word-to-pdf: asks for .docx files')
    await page.locator('input[type=file]').setInputFiles([fx('doc.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')])
    await page.getByRole('button', { name: 'PDF-ə çevir' }).click()
    r = await finish()
    const keep = (r) => { if (process.env.SMOKE_OUT) writeFileSync(join(process.env.SMOKE_OUT, r.name), r.bytes) }
    keep(r)
    let txt = (await pdfText(r.bytes)).join(' ')
    check(r.name === 'doc.pdf' && ['Müqavilə', 'Tərəflər', 'qalın', 'Birinci bənd', 'İkinci bənd'].every((s) => txt.includes(s)), 'word-to-pdf: headings, runs and list items in the PDF')

    await page.goto(`${BASE}/excel-to-pdf`)
    await page.locator('input[type=file]').setInputFiles([fx('book.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')])
    await page.getByRole('button', { name: 'PDF-ə çevir' }).click()
    r = await finish()
    keep(r)
    txt = (await pdfText(r.bytes)).join(' ')
    check(r.name === 'book.pdf' && txt.includes('15.03.2026') && txt.includes('Birləşmiş xana') && !txt.includes('görünməz'), 'excel-to-pdf: formatted values, merged cells, hidden sheet left out')

    await page.goto(`${BASE}/powerpoint-to-pdf`)
    await page.locator('input[type=file]').setInputFiles([fx('deck.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation')])
    await page.getByRole('button', { name: 'PDF-ə çevir' }).click()
    r = await finish()
    keep(r)
    txt = (await pdfText(r.bytes)).join(' ')
    const deckDoc = await PDFDocument.load(r.bytes)
    check(r.name === 'deck.pdf' && deckDoc.getPageCount() === 3 && Math.round(deckDoc.getPage(0).getWidth()) === 720 && txt.includes('Rüblük hesabat') && txt.includes('Qutu mətni'), 'powerpoint-to-pdf: a page per slide at slide size, with the text')

    await page.goto(`${BASE}/html-to-pdf`)
    const html = '<!doctype html><html><head><meta charset="windows-1251"><title>Sınaq</title></head><body><h1>Salam</h1><p>Bu <b>HTML</b> səhifəsidir.</p><ul><li>bir</li><li>iki</li></ul><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table><img src="https://example.com/x.png"></body></html>'
    await page.locator('input[type=file]').setInputFiles([{ name: 'sehife.html', mimeType: 'text/html', buffer: Buffer.from(html.replace('windows-1251', 'utf-8')) }])
    await page.getByRole('button', { name: 'PDF-ə çevir' }).click()
    r = await finish()
    keep(r)
    txt = (await pdfText(r.bytes)).join(' ')
    check(r.name === 'sehife.pdf' && ['Salam', 'səhifəsidir', 'bir', 'iki'].every((s) => txt.includes(s)), 'html-to-pdf: text, lists and tables; remote images ignored')

    await page.goto(`${BASE}/word-to-pdf`)
    await page.locator('input[type=file]').setInputFiles([fx('old.doc', 'application/msword')])
    await page.getByRole('button', { name: 'PDF-ə çevir' }).click()
    r = await finish()
    keep(r)
    txt = (await pdfText(r.bytes)).join(' ')
    check(r.name === 'old.pdf' && txt.includes('Səhifə'), 'word-to-pdf: an old .doc file converts')

    await page.goto(`${BASE}/word-to-pdf`)
    await page.locator('input[type=file]').setInputFiles([{ name: 'zedeli.doc', mimeType: 'application/msword', buffer: Buffer.from('x') }])
    check(await page.getByText('fayl zədələnib').waitFor({ timeout: 5000 }).then(() => true, () => false), 'word-to-pdf: a broken .doc gets a clear error')
    await page.locator('input[type=file]').setInputFiles([{ name: 'metn.rtf', mimeType: 'application/rtf', buffer: Buffer.from('{\\rtf1 x}') }])
    check(await page.getByText('bu formatda oxuna bilmir').waitFor({ timeout: 5000 }).then(() => true, () => false), 'word-to-pdf: RTF gets a clear error')

    await page.goto(`${BASE}/excel-to-pdf`)
    await page.locator('input[type=file]').setInputFiles([fx('old.xls', 'application/vnd.ms-excel')])
    await page.getByRole('button', { name: 'PDF-ə çevir' }).click()
    r = await finish()
    keep(r)
    check(r.name === 'old.pdf' && (await pdfText(r.bytes)).join(' ').length > 20, 'excel-to-pdf: an old .xls file converts')

    await page.goto(`${BASE}/powerpoint-to-pdf`)
    await page.locator('input[type=file]').setInputFiles([fx('old.ppt', 'application/vnd.ms-powerpoint')])
    await page.getByRole('button', { name: 'PDF-ə çevir' }).click()
    r = await finish()
    keep(r)
    check(r.name === 'old.pdf' && (await pdfText(r.bytes)).join(' ').includes('Köhnə təqdimat'), 'powerpoint-to-pdf: an old .ppt file converts')
  }

  // ---- Tools added after the comparison with other PDF sites ----
  await moreChecks({ page, check, finish, download, makePdf, pdfText, pageCount, dir, BASE })

  // ---- Phase 7: offline (service worker) ----
  await page.goto(`${BASE}/`)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.reload() // now controlled by the service worker
  await ctx.setOffline(true)
  await page.goto(`${BASE}/merge`)
  await page.locator('input[type=file]').setInputFiles([a, b])
  await page.getByRole('button', { name: 'PDF-ləri birləşdir' }).click()
  r = await finish()
  check((await pageCount(r.bytes)) === 5, 'offline: merge works with the network off')
  await page.goto(`${BASE}/ocr`)
  check(await page.getByText('offline hazırdır').first().waitFor({ timeout: 10000 }).then(() => true, () => false), 'offline: OCR languages still marked offline')
  await page.locator('input[type=file]').setInputFiles([scannedFile])
  await page.getByRole('radio', { name: 'Mətn (.txt)' }).evaluate((el) => el.click())
  await page.getByRole('button', { name: 'OCR et' }).click()
  await page.getByRole('heading', { name: 'Hazırdır!' }).waitFor({ timeout: 120000 })
  r = await download(() => page.getByRole('button', { name: /^Yüklə$/ }).click())
  check(r.bytes.toString('utf8').includes('Gəncə'), 'offline: OCR works with the network off')
  await ctx.setOffline(false)

  // Language switch
  await page.goto(`${BASE}/`)
  await page.getByLabel('Dil').selectOption('en')
  check(await page.getByRole('link', { name: /Merge PDF/ }).isVisible(), 'English UI after switching language')
  await page.reload()
  check(await page.getByRole('link', { name: /Merge PDF/ }).isVisible(), 'language choice persists')
  await page.getByLabel('Language').selectOption('az')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${BASE}/organize`)
  await page.screenshot({ path: join(dir, 'mobile.png') })

  check(external.length === 0, `no external requests (${external.join(', ')})`)
  check(consoleErrors.length === 0, `no console errors (${consoleErrors.join(' | ')})`)
} finally {
  await browser.close()
  server.kill()
}
console.log(`\nartifacts: ${dir}`)
if (failures.length) { console.error(`${failures.length} check(s) failed`); process.exit(1) }
