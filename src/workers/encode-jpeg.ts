import type { ImageEncoder } from '@/lib/pdf/compress'

/** JPEG encoder for the worker: OffscreenCanvas, EXIF ignored (PDF images have no orientation). */
export const encodeJpeg: ImageEncoder = async (src, { width, height, quality }) => {
  if (typeof OffscreenCanvas === 'undefined') return null
  try {
    const bmp = src.kind === 'jpg'
      ? await createImageBitmap(new Blob([src.bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }), { imageOrientation: 'none' })
      : await createImageBitmap(new ImageData(src.rgba as Uint8ClampedArray<ArrayBuffer>, src.width, src.height))
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bmp, 0, 0, width, height)
    bmp.close()
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality })
    return new Uint8Array(await blob.arrayBuffer())
  } catch {
    return null
  }
}
