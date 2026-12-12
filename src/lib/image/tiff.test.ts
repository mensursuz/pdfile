import { describe, expect, it } from 'vitest'
import { decodeTiff, encodeTiff, flattenRgba } from './tiff'

const page = (w: number, h: number, f: (x: number, y: number) => [number, number, number]) => {
  const data = new Uint8Array(w * h * 3)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(f(x, y), (y * w + x) * 3)
  return data
}

describe('TIFF', () => {
  it('round-trips a multi-page RGB and grey file through our encoder and UTIF', async () => {
    const a = page(40, 30, (x, y) => [x * 6, y * 8, 100])
    const grey = new Uint8Array(20 * 10).map((_, i) => i % 256)
    const tif = await encodeTiff([
      { width: 40, height: 30, data: a, channels: 3, dpi: 150 },
      { width: 20, height: 10, data: grey, channels: 1, dpi: 300 },
    ])
    expect(String.fromCharCode(tif[0], tif[1])).toBe('II')
    const pages = decodeTiff(tif)
    expect(pages.map((p) => [p.width, p.height])).toEqual([[40, 30], [20, 10]])
    const px = (p: (typeof pages)[number], x: number, y: number) => Array.from(p.rgba.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 4))
    expect(px(pages[0], 5, 7)).toEqual([30, 56, 100, 255])
    expect(px(pages[1], 3, 1)).toEqual([23, 23, 23, 255])
    expect(pages[1].grey).toBe(true)
  })
  it('flattens transparency onto white', () => {
    expect(Array.from(flattenRgba(new Uint8Array([0, 0, 0, 0, 255, 0, 0, 255]), false))).toEqual([255, 255, 255, 255, 0, 0])
    expect(Array.from(flattenRgba(new Uint8Array([0, 0, 0, 255]), true))).toEqual([0])
  })
})
