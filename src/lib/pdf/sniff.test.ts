import { describe, expect, it } from 'vitest'
import { sniffPdf } from './sniff'
import { makePdf } from '@/test/fixtures'

describe('sniffPdf', () => {
  it('accepts a normal PDF', async () => {
    expect(sniffPdf(await makePdf(1))).toBeNull()
  })
  it('flags encrypted PDFs', async () => {
    expect(sniffPdf(await makePdf(1, { encrypted: true }))).toBe('encrypted')
  })
  it('flags empty and non-PDF bytes', () => {
    expect(sniffPdf(new Uint8Array())).toBe('empty')
    expect(sniffPdf(new TextEncoder().encode('Salam, bu PDF deyil'))).toBe('invalid')
  })
  it('accepts a header preceded by junk within the first 1024 bytes', async () => {
    const pdf = await makePdf(1)
    const withJunk = new Uint8Array(10 + pdf.length)
    withJunk.set(pdf, 10)
    expect(sniffPdf(withJunk)).toBeNull()
  })
})
