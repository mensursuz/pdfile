import { describe, expect, it } from 'vitest'
import { loadPdf } from './load'
import { PdfError } from './errors'
import { makePdf } from '@/test/fixtures'

async function codeOf(p: Promise<unknown>) {
  try { await p } catch (e) { return e instanceof PdfError ? e.code : `not PdfError: ${e}` }
  return 'resolved'
}

describe('loadPdf', () => {
  it('loads a valid PDF', async () => {
    const doc = await loadPdf(await makePdf(3))
    expect(doc.getPageCount()).toBe(3)
  })
  it('rejects empty input with code "empty"', async () => {
    expect(await codeOf(loadPdf(new Uint8Array()))).toBe('empty')
  })
  it('rejects non-PDF bytes with code "invalid"', async () => {
    expect(await codeOf(loadPdf(new TextEncoder().encode('salam dünya')))).toBe('invalid')
  })
  it('rejects encrypted PDFs with code "encrypted"', async () => {
    expect(await codeOf(loadPdf(await makePdf(1, { encrypted: true })))).toBe('encrypted')
  })
})
