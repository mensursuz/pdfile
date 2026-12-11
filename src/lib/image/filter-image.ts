import { applyFilter, type ScanFilter } from './filters'
import { canvasToBytes } from './normalize'
import type { PdfImage } from '@/lib/pdf/images-to-pdf'

/** Apply a scan filter to an image and re-encode as JPEG. */
export async function filterImage(img: PdfImage, filter: ScanFilter): Promise<PdfImage> {
  if (filter === 'original') return img
  const bmp = await createImageBitmap(new Blob([img.bytes as Uint8Array<ArrayBuffer>]))
  const canvas = document.createElement('canvas')
  canvas.width = bmp.width
  canvas.height = bmp.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bmp, 0, 0)
  bmp.close()
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height)
  applyFilter(data.data, filter)
  ctx.putImageData(data, 0, 0)
  return { bytes: await canvasToBytes(canvas, 'image/jpeg', 0.9), kind: 'jpg', width: canvas.width, height: canvas.height }
}

export const filterCss: Record<ScanFilter, string | undefined> = {
  original: undefined,
  gray: 'grayscale(1)',
  bw: 'grayscale(1) contrast(3)',
}
