import {
  PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFString, PDFBool, decodePDFRawStream,
  type PDFContext, type PDFObject,
} from 'pdf-lib'
import { loadPdf } from './load'

export type RawImage =
  | { kind: 'jpg' | 'jp2'; bytes: Uint8Array }
  | { kind: 'pixels'; width: number; height: number; rgba: Uint8ClampedArray }

const N = (s: string) => PDFName.of(s)
const MIN_SIDE = 8
export const DECODABLE = new Set(['FlateDecode', 'LZWDecode', 'ASCII85Decode', 'ASCIIHexDecode', 'RunLengthDecode'])

export class Unsupported extends Error {}

export function num(ctx: PDFContext, o: PDFObject | undefined, fallback = 0): number {
  const v = o instanceof PDFRef ? ctx.lookup(o) : o
  return v instanceof PDFNumber ? v.asNumber() : fallback
}

export function filters(ctx: PDFContext, dict: PDFDict): string[] {
  const f = ctx.lookup(dict.get(N('Filter')))
  if (f instanceof PDFName) return [f.decodeText()]
  if (f instanceof PDFArray) return f.asArray().map((x) => (ctx.lookup(x) as PDFName).decodeText())
  return []
}

function decode(stream: PDFRawStream): Uint8Array {
  return decodePDFRawStream(stream).decode()
}

/** Undo PNG predictors (Predictor ≥ 10). */
function unpredict(data: Uint8Array, ctx: PDFContext, dict: PDFDict, rowBytes: number, bpp: number): Uint8Array {
  const parmsObj = ctx.lookup(dict.get(N('DecodeParms')))
  const parms = parmsObj instanceof PDFArray ? ctx.lookup(parmsObj.get(0)) : parmsObj
  const predictor = parms instanceof PDFDict ? num(ctx, parms.get(N('Predictor')), 1) : 1
  if (predictor < 2) return data
  if (predictor === 2) throw new Unsupported('TIFF predictor')
  const rows = Math.floor(data.length / (rowBytes + 1))
  const out = new Uint8Array(rows * rowBytes)
  for (let r = 0; r < rows; r++) {
    const type = data[r * (rowBytes + 1)]
    const src = r * (rowBytes + 1) + 1
    const dst = r * rowBytes
    for (let i = 0; i < rowBytes; i++) {
      const raw = data[src + i]
      const a = i >= bpp ? out[dst + i - bpp] : 0
      const b = r > 0 ? out[dst - rowBytes + i] : 0
      const c = r > 0 && i >= bpp ? out[dst - rowBytes + i - bpp] : 0
      let v: number
      switch (type) {
        case 1: v = raw + a; break
        case 2: v = raw + b; break
        case 3: v = raw + ((a + b) >> 1); break
        case 4: { const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = raw + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); break }
        default: v = raw
      }
      out[dst + i] = v & 0xff
    }
  }
  return out
}

/** Unpack 1/2/4/8-bit samples into one byte per sample (values 0..2^bpc-1). */
function unpack(data: Uint8Array, width: number, height: number, comps: number, bpc: number): Uint8Array {
  if (bpc === 8) return data
  const rowBytes = Math.ceil((width * comps * bpc) / 8)
  const out = new Uint8Array(width * height * comps)
  const mask = (1 << bpc) - 1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width * comps; x++) {
      const bit = x * bpc
      const byte = data[y * rowBytes + (bit >> 3)]
      out[y * width * comps + x] = (byte >> (8 - bpc - (bit & 7))) & mask
    }
  }
  return out
}

export type ColorSpace = { comps: number; toRgb: (s: Uint8Array, i: number, out: Uint8ClampedArray, o: number, max: number) => void }

const gray: ColorSpace = { comps: 1, toRgb: (s, i, out, o, max) => { out[o] = out[o + 1] = out[o + 2] = (s[i] * 255) / max } }
const rgb: ColorSpace = { comps: 3, toRgb: (s, i, out, o) => { out[o] = s[i]; out[o + 1] = s[i + 1]; out[o + 2] = s[i + 2] } }
const cmyk: ColorSpace = {
  comps: 4,
  toRgb: (s, i, out, o) => {
    const k = 255 - s[i + 3]
    out[o] = ((255 - s[i]) * k) / 255; out[o + 1] = ((255 - s[i + 1]) * k) / 255; out[o + 2] = ((255 - s[i + 2]) * k) / 255
  },
}

function bytesOf(ctx: PDFContext, o: PDFObject | undefined): Uint8Array {
  const v = ctx.lookup(o)
  if (v instanceof PDFHexString || v instanceof PDFString) return v.asBytes()
  if (v instanceof PDFRawStream) return decode(v)
  throw new Unsupported('lookup')
}

