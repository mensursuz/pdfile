import type { TextItem } from './layout'

export type Cell = string | number

/** "1 234,5" / "1,234.50" / "-12" → number; anything else stays text. */
export function toNumber(s: string): Cell {
  const t = s.trim().replace(/[\s ]/g, '')
  if (!/^[-+]?\d[\d.,]*$/.test(t) || t.length > 15) return s.trim()
  let n = t
  const lastComma = n.lastIndexOf(','), lastDot = n.lastIndexOf('.')
  if (lastComma > lastDot) n = n.replace(/\./g, '').replace(',', '.') // 1.234,5
  else n = n.replace(/,/g, '') // 1,234.5
  if ((n.match(/\./g) ?? []).length > 1) return s.trim()
  // Leading zeros (codes, phone numbers) stay text.
  if (/^[-+]?0\d/.test(n)) return s.trim()
  const v = Number(n)
  return Number.isFinite(v) ? v : s.trim()
}

/**
 * Lay a page's text out as a grid: rows by baseline, columns by clustering where
 * cells start, so a table in the PDF lands in matching spreadsheet columns.
 */
export function itemsToGrid(items: TextItem[]): Cell[][] {
  const its = items.filter((i) => i.str.trim())
  if (!its.length) return []
  // Rows: items whose baselines are within half a line of each other.
  const rows: { y: number; size: number; items: TextItem[] }[] = []
  for (const it of [...its].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const size = it.height || 10
    const row = rows.find((r) => Math.abs(r.y - it.y) <= Math.max(r.size, size) * 0.5)
    if (row) { row.items.push(it); row.size = Math.max(row.size, size) } else rows.push({ y: it.y, size, items: [it] })
  }
  rows.sort((a, b) => b.y - a.y)
  // Cells: runs of items closer than about one character.
  const cellRows = rows.map((r) => {
    const cells: { x: number; end: number; text: string }[] = []
    for (const it of r.items.sort((a, b) => a.x - b.x)) {
      const last = cells[cells.length - 1]
      const gap = last ? it.x - last.end : Infinity
      if (last && gap < r.size * 0.9) {
        last.text += (gap > r.size * 0.2 && !last.text.endsWith(' ') && !it.str.startsWith(' ') ? ' ' : '') + it.str
        last.end = it.x + it.width
      } else cells.push({ x: it.x, end: it.x + it.width, text: it.str })
    }
    return cells
  })
  // Columns: cluster cell start positions.
  const starts = cellRows.flat().map((c) => c.x).sort((a, b) => a - b)
  const cols: number[] = []
  const tol = 8
  for (const x of starts) if (!cols.length || x - cols[cols.length - 1] > tol) cols.push(x)
  const colOf = (x: number) => {
    let best = 0
    for (let k = 0; k < cols.length; k++) if (cols[k] <= x + tol) best = k
    return best
  }
  return cellRows.map((cells) => {
    const row: Cell[] = []
    for (const c of cells) {
      let k = colOf(c.x)
      while (row[k] !== undefined) k++ // two cells in one column: keep both
      row[k] = toNumber(c.text.replace(/\s+/g, ' '))
    }
    for (let k = 0; k < row.length; k++) if (row[k] === undefined) row[k] = ''
    return row
  })
}
