export type PageSizeOpt = 'fit' | 'a4' | 'letter'
export type OrientationOpt = 'auto' | 'portrait' | 'landscape'
export type MarginOpt = 'none' | 'small' | 'large'

export const MARGINS: Record<MarginOpt, number> = { none: 0, small: 20, large: 40 }
const SIZES = { a4: [595, 842], letter: [612, 792] } as const

export function pageFor(imgW: number, imgH: number, size: PageSizeOpt, orientation: OrientationOpt, margin: MarginOpt): [number, number] {
  const m = MARGINS[margin]
  if (size === 'fit') return [imgW + 2 * m, imgH + 2 * m]
  const [w, h] = SIZES[size]
  const landscape = orientation === 'landscape' || (orientation === 'auto' && imgW > imgH)
  return landscape ? [h, w] : [w, h]
}

/** Largest rect with the image's aspect ratio inside the page margins, never upscaled, centred. */
export function fitRect(imgW: number, imgH: number, pageW: number, pageH: number, margin: number) {
  const scale = Math.min(1, (pageW - 2 * margin) / imgW, (pageH - 2 * margin) / imgH)
  const width = imgW * scale
  const height = imgH * scale
  return { x: (pageW - width) / 2, y: (pageH - height) / 2, width, height }
}