export function colorSpace(ctx: PDFContext, o: PDFObject | undefined): ColorSpace {
  const cs = ctx.lookup(o)
  if (cs instanceof PDFName) {
    const n = cs.decodeText()
    if (n === 'DeviceGray' || n === 'CalGray') return gray
    if (n === 'DeviceRGB' || n === 'CalRGB') return rgb
    if (n === 'DeviceCMYK') return cmyk
    throw new Unsupported(n)
  }
  if (cs instanceof PDFArray) {
    const kind = (ctx.lookup(cs.get(0)) as PDFName).decodeText()
    if (kind === 'ICCBased') {
      const icc = ctx.lookup(cs.get(1)) as PDFRawStream
      const n = num(ctx, icc.dict.get(N('N')), 3)
      return n === 1 ? gray : n === 4 ? cmyk : rgb
    }
    if (kind === 'CalRGB') return rgb
    if (kind === 'CalGray') return gray
    if (kind === 'Indexed') {
      const base = colorSpace(ctx, cs.get(1))
      const lut = bytesOf(ctx, cs.get(3))
      return {
        comps: 1,
        toRgb: (s, i, out, o) => base.toRgb(lut, s[i] * base.comps, out, o, 255),
      }
    }
  }
  throw new Unsupported('colorspace')
}

function samples(ctx: PDFContext, stream: PDFRawStream, width: number, height: number, comps: number, bpc: number): Uint8Array {
  const rowBytes = Math.ceil((width * comps * bpc) / 8)
  const data = unpredict(decode(stream), ctx, stream.dict, rowBytes, Math.max(1, Math.ceil((comps * bpc) / 8)))
  if (data.length < rowBytes * height) throw new Unsupported('short data')
  return unpack(data, width, height, comps, bpc)
}

/** Decode an image XObject to RGBA. `withMask` applies its /SMask as alpha. */
export function toPixels(ctx: PDFContext, stream: PDFRawStream, withMask = true): RawImage & { kind: 'pixels' } {
  const d = stream.dict
  const width = num(ctx, d.get(N('Width')))
  const height = num(ctx, d.get(N('Height')))
  const bpc = num(ctx, d.get(N('BitsPerComponent')), 8)
  if (![1, 2, 4, 8].includes(bpc)) throw new Unsupported(`bpc ${bpc}`)
  const cs = colorSpace(ctx, d.get(N('ColorSpace')))
  const s = samples(ctx, stream, width, height, cs.comps, bpc)
  const isIndexed = cs.comps === 1 && cs !== gray
  const max = isIndexed ? 1 : (1 << bpc) - 1
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let p = 0, i = 0; p < width * height; p++, i += cs.comps) {
    cs.toRgb(s, i, rgba, p * 4, max)
    rgba[p * 4 + 3] = 255
  }
  const smask = withMask ? ctx.lookup(d.get(N('SMask'))) : undefined
  if (smask instanceof PDFRawStream) {
    try {
      const sw = num(ctx, smask.dict.get(N('Width')))
      const sh = num(ctx, smask.dict.get(N('Height')))
      const sbpc = num(ctx, smask.dict.get(N('BitsPerComponent')), 8)
      if (sw === width && sh === height && filters(ctx, smask.dict).every((f) => DECODABLE.has(f))) {
        const a = samples(ctx, smask, sw, sh, 1, sbpc)
        const amax = (1 << sbpc) - 1
        for (let p = 0; p < width * height; p++) rgba[p * 4 + 3] = (a[p] * 255) / amax
      }
    } catch { /* keep opaque */ }
  }
  return { kind: 'pixels', width, height, rgba }
}

/** All image XObjects in the file (each object once). Soft masks are applied, not returned. */
export async function extractPdfImages(bytes: Uint8Array): Promise<{ images: RawImage[]; skipped: number }> {
  const doc = await loadPdf(bytes)
  const ctx = doc.context
  const all = ctx.enumerateIndirectObjects()
  const masks = new Set<PDFRef>()
  const isImage = (o: PDFObject): o is PDFRawStream =>
    o instanceof PDFRawStream && o.dict.get(N('Subtype')) === N('Image')
  for (const [, obj] of all) {
    if (!isImage(obj)) continue
    for (const key of ['SMask', 'Mask']) {
      const m = obj.dict.get(N(key))
      if (m instanceof PDFRef) masks.add(m)
    }
  }
  const images: RawImage[] = []
  let skipped = 0
  for (const [ref, obj] of all) {
    if (!isImage(obj) || masks.has(ref)) continue
    const d = obj.dict
    if (d.get(N('ImageMask')) === PDFBool.True) continue
    const w = num(ctx, d.get(N('Width')))
    const h = num(ctx, d.get(N('Height')))
    if (w < MIN_SIDE || h < MIN_SIDE) continue
    const f = filters(ctx, d)
    try {
      if (f.length === 1 && f[0] === 'DCTDecode') images.push({ kind: 'jpg', bytes: obj.contents })
      else if (f.length === 1 && f[0] === 'JPXDecode') images.push({ kind: 'jp2', bytes: obj.contents })
      else if (f.every((x) => DECODABLE.has(x))) images.push(toPixels(ctx, obj))
      else skipped++
    } catch {
      skipped++
    }
  }
  return { images, skipped }
}
