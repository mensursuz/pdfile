import { canvasToBytes } from './normalize'

export async function pixelsToPng(width: number, height: number, rgba: Uint8ClampedArray): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0)
  const bytes = await canvasToBytes(canvas, 'image/png')
  canvas.width = canvas.height = 0
  return bytes
}
