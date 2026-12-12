// Browser checks for the tools added after the comparison with other PDF sites.
import { PDFDocument, PDFName, PDFHexString, StandardFonts } from 'pdf-lib'
import JSZip from 'jszip'
import { readFileSync } from 'node:fs'

/** PDF with page texts and top-level bookmarks [title, page]. */
async function outlinePdf(name, texts, bookmarks) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  texts.forEach((t) => doc.addPage([400, 500]).drawText(t, { x: 40, y: 400, size: 18, font }))
  if (bookmarks.length) {
    const ctx = doc.context
    const root = ctx.nextRef()
    const refs = bookmarks.map(() => ctx.nextRef())
    bookmarks.forEach(([title, p], i) => {
      const d = { Title: PDFHexString.fromText(title), Parent: root, Dest: [doc.getPage(p).ref, 'XYZ', null, null, null] }
      if (i > 0) d.Prev = refs[i - 1]
      if (i < refs.length - 1) d.Next = refs[i + 1]
      ctx.assign(refs[i], ctx.obj(d))
    })
    ctx.assign(root, ctx.obj({ Type: 'Outlines', First: refs[0], Last: refs[refs.length - 1], Count: refs.length }))
    doc.catalog.set(PDFName.of('Outlines'), root)
  }
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }
}

