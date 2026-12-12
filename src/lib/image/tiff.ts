import UTIF from 'utif'

export type RgbaPage = { width: number; height: number; rgba: Uint8Array; /** 1 sample per pixel (grey/bilevel/palette) */ grey: boolean }

/** Every page of a TIFF as RGBA (reduced-resolution thumbnails are skipped). */
export function decodeTiff(bytes: Uint8Array): RgbaPage[] {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  const ifds = UTIF.decode(buf) as (Record<string, number[]> & { width?: number; height?: number })[]
  const pages: RgbaPage[] = []
  for (const ifd of ifds) {
    if (ifd.t254 && ifd.t254[0] & 1) continue // NewSubfileType: reduced image
    UTIF.decodeImage(buf, ifd)
    if (!ifd.width || !ifd.height) continue
    const rgba = new Uint8Array(UTIF.toRGBA8(ifd))
    const samples = ifd.t277?.[0] ?? 1
    const photometric = ifd.t262?.[0] ?? 1
    pages.push({ width: ifd.width, height: ifd.height, rgba, grey: samples === 1 && photometric !== 3 ? true : photometric === 3 })
  }
  return pages
}

export type TiffPage = { width: number; height: number; /** RGB or grey samples, row by row */ data: Uint8Array; channels: 1 | 3; dpi: number }
export type Deflate = (data: Uint8Array) => Promise<Uint8Array>

/** zlib stream (what TIFF "Adobe Deflate" expects), via the platform's CompressionStream. */
export const zlibDeflate: Deflate = async (data) => {
  const cs = new CompressionStream('deflate')
  const out = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(cs)
  return new Uint8Array(await new Response(out).arrayBuffer())
}

/** RGBA → RGB or grey samples on a white background. */
export function flattenRgba(rgba: Uint8Array | Uint8ClampedArray, grey: boolean): Uint8Array {
  const n = rgba.length / 4
  const out = new Uint8Array(n * (grey ? 1 : 3))
  for (let i = 0; i < n; i++) {
    const a = rgba[i * 4 + 3] / 255
    const r = rgba[i * 4] * a + 255 * (1 - a)
    const g = rgba[i * 4 + 1] * a + 255 * (1 - a)
    const b = rgba[i * 4 + 2] * a + 255 * (1 - a)
    if (grey) out[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b)
    else { out[i * 3] = r; out[i * 3 + 1] = g; out[i * 3 + 2] = b }
  }
  return out
}

/**
 * Baseline multi-page TIFF, Deflate-compressed with a horizontal predictor (one strip per page).
 * Little-endian; each page is its own IFD in order.
 */
export async function encodeTiff(pages: TiffPage[], deflate: Deflate = zlibDeflate): Promise<Uint8Array> {
  const prepared: PreparedPage[] = []
  for (const p of pages) prepared.push(await prepareTiffPage(p, deflate))
  return assembleTiff(prepared)
}

export type PreparedPage = Omit<TiffPage, 'data'> & { strip: Uint8Array }

/** Compress one page right away, so a long document never holds all raw pages in memory. */
export async function prepareTiffPage(p: TiffPage, deflate: Deflate = zlibDeflate): Promise<PreparedPage> {
  // Horizontal differencing predictor (2) shrinks smooth images a lot.
  const row = p.width * p.channels
  const pred = new Uint8Array(p.data.length)
  for (let y = 0; y < p.height; y++) {
    const o = y * row
    for (let x = 0; x < row; x++) pred[o + x] = x < p.channels ? p.data[o + x] : (p.data[o + x] - p.data[o + x - p.channels]) & 255
  }
  return { width: p.width, height: p.height, channels: p.channels, dpi: p.dpi, strip: await deflate(pred) }
}

export function assembleTiff(pages: PreparedPage[]): Uint8Array {
  const chunks: Uint8Array[] = []
  let offset = 8
  const header = new Uint8Array(8)
  new DataView(header.buffer).setUint16(0, 0x4949, false) // "II"
  new DataView(header.buffer).setUint16(2, 42, true)
  chunks.push(header)
  const ifdOffsets: number[] = []
  const patch: { chunk: Uint8Array; at: number }[] = []
  for (const p of pages) {
    const strip = p.strip
    const stripOff = offset
    chunks.push(strip)
    offset += strip.length
    if (offset & 1) { chunks.push(new Uint8Array(1)); offset++ }
    // Extra data: BitsPerSample (3 shorts) and two rationals.
    const extraOff = offset
    const extra = new Uint8Array(6 + 16)
    const ev = new DataView(extra.buffer)
    ;[8, 8, 8].forEach((v, i) => ev.setUint16(i * 2, v, true))
    ev.setUint32(6, p.dpi, true); ev.setUint32(10, 1, true)
    ev.setUint32(14, p.dpi, true); ev.setUint32(18, 1, true)
    chunks.push(extra)
    offset += extra.length
    const entries: [number, number, number, number][] = [ // tag, type, count, value
      [256, 4, 1, p.width], [257, 4, 1, p.height],
      [258, 3, p.channels, p.channels === 3 ? extraOff : 8],
      [259, 3, 1, 8], [262, 3, 1, p.channels === 3 ? 2 : 1],
      [273, 4, 1, stripOff], [277, 3, 1, p.channels], [278, 4, 1, p.height], [279, 4, 1, strip.length],
      [282, 5, 1, extraOff + 6], [283, 5, 1, extraOff + 14], [284, 3, 1, 1], [296, 3, 1, 2], [317, 3, 1, 2],
    ]
    const ifd = new Uint8Array(2 + entries.length * 12 + 4)
    const v = new DataView(ifd.buffer)
    v.setUint16(0, entries.length, true)
    entries.forEach(([tag, type, count, value], i) => {
      const o = 2 + i * 12
      v.setUint16(o, tag, true); v.setUint16(o + 2, type, true); v.setUint32(o + 4, count, true)
      if (type === 3 && count === 1) v.setUint16(o + 8, value, true)
      else v.setUint32(o + 8, value, true)
    })
    ifdOffsets.push(offset)
    patch.push({ chunk: ifd, at: 2 + entries.length * 12 })
    chunks.push(ifd)
    offset += ifd.length
  }
  new DataView(header.buffer).setUint32(4, ifdOffsets[0] ?? 0, true)
  patch.forEach((p, i) => new DataView(p.chunk.buffer).setUint32(p.at, ifdOffsets[i + 1] ?? 0, true))
  const out = new Uint8Array(offset)
  let o = 0
  for (const c of chunks) { out.set(c, o); o += c.length }
  return out
}
