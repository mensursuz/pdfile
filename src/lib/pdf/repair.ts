import { PDFDocument } from 'pdf-lib'
import { runQpdf } from '@/lib/qpdf'
import { PdfError } from './errors'

export type RepairResult = {
  bytes: Uint8Array
  /** qpdf: rebuilt from a damaged cross-reference table; objects: rebuilt object by object. */
  method: 'qpdf' | 'objects'
  /** Problems qpdf reported and fixed. */
  warnings: string[]
  pageCount: number
}

const pagesOf = async (b: Uint8Array) => {
  try { return (await PDFDocument.load(b, { updateMetadata: false, ignoreEncryption: true })).getPageCount() } catch { return 0 }
}

/**
 * Repair a damaged PDF: qpdf rewrites it when it can read it (fixing what it warns about);
 * otherwise pdf-lib rebuilds it from the objects it can read, ignoring the broken
 * cross-reference table, and writes a fresh one.
 */
export async function repairPdf(bytes: Uint8Array): Promise<RepairResult> {
  if (!bytes.byteLength) throw new PdfError('empty')
  const tryQpdf = async (input: Uint8Array) => {
    const r = await runQpdf(input, (i, o) => ['--warning-exit-0', '--object-streams=generate', i, o])
    const warnings = r.stderr.split('\n').map((l) => l.replace(/^[\w.-]+:\s*/, '').replace(/^WARNING:\s*/, '').replace(/^\/in-\d+\.pdf\s*/, '').trim())
      .filter((l) => l && !/operation succeeded with warnings/i.test(l))
    const pageCount = r.output ? await pagesOf(r.output) : 0
    return { output: r.output, warnings, pageCount, stderr: r.stderr }
  }
  const first = await tryQpdf(bytes)
  if (first.output && first.pageCount) return { bytes: first.output, method: 'qpdf', warnings: first.warnings, pageCount: first.pageCount }
  if (/password|encrypt/i.test(first.stderr)) throw new PdfError('encrypted', first.stderr)
  // qpdf (this WASM build cannot recover from exceptions) gave up: rebuild from the objects instead.
  const warnings = first.warnings
  // pdf-lib reads objects in file order and needs no valid cross-reference table.
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false })
    const pageCount = doc.getPageCount()
    if (!pageCount) throw new Error('no pages')
    return { bytes: await doc.save(), method: 'objects', warnings, pageCount }
  } catch (e) {
    throw new PdfError('invalid', e instanceof Error ? e.message : String(e))
  }
}

