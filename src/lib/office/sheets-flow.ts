import { A4, A4_LANDSCAPE, type Block, type FlowDoc } from '@/lib/flow/types'
import type { XlsxSheet } from './read-xlsx'

export type Orientation = 'auto' | 'portrait' | 'landscape'

/** Every sheet as a heading and a table, one sheet per page run. Wide sheets go landscape with smaller text. */
export function sheetsToFlow(sheets: XlsxSheet[], orientation: Orientation = 'auto', title?: string): FlowDoc {
  const maxCols = Math.max(0, ...sheets.map((s) => Math.max(0, ...s.rows.map((r) => r.reduce((n, c) => n + (c.colspan ?? 1), 0)))))
  const landscape = orientation === 'landscape' || (orientation === 'auto' && maxCols > 6)
  const size = maxCols > 14 ? 6.5 : maxCols > 9 ? 7.5 : 9
  const blocks: Block[] = []
  sheets.filter((s) => s.rows.length).forEach((s, i) => {
    if (i) blocks.push({ kind: 'pagebreak' })
    if (sheets.length > 1) blocks.push({ kind: 'para', tag: 'h3', inlines: [{ text: s.name }] })
    blocks.push({
      kind: 'table', size,
      rows: s.rows.map((r) => ({
        cells: r.map((c) => ({
          colspan: c.colspan,
          align: c.num ? 'right' as const : undefined,
          blocks: [{ kind: 'para' as const, tag: 'p' as const, inlines: [{ text: c.text }] }],
        })),
      })),
    })
    if (s.truncated) blocks.push({ kind: 'para', tag: 'p', inlines: [{ text: '…', style: { color: '#666666' } }] })
  })
  if (!blocks.length) blocks.push({ kind: 'para', tag: 'p', inlines: [{ text: '' }] })
  return { blocks, page: landscape ? A4_LANDSCAPE : { ...A4, margin: 40 }, size, title }
}
