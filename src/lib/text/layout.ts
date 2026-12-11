export type TextItem = { str: string; x: number; y: number; width: number; height: number; hasEOL: boolean }
export type Line = { text: string; y: number; size: number }

/** Group text items into visual lines (PDF y grows upwards), ordered top to bottom. */
export function itemsToLines(items: TextItem[]): Line[] {
  const rows: { y: number; size: number; items: TextItem[] }[] = []
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x)
  for (const item of sorted) {
    const size = item.height || 10
    const row = rows.find((r) => Math.abs(r.y - item.y) <= Math.max(r.size, size) * 0.5)
    if (row) { row.items.push(item); row.size = Math.max(row.size, size) }
    else rows.push({ y: item.y, size, items: [item] })
  }
  return rows
    .sort((a, b) => b.y - a.y)
    .map((r) => {
      const its = r.items.sort((a, b) => a.x - b.x)
      let text = ''
      let end = -Infinity
      for (const it of its) {
        const gap = it.x - end
        if (text && gap > r.size * 0.25 && !text.endsWith(' ') && !it.str.startsWith(' ')) text += ' '
        text += it.str
        end = it.x + it.width
      }
      return { text: text.replace(/\s+/g, ' ').trim(), y: r.y, size: r.size }
    })
}

export const pagesToText = (pages: Line[][]): string =>
  pages.map((p) => p.map((l) => l.text).join('\n')).filter(Boolean).join('\n\n') + '\n'

function median(xs: number[]): number {
  if (!xs.length) return 10
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

export function pagesToMarkdown(pages: Line[][]): string {
  const body = median(pages.flat().map((l) => l.size))
  const rendered = pages.map((lines) => {
    const blocks: string[] = []
    let para: string[] = []
    const flush = () => { if (para.length) blocks.push(para.join(' ')); para = [] }
    lines.forEach((l, i) => {
      const prev = lines[i - 1]
      const ratio = l.size / body
      if (ratio >= 1.5 || ratio >= 1.2) {
        flush()
        blocks.push(`${ratio >= 1.5 ? '#' : '##'} ${l.text}`)
        return
      }
      const bullet = /^[•·▪‣◦-]\s*/.exec(l.text)
      if (bullet) { flush(); blocks.push(`- ${l.text.slice(bullet[0].length)}`); return }
      if (prev && prev.y - l.y > Math.max(prev.size, l.size) * 1.5 * 1.2) flush()
      para.push(l.text)
    })
    flush()
    return blocks.join('\n\n')
  })
  return rendered.filter(Boolean).join('\n\n---\n\n') + '\n'
}

export const hasTextLayer = (pages: Line[][]) => pages.some((p) => p.some((l) => /[\p{L}\p{N}]/u.test(l.text)))
