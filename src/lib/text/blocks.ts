import type { TextEdit } from '@/lib/pdf/text-edit'

/** A pdf.js text item, in PDF user space. */
export type RawItem = { str: string; transform: number[]; width: number; height: number }

/** An editable run of text on one baseline, in PDF user space. */
export type TextBlock = Omit<TextEdit, 'text' | 'page'> & { key: string; str: string }

/**
 * Join pdf.js items that sit on one baseline with word-sized gaps into blocks,
 * so a line of text is edited as a whole rather than word fragment by fragment.
 */
export function groupTextItems(items: RawItem[]): TextBlock[] {
  const out: TextBlock[] = []
  let cur: TextBlock | null = null
  for (const it of items) {
    const [a, b, c, d, e, f] = it.transform
    const len = Math.hypot(a, b)
    if (!len) continue
    const dir: [number, number] = [a / len, b / len]
    const h = it.height || Math.hypot(c, d)
    if (!it.str.trim()) {
      // A bare space: it joins the words around it, nothing more.
      if (cur && it.str) cur.str = cur.str.endsWith(' ') ? cur.str : cur.str + ' '
      continue
    }
    if (cur) {
      const dx = e - cur.origin[0], dy = f - cur.origin[1]
      const u = dx * cur.dir[0] + dy * cur.dir[1]
      const v = -dx * cur.dir[1] + dy * cur.dir[0]
      const gap = u - cur.width
      const sameDir = Math.abs(dir[0] - cur.dir[0]) < 0.01 && Math.abs(dir[1] - cur.dir[1]) < 0.01
      if (sameDir && Math.abs(v) < 0.25 * cur.height && Math.abs(h / cur.height - 1) < 0.25 && gap > -0.5 * h && gap < 1.2 * h) {
        if (gap > 0.15 * h && !cur.str.endsWith(' ') && !it.str.startsWith(' ')) cur.str += ' '
        cur.str += it.str
        cur.width = Math.max(cur.width, u + it.width)
        cur.height = Math.max(cur.height, h)
        continue
      }
    }
    if (cur) out.push(cur)
    cur = { key: `${out.length}:${e.toFixed(1)}:${f.toFixed(1)}`, str: it.str, origin: [e, f], dir, width: it.width, height: h }
  }
  if (cur) out.push(cur)
  return out.map((bl) => ({ ...bl, str: bl.str.trimEnd() }))
}

/** Visual box (top-left origin, pt) of a block, given pdf.js's viewport point mapping. */
export function blockRect(bl: TextBlock, toViewport: (x: number, y: number) => number[]) {
  const n: [number, number] = [-bl.dir[1], bl.dir[0]]
  const lo = -0.25 * bl.height, hi = 0.95 * bl.height
  const pts = [[0, lo], [bl.width, lo], [0, hi], [bl.width, hi]].map(([u, v]) =>
    toViewport(bl.origin[0] + bl.dir[0] * u + n[0] * v, bl.origin[1] + bl.dir[1] * u + n[1] * v))
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
  const x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}
