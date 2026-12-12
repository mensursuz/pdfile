import { jpegOrientation } from './exif'
import type { PdfImage } from '@/lib/pdf/images-to-pdf'
import { newId, type FileError, type InputFile } from '@/lib/files'

export interface LoadedImage extends InputFile {
  image: PdfImage
  /** Object URL for previews. */
  url: string
}

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8
const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
const isTiff = (b: Uint8Array) => (b[0] === 0x49 && b[1] === 0x49 && b[2] === 42 && b[3] === 0) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0 && b[3] === 42)
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to))
/** HEIF family: ISO-BMFF "ftyp" box with a HEIC/HEIF brand. */
export const isHeic = (b: Uint8Array) => ascii(b, 4, 8) === 'ftyp' && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1|avci)$/.test(ascii(b, 8, 12))
const isSvg = (b: Uint8Array) => {
  const head = new TextDecoder().decode(b.subarray(0, 2048)).replace(/^\uFEFF/, '').trimStart()
  return /^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(head)
}

/** Draw RGBA pixels and encode them: PNG for grey/line art and transparency, JPEG for photos. */
async function rgbaToImage(rgba: Uint8Array, width: number, height: number, lossless: boolean): Promise<PdfImage> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer as ArrayBuffer, rgba.byteOffset, rgba.byteLength), width, height), 0, 0)
  let opaque = true
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 255) { opaque = false; break }
  const png = lossless || !opaque
  if (!png) { ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height) }
  const bytes = await canvasToBytes(canvas, png ? 'image/png' : 'image/jpeg')
  canvas.width = canvas.height = 0
  return { bytes, kind: png ? 'png' : 'jpg', width, height }
}

/** Rasterise an SVG at print size (long side ≥ 2400 px) on a transparent background. */
async function svgToImage(file: Blob): Promise<PdfImage> {
  const url = URL.createObjectURL(new Blob([await file.arrayBuffer()], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    let w = img.naturalWidth || 800
    let h = img.naturalHeight || 600
    const s = Math.min(8, Math.max(1, 2400 / Math.max(w, h)))
    w = Math.round(w * s); h = Math.round(h * s)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d')!.drawImage(img, 0, 0, w, h)
    const bytes = await canvasToBytes(canvas, 'image/png')
    canvas.width = canvas.height = 0
    return { bytes, kind: 'png', width: w, height: h }
  } finally { URL.revokeObjectURL(url) }
}

/** Thrown for HEIC/HEIF photos the browser cannot decode. */
export class HeicUnsupported extends Error {}

export async function canvasToBytes(canvas: HTMLCanvasElement, type: 'image/jpeg' | 'image/png', quality = 0.92): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), type, quality))
  return new Uint8Array(await blob.arrayBuffer())
}

/** Redraw through a canvas: applies EXIF orientation and converts WebP etc. to JPEG/PNG. */
export async function reencode(blob: Blob, keepAlpha: boolean): Promise<PdfImage> {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' })
  const canvas = document.createElement('canvas')
  canvas.width = bmp.width
  canvas.height = bmp.height
  const ctx = canvas.getContext('2d')!
  if (!keepAlpha) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height) }
  ctx.drawImage(bmp, 0, 0)
  bmp.close()
  const kind = keepAlpha ? 'png' : 'jpg'
  const bytes = await canvasToBytes(canvas, keepAlpha ? 'image/png' : 'image/jpeg')
  return { bytes, kind, width: canvas.width, height: canvas.height }
}

async function dimensions(blob: Blob): Promise<[number, number]> {
  const bmp = await createImageBitmap(blob)
  const d: [number, number] = [bmp.width, bmp.height]
  bmp.close()
  return d
}

export async function normalizeImage(file: File | Blob): Promise<PdfImage> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (isJpeg(bytes) && jpegOrientation(bytes) === 1) {
    const [width, height] = await dimensions(file)
    return { bytes, kind: 'jpg', width, height }
  }
  if (isPng(bytes)) {
    const [width, height] = await dimensions(file)
    return { bytes, kind: 'png', width, height }
  }
  if (isSvg(bytes)) return svgToImage(file)
  if (isHeic(bytes)) {
    // Safari (and some systems) decode HEIC natively; elsewhere libheif decodes it in the worker.
    try { return await reencode(file, false) } catch { /* not native */ }
    try {
      const { runInWorker } = await import('@/lib/worker-client')
      const { rgba, width, height } = await runInWorker((api) => api.decodeHeic(bytes))
      return await rgbaToImage(rgba, width, height, false)
    } catch { throw new HeicUnsupported() }
  }
  // WebP, GIF (first frame), BMP, AVIF (may have alpha → PNG) or rotated JPEG (→ JPEG)
  return reencode(file, !isJpeg(bytes))
}

/** Every page of a multi-page TIFF; other formats give one image. */
export async function normalizeImagePages(file: File | Blob): Promise<PdfImage[]> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!isTiff(bytes)) return [await normalizeImage(file)]
  const { decodeTiff } = await import('./tiff')
  const pages = decodeTiff(bytes)
  if (!pages.length) throw new Error('empty TIFF')
  const out: PdfImage[] = []
  for (const p of pages) out.push(await rgbaToImage(p.rgba, p.width, p.height, p.grey))
  return out
}

export async function loadImageFiles(files: File[]): Promise<{ loaded: LoadedImage[]; errors: FileError[] }> {
  const loaded: LoadedImage[] = []
  const errors: FileError[] = []
  for (const file of files) {
    try {
      for (const image of await normalizeImagePages(file)) {
        const url = URL.createObjectURL(new Blob([image.bytes as Uint8Array<ArrayBuffer>], { type: image.kind === 'jpg' ? 'image/jpeg' : 'image/png' }))
        loaded.push({ id: newId(), file, bytes: image.bytes, pageCount: 1, image, url })
      }
    } catch (e) {
      errors.push({ fileName: file.name, code: e instanceof HeicUnsupported ? 'heic' : 'image' })
    }
  }
  return { loaded, errors }
}

export const disposeImage = (img: LoadedImage) => URL.revokeObjectURL(img.url)
