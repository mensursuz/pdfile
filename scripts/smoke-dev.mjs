// Runs only the newer browser checks (scripts/smoke-more.mjs) against the build: faster while developing.
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { moreChecks } from './smoke-more.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const PORT = 4180
const BASE = `http://localhost:${PORT}/pdfile`
const dir = mkdtempSync(join(tmpdir(), 'pdfile-smoke-'))

async function makePdf(name, pages) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < pages; i++) doc.addPage([400 + i, 500]).drawText(`page ${i + 1}`, { x: 40, y: 40, size: 20, font })
  const buffer = Buffer.from(await doc.save())
  writeFileSync(join(dir, `${name}.pdf`), buffer)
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
const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })
try {
  const ctx = await browser.newContext({ acceptDownloads: true })
  const page = await ctx.newPage()
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  const download = async (action) => {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), action()])
    return { name: dl.suggestedFilename(), bytes: readFileSync(await dl.path()) }
  }
  const finish = async () => {
    await page.getByRole('heading', { name: 'Hazırdır!' }).waitFor({ timeout: 20000 })
    return download(() => page.getByRole('button', { name: /^Yüklə$|ZIP/ }).click())
  }
  await moreChecks({ page, check, finish, download, makePdf, pdfText, pageCount, dir, BASE })
  check(errors.length === 0, `no console errors (${errors.join(' | ')})`)
} catch (e) {
  failures.push(String(e)); console.error(e)
} finally {
  await browser.close()
  server.kill()
}
if (failures.length) { console.error(`${failures.length} check(s) failed`); process.exit(1) }
