/** Crop a canvas to its non-transparent pixels (plus `pad`) and return it as PNG bytes. */
export async function trimToPng(canvas: HTMLCanvasElement, pad = 4): Promise<{ bytes: Uint8Array; width: number; height: number; url: string } | null> {
  const ctx = canvas.getContext('2d')!
  const { width: w, height: h } = canvas
  const data = ctx.getImageData(0, 0, w, h).data
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) return null
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad)
  x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad)
  const out = document.createElement('canvas')
  out.width = x1 - x0 + 1
  out.height = y1 - y0 + 1
  out.getContext('2d')!.drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height)
  const blob = await new Promise<Blob>((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/png'))
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: out.width, height: out.height, url: URL.createObjectURL(blob) }
}

/** Make near-white pixels transparent (scanned/photographed signatures on paper). */
export function removeWhite(canvas: HTMLCanvasElement, threshold = 200) {
  const ctx = canvas.getContext('2d')!
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    // Fade between threshold and white so edges stay smooth.
    if (l >= threshold) d[i + 3] = Math.round(d[i + 3] * Math.max(0, (255 - l) / (255 - threshold)))
  }
  ctx.putImageData(img, 0, 0)
}
