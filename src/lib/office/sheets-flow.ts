import { A4, A4_LANDSCAPE, type Block, type FlowDoc } from '@/lib/flow/types'
import type { XlsxSheet } from './read-xlsx'

export type Orientation = 'auto' | 'portrait' | 'landscape'

const MARGIN = 40
const PORTRAIT_W = A4.width - 2 * MARGIN
const LANDSCAPE_W = A4_LANDSCAPE.width - 2 * MARGIN

/**
 * Every sheet as a table with its column widths, fonts, fills and alignment, followed by its
 * pictures and charts. A sheet wider than the page is scaled down, text included.
 */
export function sheetsToFlow(sheets: XlsxSheet[], orientation: Orientation = 'auto', title?: string): FlowDoc {
  const sheetW = (s: XlsxSheet) => (s.widths?.length ? s.widths.reduce((a, b) => a + b, 0) : Math.max(0, ...s.rows.map((r) => r.reduce((n, c) => n + (c.colspan ?? 1), 0))) * 48)
  const widest = Math.max(0, ...sheets.map((s) => Math.max(sheetW(s), ...(s.drawings ?? []).map((d) => d.width))))
  const landscape = orientation === 'landscape' || (orientation === 'auto' && widest > PORTRAIT_W * 1.05)
  const contentW = landscape ? LANDSCAPE_W : PORTRAIT_W
  const base = sheets[0]?.baseFont?.size ?? 11
  const blocks: Block[] = []
  sheets.filter((s) => s.rows.length || s.drawings?.length).forEach((s, i) => {
    if (i) blocks.push({ kind: 'pagebreak' })
    if (sheets.length > 1) blocks.push({ kind: 'para', tag: 'h3', inlines: [{ text: s.name }] })
    const w = sheetW(s)
    const scale = w > contentW ? contentW / w : 1
    const size = (pt?: number) => Math.max(4, (pt ?? base) * scale)
    if (s.rows.length) blocks.push({
      kind: 'table', size: size(base), borders: true, fitWords: true, borderColor: '#c8c8c8',
      widths: s.widths?.map((x) => x * scale), pad: [1.2 * scale, 2.5 * scale],
      rows: s.rows.map((r, ri) => ({
        height: s.heights?.[ri] ? s.heights[ri]! * scale : undefined,
        cells: r.map((c) => ({
          colspan: c.colspan,
          bg: c.look?.bg,
          align: c.look?.align ?? (c.num ? 'right' as const : undefined),
          vAlign: c.look?.vAlign ?? 'bottom',
          blocks: [{ kind: 'para' as const, tag: 'p' as const, before: 0, after: 0, inlines: [{ text: c.text, style: { ...c.look?.font, size: size(c.look?.font?.size) } }] }],
        })),
      })),
    })
    if (s.truncated) blocks.push({ kind: 'para', tag: 'p', inlines: [{ text: '…', style: { color: '#666666' } }] })
    for (const d of [...(s.drawings ?? [])].sort((a, b) => a.row - b.row || a.col - b.col)) {
      if ('chart' in d) blocks.push({ kind: 'chart', chart: d.chart, width: d.width, height: d.height })
      else blocks.push({ kind: 'image', image: d.image, width: d.width, height: d.height })
    }
  })
  if (!blocks.length) blocks.push({ kind: 'para', tag: 'p', inlines: [{ text: '' }] })
  return { blocks, page: { ...(landscape ? A4_LANDSCAPE : A4), margin: MARGIN }, size: base, family: sheets[0]?.baseFont?.family, title }
}
