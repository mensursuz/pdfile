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
  // WebP (may have alpha → PNG) or rotated JPEG (→ JPEG)
  return reencode(file, !isJpeg(bytes))
}

export async function loadImageFiles(files: File[]): Promise<{ loaded: LoadedImage[]; errors: FileError[] }> {
  const loaded: LoadedImage[] = []
  const errors: FileError[] = []
  for (const file of files) {
    try {
      const image = await normalizeImage(file)
      const url = URL.createObjectURL(new Blob([image.bytes as Uint8Array<ArrayBuffer>], { type: image.kind === 'jpg' ? 'image/jpeg' : 'image/png' }))
      loaded.push({ id: newId(), file, bytes: image.bytes, pageCount: 1, image, url })
    } catch {
      errors.push({ fileName: file.name, code: 'image' })
    }
  }
  return { loaded, errors }
}

export const disposeImage = (img: LoadedImage) => URL.revokeObjectURL(img.url)
