import { PDFArray, PDFName, PDFNumber, PDFRawStream, PDFRef, type PDFContext, type PDFObject } from 'pdf-lib'
import { loadPdf } from './load'
import { DECODABLE, colorSpace, filters, num, toPixels } from './extract-images'
import { runQpdf } from '@/lib/qpdf'

export type CompressLevel = 'low' | 'medium' | 'high'
export const LEVELS: Record<CompressLevel, { dpi: number; quality: number } | null> = {
  low: null, // lossless: structure only
  medium: { dpi: 150, quality: 0.75 },
  high: { dpi: 100, quality: 0.55 },
}

export type EncoderSource =
  | { kind: 'jpg'; bytes: Uint8Array }
  | { kind: 'pixels'; width: number; height: number; rgba: Uint8ClampedArray }
/** Returns JPEG bytes at exactly width×height, or null to keep the original. */
export type ImageEncoder = (src: EncoderSource, target: { width: number; height: number; quality: number }) => Promise<Uint8Array | null>

const N = (s: string) => PDFName.of(s)
const MIN_SIDE = 64

/** Image pixel size so its long side is at most the largest page side at `dpi` (never upscale). */
export function targetSize(w: number, h: number, pageMaxPt: number, dpi: number): [number, number] {
  const maxSide = Math.round((pageMaxPt * dpi) / 72)
  const s = Math.min(1, maxSide / Math.max(w, h))
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))]
}

function comps(ctx: PDFContext, cs: PDFObject | undefined): number {
  try { return colorSpace(ctx, cs).comps } catch { return 0 }
}

export async function recompressImages(
  bytes: Uint8Array,
  opts: { dpi: number; quality: number },
  encode: ImageEncoder,
  progress?: (f: number) => void,
): Promise<{ bytes: Uint8Array; replaced: number }> {
  const doc = await loadPdf(bytes)
  const ctx = doc.context
  const pageMax = Math.max(...doc.getPages().map((p) => { const b = p.getCropBox(); return Math.max(b.width, b.height) }))
  const all = ctx.enumerateIndirectObjects()
  const masks = new Set<PDFRef>()
  for (const [, o] of all) {
    if (!(o instanceof PDFRawStream)) continue
    for (const k of ['SMask', 'Mask']) { const m = o.dict.get(N(k)); if (m instanceof PDFRef) masks.add(m) }
  }
  const candidates = all.filter(([ref, o]) => o instanceof PDFRawStream && o.dict.get(N('Subtype')) === N('Image') && !masks.has(ref)) as [PDFRef, PDFRawStream][]
  let replaced = 0
  for (let k = 0; k < candidates.length; k++) {
    progress?.(k / candidates.length)
    const [ref, s] = candidates[k]
    const d = s.dict
    const w = num(ctx, d.get(N('Width')))
    const h = num(ctx, d.get(N('Height')))
    if (w < MIN_SIDE || h < MIN_SIDE || d.has(N('Decode')) || d.has(N('ImageMask'))) continue
    const f = filters(ctx, d)
    const cs = d.get(N('ColorSpace'))
    const csObj = ctx.lookup(cs)
    const isIndexed = csObj instanceof PDFArray && ctx.lookup(csObj.get(0)) === N('Indexed')
    if (isIndexed) continue // palette images (line art) compress better as they are
    const n = comps(ctx, cs)
    if (n !== 1 && n !== 3) continue // CMYK etc.: leave alone
    let src: Parameters<ImageEncoder>[0]
    try {
      if (f.length === 1 && f[0] === 'DCTDecode') src = { kind: 'jpg', bytes: s.contents }
      else if (f.every((x) => DECODABLE.has(x)) && num(ctx, d.get(N('BitsPerComponent')), 8) === 8) src = toPixels(ctx, s, false)
      else continue
    } catch { continue }
    const [tw, th] = targetSize(w, h, pageMax, opts.dpi)
    const out = await encode(src, { width: tw, height: th, quality: opts.quality })
    if (!out || out.length >= s.contents.length * 0.9) continue
    const dict = ctx.obj({
      Type: 'XObject', Subtype: 'Image', Width: tw, Height: th,
      ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode',
    })
    for (const key of ['SMask', 'Interpolate', 'Intent', 'OC', 'Metadata']) {
      const v = d.get(N(key))
      if (v) dict.set(N(key), v)
    }
    dict.set(N('Length'), PDFNumber.of(out.length))
    ctx.assign(ref, PDFRawStream.of(dict, out))
    replaced++
  }
  progress?.(1)
  return { bytes: await doc.save({ useObjectStreams: false }), replaced }
}

