import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { outputName, zipFiles } from './download'

describe('outputName', () => {
  it('keeps Azerbaijani letters and appends a suffix', () => {
    expect(outputName('Müqavilə_ŞİRKƏT.pdf', 'merged')).toBe('Müqavilə_ŞİRKƏT-merged.pdf')
  })
  it('handles upper-case extension and names without extension', () => {
    expect(outputName('REPORT.PDF', '1-3')).toBe('REPORT-1-3.pdf')
    expect(outputName('qeyd', 'x')).toBe('qeyd-x.pdf')
  })
  it('allows another extension', () => {
    expect(outputName('a.pdf', 'pages', 'zip')).toBe('a-pages.zip')
  })
  it('falls back to "document" for an empty base name', () => {
    expect(outputName('.pdf', 'x')).toBe('document-x.pdf')
  })
})

describe('zipFiles', () => {
  it('packs files with their names', async () => {
    const blob = await zipFiles([
      { name: 'ə-1.pdf', data: new Uint8Array([1, 2]) },
      { name: 'ə-2.pdf', data: new Uint8Array([3]) },
    ])
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    expect(Object.keys(zip.files).sort()).toEqual(['ə-1.pdf', 'ə-2.pdf'])
    expect([...(await zip.file('ə-1.pdf')!.async('uint8array'))]).toEqual([1, 2])
  })
  it('de-duplicates identical names', async () => {
    const blob = await zipFiles([{ name: 'a.pdf', data: new Uint8Array([1]) }, { name: 'a.pdf', data: new Uint8Array([2]) }])
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    expect(Object.keys(zip.files).sort()).toEqual(['a (2).pdf', 'a.pdf'])
  })
})
