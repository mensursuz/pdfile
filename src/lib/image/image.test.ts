import { describe, expect, it } from 'vitest'
import { jpegOrientation } from './exif'
import { fitRect, pageFor } from './layout'
import { applyFilter } from './filters'
import { fixture } from '@/test/images'

describe('jpegOrientation', () => {
  it('reads EXIF orientation 6', () => expect(jpegOrientation(fixture('rotated6.jpg'))).toBe(6))
  it('defaults to 1 without EXIF', () => expect(jpegOrientation(fixture('plain.jpg'))).toBe(1))
  it('defaults to 1 for non-JPEG', () => expect(jpegOrientation(fixture('img.png'))).toBe(1))
  it('does not crash on truncated data', () => expect(jpegOrientation(fixture('rotated6.jpg').slice(0, 30))).toBe(1))
})

describe('pageFor', () => {
  it('auto picks landscape A4 for wide images', () => expect(pageFor(800, 600, 'a4', 'auto', 'none')).toEqual([842, 595]))
  it('portrait forced', () => expect(pageFor(800, 600, 'a4', 'portrait', 'none')).toEqual([595, 842]))
  it('fit = image size plus margins', () => expect(pageFor(300, 200, 'fit', 'auto', 'small')).toEqual([340, 240]))
  it('letter', () => expect(pageFor(10, 20, 'letter', 'auto', 'none')).toEqual([612, 792]))
})

describe('fitRect', () => {
  it('does not upscale small images and centres them', () => {
    expect(fitRect(100, 100, 595, 842, 20)).toEqual({ x: 247.5, y: 371, width: 100, height: 100 })
  })
  it('shrinks large images keeping aspect ratio', () => {
    const r = fitRect(2000, 1000, 595, 842, 0)
    expect(r.width).toBeCloseTo(595)
    expect(r.height).toBeCloseTo(297.5)
  })
})

describe('applyFilter', () => {
  const px = () => new Uint8ClampedArray([255, 0, 0, 255, 10, 10, 10, 255, 240, 240, 240, 255, 30, 200, 30, 255])
  it('gray makes R=G=B and keeps alpha', () => {
    const d = px(); applyFilter(d, 'gray')
    for (let i = 0; i < d.length; i += 4) { expect(d[i]).toBe(d[i + 1]); expect(d[i]).toBe(d[i + 2]); expect(d[i + 3]).toBe(255) }
  })
  it('bw produces only 0 and 255', () => {
    const d = px(); applyFilter(d, 'bw')
    for (let i = 0; i < d.length; i += 4) expect([0, 255]).toContain(d[i])
    expect(d[4]).toBe(0); expect(d[8]).toBe(255)
  })
  it('original leaves data untouched', () => {
    const d = px(); applyFilter(d, 'original'); expect(d).toEqual(px())
  })
})
