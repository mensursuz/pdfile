import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { decodeHeic } from './heic'
import { isHeic } from './normalize'

const url = pathToFileURL('node_modules/libheif-js/libheif-wasm/libheif-bundle.mjs').href

describe('decodeHeic', () => {
  it('decodes a HEIC photo to RGBA pixels', async () => {
    const bytes = new Uint8Array(readFileSync('src/test/fixtures/photo.heic'))
    expect(isHeic(bytes)).toBe(true)
    const { rgba, width, height } = await decodeHeic(bytes, url)
    expect([width, height]).toEqual([64, 32])
    const px = (x: number, y: number) => Array.from(rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4))
    const [r, , b] = px(8, 16)
    const [r2, , b2] = px(56, 16)
    expect(r).toBeGreaterThan(180) // left half red
    expect(b2).toBeGreaterThan(180) // right half blue
    expect(b).toBeLessThan(100)
    expect(r2).toBeLessThan(100)
  })
})
