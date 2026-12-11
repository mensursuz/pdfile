/** Largest scale ≤ `scale` that keeps the canvas within browser limits (Safari is the strictest). */
export function clampScale(w: number, h: number, scale: number, maxSide = 8192, maxArea = 50_000_000): number {
  return Math.min(scale, maxSide / w, maxSide / h, Math.sqrt(maxArea / (w * h)))
}
