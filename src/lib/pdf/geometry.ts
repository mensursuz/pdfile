export type Box = { x: number; y: number; width: number; height: number }
export type Margins = { top: number; right: number; bottom: number; left: number }

export const normRotation = (r: number) => (((Math.round(r / 90) * 90) % 360) + 360) % 360

/** Size of the page as the reader sees it. */
export function visualSize(box: Box, rotation: number) {
  const r = normRotation(rotation)
  return r % 180 === 0 ? { width: box.width, height: box.height } : { width: box.height, height: box.width }
}

/**
 * Map a point in visual page space (origin bottom-left as displayed) to PDF user space,
 * plus the angle text must be drawn at to appear upright. /Rotate turns pages clockwise.
 */
export function toUser(box: Box, rotation: number, vx: number, vy: number): { x: number; y: number; angle: number } {
  const r = normRotation(rotation)
  const { x: x0, y: y0, width: w, height: h } = box
  switch (r) {
    case 90: return { x: x0 + w - vy, y: y0 + vx, angle: 90 }
    case 180: return { x: x0 + w - vx, y: y0 + h - vy, angle: 180 }
    case 270: return { x: x0 + vy, y: y0 + h - vx, angle: 270 }
    default: return { x: x0 + vx, y: y0 + vy, angle: 0 }
  }
}

/** Visual margins (what the user sees) → margins on the unrotated user-space box. */
export function marginsToUser(m: Margins, rotation: number): Margins {
  switch (normRotation(rotation)) {
    case 90: return { left: m.top, right: m.bottom, bottom: m.left, top: m.right }
    case 180: return { left: m.right, right: m.left, top: m.bottom, bottom: m.top }
    case 270: return { left: m.bottom, right: m.top, top: m.left, bottom: m.right }
    default: return { ...m }
  }
}

/** A rectangle in visual page space with a top-left origin (what the user drew on screen). */
export type VisualRect = { x: number; y: number; w: number; h: number }

/**
 * Where to draw something occupying `r` (visual, top-left origin) on a page: the user-space
 * point of its visual bottom-left corner, plus the rotation to draw it upright.
 * Width/height stay in visual orientation (pdf-lib rotates around x, y).
 */
export function placeRect(box: Box, rotation: number, r: VisualRect) {
  const vis = visualSize(box, rotation)
  const p = toUser(box, rotation, r.x, vis.height - r.y - r.h)
  return { x: p.x, y: p.y, width: r.w, height: r.h, angle: p.angle }
}
