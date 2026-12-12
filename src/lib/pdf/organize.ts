import { PDFDocument, degrees } from 'pdf-lib'
import { loadPdf } from './load'
import { PdfError } from './errors'
import type { PageRange } from './ranges'

export type Rotation = 0 | 90 | 180 | 270
export type PageOp = { source: number | 'blank'; rotation: Rotation }

const A4: [number, number] = [595, 842]
const save = (doc: PDFDocument) => doc.save()

async function copyInto(target: PDFDocument, src: PDFDocument, indices: number[]) {
  const pages = await target.copyPages(src, indices)
  pages.forEach((p) => target.addPage(p))
}

export async function mergePdfs(files: Uint8Array[]): Promise<Uint8Array> {
  const out = await PDFDocument.create()
  for (const bytes of files) {
    const src = await loadPdf(bytes)
    await copyInto(out, src, src.getPageIndices())
  }
  return save(out)
}

export async function splitPdf(bytes: Uint8Array, ranges: PageRange[]): Promise<Uint8Array[]> {
  const src = await loadPdf(bytes)
  const results: Uint8Array[] = []
  for (const r of ranges) {
    const out = await PDFDocument.create()
    await copyInto(out, src, Array.from({ length: r.end - r.start + 1 }, (_, i) => r.start + i))
    results.push(await save(out))
  }
  return results
}

export async function extractPages(bytes: Uint8Array, indices: number[]): Promise<Uint8Array> {
  if (indices.length === 0) throw new PdfError('empty')
  const src = await loadPdf(bytes)
  const out = await PDFDocument.create()
  await copyInto(out, src, indices)
  return save(out)
}

export async function removePages(bytes: Uint8Array, indices: number[]): Promise<Uint8Array> {
  const src = await loadPdf(bytes)
  const drop = new Set(indices)
  const keep = src.getPageIndices().filter((i) => !drop.has(i))
  if (keep.length === 0) throw new PdfError('empty', 'Cannot remove every page')
  const out = await PDFDocument.create()
  await copyInto(out, src, keep)
  return save(out)
}

export async function organizePdf(bytes: Uint8Array, ops: PageOp[]): Promise<Uint8Array> {
  if (ops.length === 0) throw new PdfError('empty', 'Result would have no pages')
  const src = await loadPdf(bytes)
  const out = await PDFDocument.create()
  const sources = ops.flatMap((o) => (o.source === 'blank' ? [] : [o.source]))
  const copied = await out.copyPages(src, sources)
  let k = 0
  let lastSize: [number, number] = A4
  for (const op of ops) {
    const page = op.source === 'blank' ? out.addPage(lastSize) : out.addPage(copied[k++])
    const { width, height } = page.getSize()
    lastSize = [width, height]
    page.setRotation(degrees((page.getRotation().angle + op.rotation) % 360))
  }
  return save(out)
}

/**
 * Interleave two documents: a1, b1, a2, b2, … Extra pages of the longer one go at the end.
 * `reverseSecond` reads b from the back (a stack of back sides scanned in reverse order).
 */
export async function alternatePdfs(a: Uint8Array, b: Uint8Array, reverseSecond = false): Promise<Uint8Array> {
  const [da, db] = [await loadPdf(a), await loadPdf(b)]
  const out = await PDFDocument.create()
  const ia = da.getPageIndices()
  const ib = db.getPageIndices()
  if (reverseSecond) ib.reverse()
  const pa = await out.copyPages(da, ia)
  const pb = await out.copyPages(db, ib)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (i < pa.length) out.addPage(pa[i])
    if (i < pb.length) out.addPage(pb[i])
  }
  return save(out)
}