export async function moreChecks({ page, check, finish, makePdf, pageCount, pdfText, BASE }) {
  let r
  const zipNames = async (bytes) => Object.keys((await JSZip.loadAsync(bytes)).files).sort()

  // Split by bookmarks
  const book = await outlinePdf('kitab.pdf', ['Intro', 'a', 'Chapter', 'b', 'c'], [['Giriş', 0], ['Fəsil 1: Başlanğıc', 2]])
  await page.goto(`${BASE}/split`)
  await page.locator('input[type=file]').setInputFiles([book])
  await page.getByRole('radio', { name: 'Əlfəcinlərə görə' }).check({ force: true })
  await page.getByText('2 fayl yaranacaq').waitFor({ timeout: 10000 })
  await page.getByRole('button', { name: 'PDF-i böl' }).click()
  r = await finish()
  check((await zipNames(r.bytes)).join() === '01 Giriş.pdf,02 Fəsil 1 Başlanğıc.pdf', `split by bookmarks: files named after sections (${await zipNames(r.bytes)})`)

  // Split by text
  const inv = await outlinePdf('fakturalar.pdf', ['FAKTURA 1', 'detal', 'Faktura 2', 'detal'], [])
  await page.goto(`${BASE}/split`)
  await page.locator('input[type=file]').setInputFiles([inv])
  await page.getByRole('radio', { name: 'Mətnə görə' }).check({ force: true })
  await page.getByLabel('Axtarılan mətn').fill('faktura')
  await page.getByText('2 fayl yaranacaq').waitFor({ timeout: 10000 })
  await page.getByRole('button', { name: 'PDF-i böl' }).click()
  r = await finish()
  check((await zipNames(r.bytes)).join() === 'fakturalar-1-2.pdf,fakturalar-3-4.pdf', `split by text: a file per invoice (${await zipNames(r.bytes)})`)

  // Split by size
  const c = await makePdf('olcu', 6)
  await page.goto(`${BASE}/split`)
  await page.locator('input[type=file]').setInputFiles([c])
  await page.getByRole('radio', { name: 'Ölçüyə görə' }).check({ force: true })
  await page.getByLabel(/maksimum ölçüsü/).fill('0.0012')
  await page.getByRole('button', { name: 'PDF-i böl' }).click()
  r = await finish()
  const sizeParts = await JSZip.loadAsync(r.bytes)
  const sizes = await Promise.all(Object.values(sizeParts.files).map((f) => f.async('uint8array')))
  check(sizes.length > 1 && sizes.every((s) => s.length <= 0.0012 * 1024 * 1024), `split by size: ${sizes.length} parts under the limit`)

  // Split in half
  await page.goto(`${BASE}/split`)
  await page.locator('input[type=file]').setInputFiles([c])
  await page.getByRole('radio', { name: 'Ortadan yarıya' }).check({ force: true })
  await page.getByRole('button', { name: 'PDF-i böl' }).click()
  r = await finish()
  check((await pageCount(r.bytes)) === 12 && r.name === 'olcu-halves.pdf', 'split in half: twice the pages')

  // Alternate & mix: fronts 1..3, backs scanned in reverse
  const fronts = await makePdf('onler', 3)
  const backs = await makePdf('arxalar', 3)
  await page.goto(`${BASE}/alternate-mix`)
  await page.locator('input[type=file]').setInputFiles([fronts, backs])
  await page.getByRole('switch', { name: 'İkinci faylı tərsinə çevir' }).click()
  await page.getByRole('button', { name: 'Qarışdır' }).click()
  r = await finish()
  const mixed = (await PDFDocument.load(r.bytes)).getPages().map((p) => Math.round(p.getWidth()))
  check(r.name === 'onler-mixed.pdf' && mixed.join() === '400,402,401,401,402,400', `alternate: interleaved, second reversed (${mixed})`)

  // Pages per sheet
  await page.goto(`${BASE}/pages-per-sheet`)
  await page.locator('input[type=file]').setInputFiles([c])
  await page.getByRole('radio', { name: '4' }).check({ force: true })
  await page.getByRole('switch', { name: /çərçivə/ }).click()
  await page.getByRole('button', { name: 'Vərəqlərə yerləşdir' }).click()
  r = await finish()
  check((await pageCount(r.bytes)) === 2 && r.name === 'olcu-4-up.pdf', 'pages per sheet: 6 pages on 2 sheets')

  // Header/footer and Bates (Bates continues across two files)
  const two = await makePdf('iki', 2)
  const three = await makePdf('uc', 3)
  await page.goto(`${BASE}/page-numbers`)
  await page.locator('input[type=file]').setInputFiles([two, three])
  await page.getByRole('radio', { name: 'Bates' }).check({ force: true })
  await page.getByLabel('Prefiks').fill('İŞ-')
  await page.getByLabel(/Rəqəm sayı/).fill('4')
  await page.getByRole('button', { name: 'Bates nömrələri əlavə et' }).click()
  await page.getByRole('heading', { name: 'Hazırdır!' }).waitFor({ timeout: 20000 })
  check(await page.getByText('Bates nömrələri: İŞ-0001 – İŞ-0005').isVisible(), 'bates: range across both files shown')
  r = await finish()
  const bz = await JSZip.loadAsync(r.bytes)
  const second = await bz.file('uc-bates.pdf').async('uint8array')
  const bt = await pdfText(second)
  check(bt[0].includes('İŞ-0003') && bt[2].includes('İŞ-0005'), `bates: second file continues the numbering (${bt.join(' | ')})`)

  await page.goto(`${BASE}/page-numbers`)
  await page.locator('input[type=file]').setInputFiles([three])
  await page.getByRole('radio', { name: 'Başlıq / altlıq' }).check({ force: true })
  await page.getByRole('button', { name: 'Başlıq və altlıq əlavə et' }).click()
  r = await finish()
  const ht = await pdfText(r.bytes)
  check(r.name === 'uc-header-footer.pdf' && ht[1].includes('uc') && ht[1].includes('2 / 3'), `header/footer: file name and page of total (${ht[1]})`)

  // Metadata, privacy check, size analyzer on a file with hidden data
  const leakyDoc = await PDFDocument.create()
  const lf = await leakyDoc.embedFont(StandardFonts.Helvetica)
  leakyDoc.addPage([400, 400]).drawText('plan', { x: 40, y: 300, size: 20, font: lf })
  leakyDoc.setTitle('Plan'); leakyDoc.setAuthor('Ali Hasanov')
  leakyDoc.addJavaScript('hello', 'app.alert("hi")')
  await leakyDoc.attach(new TextEncoder().encode('salary,1000'), 'salary.csv', { mimeType: 'text/csv' })
  const leaky = { name: 'gizli-melumat.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await leakyDoc.save()) }

  await page.goto(`${BASE}/metadata`)
  await page.locator('input[type=file]').setInputFiles([leaky])
  await page.getByLabel('Müəllif').waitFor({ timeout: 10000 })
  check(await page.getByLabel('Müəllif').inputValue() === 'Ali Hasanov', 'metadata: author read from the file')
  await page.getByLabel('Müəllif').fill('Aynur Əliyeva')
  await page.getByLabel('Açar sözlər').fill('hesabat, 2026')
  await page.getByRole('button', { name: 'Yadda saxla' }).click()
  r = await finish()
  const md = await PDFDocument.load(r.bytes)
  check(md.getAuthor() === 'Aynur Əliyeva' && md.getKeywords() === 'hesabat, 2026', `metadata: new author and keywords saved (${md.getAuthor()})`)

  await page.goto(`${BASE}/privacy-check`)
  await page.locator('input[type=file]').setInputFiles([leaky])
  await page.getByText('3 riskli məqam tapıldı').waitFor({ timeout: 10000 }).catch(() => {})
  check(await page.getByText(/riskli məqam tapıldı/).isVisible() && await page.getByText('salary.csv', { exact: false }).isVisible(), 'privacy: findings listed (attachment name shown)')
  await page.getByRole('button', { name: 'Təmizlə və yüklə' }).click()
  r = await finish()
  const pc = await PDFDocument.load(r.bytes)
  const raw = r.bytes.toString('latin1')
  check(r.name === 'gizli-melumat-clean.pdf' && !pc.getAuthor() && !raw.includes('JavaScript') && !raw.includes('EmbeddedFiles'), 'privacy: cleaned file has no author, scripts or attachments')

  await page.goto(`${BASE}/size-analyzer`)
  await page.locator('input[type=file]').setInputFiles([leaky])
  check(await page.getByText(/bayt haraya gedir/).waitFor({ timeout: 10000 }).then(() => true, () => false) && await page.getByRole('cell', { name: /Əlavə fayllar/ }).isVisible(), 'size analyzer: categories shown, attachment counted')

  // Flatten: a filled form becomes plain page content
  const formDoc = await PDFDocument.create()
  const ff = await formDoc.embedFont(StandardFonts.Helvetica)
  const fp = formDoc.addPage([400, 400])
  const tf = formDoc.getForm().createTextField('name')
  tf.setText('Leyla')
  tf.addToPage(fp, { x: 50, y: 300, width: 200, height: 24, font: ff })
  const formPdf = { name: 'anket.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await formDoc.save()) }
  await page.goto(`${BASE}/flatten`)
  await page.locator('input[type=file]').setInputFiles([formPdf])
  await page.getByRole('button', { name: 'Düzləşdir' }).click()
  await page.getByRole('heading', { name: 'Hazırdır!' }).waitFor({ timeout: 20000 })
  check(await page.getByText('Düzləşdirildi: 1 form sahəsi, 0 şərh.').isVisible(), 'flatten: result note')
  r = await finish()
  const flat = await PDFDocument.load(r.bytes)
  check(r.name === 'anket-flattened.pdf' && flat.getForm().getFields().length === 0 && (await pdfText(r.bytes))[0].includes('Leyla'), 'flatten: no fields left, value kept as text')

  // Compress to a target size
  const heavyDoc = await PDFDocument.create()
  const hp = heavyDoc.addPage([300, 200])
  hp.drawImage(await heavyDoc.embedJpg(readFileSync('src/test/fixtures/big.jpg')), { x: 0, y: 0, width: 300, height: 200 })
  const heavy = { name: 'agir.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await heavyDoc.save()) }
  const targetKb = Math.round(heavy.buffer.length / 1024 / 3)
  // Random bytes in an attachment can't be compressed: 10 KB is out of reach.
  await heavyDoc.attach(Uint8Array.from({ length: 40000 }, () => Math.floor(Math.random() * 256)), 'noise.bin')
  const stuck = { name: 'agir2.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await heavyDoc.save()) }
  await page.goto(`${BASE}/compress`)
  await page.locator('input[type=file]').setInputFiles([heavy])
  await page.getByRole('radio', { name: /Hədəf ölçü/ }).check({ force: true })
  await page.getByLabel('Və ya öz ölçünüz (KB)').fill(String(targetKb))
  await page.getByRole('button', { name: 'PDF-i sıx' }).click()
  await page.getByRole('heading', { name: 'Hazırdır!' }).waitFor({ timeout: 60000 })
  const reachedNote = await page.getByText(/Hədəfə çatıldı/).isVisible()
  r = await finish()
  check(reachedNote && r.bytes.length <= targetKb * 1024, `compress to target: ${heavy.buffer.length} → ${r.bytes.length} bytes (target ${targetKb} KB)`)

  await page.goto(`${BASE}/compress`)
  await page.locator('input[type=file]').setInputFiles([stuck])
  await page.getByRole('radio', { name: /Hədəf ölçü/ }).check({ force: true })
  await page.getByLabel('Və ya öz ölçünüz (KB)').fill('10')
  await page.getByRole('button', { name: 'PDF-i sıx' }).click()
  await page.getByRole('heading', { name: 'Hazırdır!' }).waitFor({ timeout: 60000 })
  check(await page.getByText(/qədər kiçilmədi: ən kiçik nəticə/).isVisible(), 'compress to target: says honestly when the target is out of reach')
}