/** Lossless structural optimisation with qpdf. Returns input if qpdf fails. */
export async function optimizeStructure(bytes: Uint8Array): Promise<Uint8Array> {
  const r = await runQpdf(bytes, (i, o) => [
    i, '--object-streams=generate', '--compress-streams=y', '--recompress-flate', '--compression-level=9',
    '--remove-unreferenced-resources=yes', '--decode-level=generalized', o,
  ])
  return r.output ?? bytes
}

export async function compressPdf(bytes: Uint8Array, level: CompressLevel, encode: ImageEncoder, progress?: (f: number) => void) {
  const opts = LEVELS[level]
  let current = bytes
  let replaced = 0
  if (opts) {
    const r = await recompressImages(bytes, opts, encode, (f) => progress?.(f * 0.8))
    current = r.bytes
    replaced = r.replaced
  }
  const optimized = await optimizeStructure(current)
  progress?.(1)
  const best = optimized.length < bytes.length ? optimized : bytes
  return { bytes: best, replaced, before: bytes.length, after: best.length }
}

/** Ever stronger image settings tried by compressToTarget (index 0 = lossless). */
export const TARGET_STEPS: ({ dpi: number; quality: number } | null)[] = [
  null,
  { dpi: 150, quality: 0.75 }, { dpi: 130, quality: 0.65 }, { dpi: 110, quality: 0.55 }, { dpi: 96, quality: 0.5 },
  { dpi: 80, quality: 0.42 }, { dpi: 72, quality: 0.35 }, { dpi: 60, quality: 0.3 }, { dpi: 50, quality: 0.25 }, { dpi: 40, quality: 0.2 },
]

export type TargetResult = { bytes: Uint8Array; reached: boolean; before: number; after: number; step: number }

/**
 * Find the gentlest setting that makes the file at most `target` bytes (binary search over
 * TARGET_STEPS; each try starts from the original). If even the strongest one is too big,
 * return the smallest result with reached = false — never pretend the target was met.
 */
export async function compressToTarget(bytes: Uint8Array, target: number, encode: ImageEncoder, progress?: (f: number) => void): Promise<TargetResult> {
  const cache = new Map<number, Uint8Array>()
  let tries = 0
  const at = async (i: number) => {
    let r = cache.get(i)
    if (!r) {
      const opts = TARGET_STEPS[i]
      const base = opts ? (await recompressImages(bytes, opts, encode)).bytes : bytes
      r = await optimizeStructure(base)
      if (r.length > bytes.length) r = bytes
      cache.set(i, r)
      progress?.(Math.min(0.95, ++tries / 6))
    }
    return r
  }
  const done = (i: number, reached: boolean): TargetResult => {
    const out = cache.get(i)!
    progress?.(1)
    return { bytes: out, reached, before: bytes.length, after: out.length, step: i }
  }
  if (bytes.length <= target) { cache.set(0, bytes); return done(0, true) }
  if ((await at(0)).length <= target) return done(0, true)
  const last = TARGET_STEPS.length - 1
  if ((await at(last)).length > target) {
    // Pick whichever try came out smallest.
    let best = last
    for (const [i, r] of cache) if (r.length < cache.get(best)!.length) best = i
    return done(best, false)
  }
  let lo = 0, hi = last // at(lo) too big, at(hi) fits
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if ((await at(mid)).length <= target) hi = mid
    else lo = mid
  }
  return done(hi, true)
}
