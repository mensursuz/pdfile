import type { Chart, ChartGroup, ChartSeries, ChartType } from '@/lib/flow/types'
import { colorChild, colorOf, type Theme } from './dml-color'

// DrawingML charts (c:chartSpace), shared by Excel, Word and PowerPoint. Values come from the
// caches the file keeps next to each formula, so no spreadsheet has to be evaluated.

const kids = (e: Element | undefined, name?: string) => (e ? Array.from(e.childNodes).filter((n): n is Element => n.nodeType === 1 && (!name || (n as Element).localName === name)) : [])
const kid = (e: Element | undefined, name: string) => kids(e, name)[0]
const path = (e: Element | undefined, ...names: string[]) => names.reduce<Element | undefined>((cur, n) => kid(cur, n), e)
const val = (e: Element | undefined) => e?.getAttribute('val') ?? undefined

const TYPES: Record<string, ChartType> = {
  barChart: 'bar', bar3DChart: 'bar', lineChart: 'line', line3DChart: 'line', stockChart: 'line', radarChart: 'line',
  areaChart: 'area', area3DChart: 'area', pieChart: 'pie', pie3DChart: 'pie', ofPieChart: 'pie', doughnutChart: 'doughnut', scatterChart: 'scatter', bubbleChart: 'scatter',
}

/** Cell values for a formula such as 'Sheet 1'!$B$2:$B$7, when the file keeps no cache. */
export type Resolve = (formula: string) => string[] | undefined
let resolver: Resolve | undefined

/** The points of a cache (strCache/numCache/strLit/numLit), by index. */
function points(ref: Element | undefined): string[] {
  if (!ref) return []
  const f = kid(ref, 'f')?.textContent
  if (f && resolver && !kids(ref).some((k) => /Cache$/.test(k.localName) && kids(k, 'pt').length)) return resolver(f) ?? []
  const cache = kids(ref).find((k) => /Cache$|Lit$/.test(k.localName)) ?? (/(Cache|Lit)$/.test(ref.localName) ? ref : undefined)
  // Multi-level categories: use the innermost level.
  const multi = path(ref, 'multiLvlStrCache') ?? (ref.localName === 'multiLvlStrRef' ? kid(ref, 'multiLvlStrCache') : undefined)
  const src = multi ? kid(multi, 'lvl') : cache
  const out: string[] = []
  const count = Number(val(kid(cache ?? multi, 'ptCount')) ?? 0)
  for (const p of kids(src, 'pt')) out[Number(p.getAttribute('idx') ?? out.length)] = kid(p, 'v')?.textContent ?? ''
  if (count > out.length) out.length = count
  return Array.from(out, (x) => x ?? '')
}
const dataOf = (e: Element | undefined) => (e ? kids(e)[0] : undefined)
const numbers = (e: Element | undefined) => points(dataOf(e)).map((s) => (s === '' || !Number.isFinite(Number(s)) ? null : Number(s)))

function richText(e: Element | undefined): string | undefined {
  if (!e) return
  const ts = Array.from(e.getElementsByTagNameNS('*', 't')).map((t) => t.textContent ?? '')
  if (ts.length) return ts.join('')
  const ref = kid(e, 'strRef') ?? path(e, 'tx', 'strRef')
  const v = kid(e, 'v')?.textContent
  return ref ? points(ref).join(' ') || undefined : v ?? undefined
}

const fillOf = (spPr: Element | undefined, theme: Theme) => {
  const f = kid(spPr, 'solidFill') ?? path(spPr, 'gradFill', 'gsLst', 'gs')
  if (f) return colorOf(colorChild(f), theme)
  const ln = path(spPr, 'ln', 'solidFill')
  return ln ? colorOf(colorChild(ln), theme) : undefined
}

/** Office's default series colours: the six accents, then darker and lighter variants. */
function palette(theme: Theme, i: number) {
  const base = ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map((a) => theme[a] ?? '')
  const defaults = ['4472c4', 'ed7d31', 'a5a5a5', 'ffc000', '5b9bd5', '70ad47']
  const hex = base[i % 6] || defaults[i % 6]
  const round = Math.floor(i / 6)
  if (!round) return `#${hex}`
  const k = round % 2 ? 0.6 : 1.4
  return '#' + [0, 2, 4].map((o) => Math.round(Math.min(255, parseInt(hex.slice(o, o + 2), 16) * k)).toString(16).padStart(2, '0')).join('')
}

/** Read a chart part. Returns undefined when it holds nothing drawable. */
export function readChart(doc: Document, theme: Theme, resolve?: Resolve): Chart | undefined {
  resolver = resolve
  try { return read(doc, theme) } finally { resolver = undefined }
}

function read(doc: Document, theme: Theme): Chart | undefined {
  const chart = doc.getElementsByTagNameNS('*', 'chart')[0]
  const plot = kid(chart, 'plotArea')
  if (!plot) return
  const groups: ChartGroup[] = []
  let categories: string[] = []
  let n = 0
  for (const g of kids(plot)) {
    const type = TYPES[g.localName]
    if (!type) continue
    const grouping = val(kid(g, 'grouping'))
    const varyColors = val(kid(g, 'varyColors')) === '1' || type === 'pie' || type === 'doughnut'
    const series: ChartSeries[] = []
    for (const s of kids(g, 'ser')) {
      const name = richText(kid(s, 'tx')) ?? `Series ${n + 1}`
      const cat = kid(s, 'cat') ?? kid(s, 'xVal')
      const cats = points(dataOf(cat))
      if (cats.length > categories.length) categories = cats
      const values = numbers(kid(s, 'val') ?? kid(s, 'yVal'))
      const color = fillOf(kid(s, 'spPr'), theme) ?? palette(theme, n)
      const one: ChartSeries = { name, values, color }
      if (type === 'scatter') one.x = numbers(kid(s, 'xVal'))
      if ((type === 'pie' || type === 'doughnut') || (varyColors && kids(g, 'ser').length === 1)) {
        const colors = values.map((_, i) => palette(theme, i))
        for (const d of kids(s, 'dPt')) {
          const i = Number(val(kid(d, 'idx')) ?? -1)
          const c = fillOf(kid(d, 'spPr'), theme)
          if (i >= 0 && c) colors[i] = c
        }
        if (type === 'pie' || type === 'doughnut') one.colors = colors
      }
      series.push(one)
      n++
    }
    if (!series.length) continue
    const scatterStyle = val(kid(g, 'scatterStyle')) ?? 'lineMarker'
    groups.push({
      type, series,
      horizontal: type === 'bar' && val(kid(g, 'barDir')) === 'bar',
      stacked: grouping === 'stacked' ? 'stacked' : grouping === 'percentStacked' ? 'percent' : undefined,
      lines: type === 'scatter' ? /line/i.test(scatterStyle) && !kids(g, 'ser').every((s) => path(s, 'spPr', 'ln', 'noFill')) : undefined,
    })
  }
  if (!groups.length) return
  const titleEl = kid(chart, 'title')
  let title = richText(titleEl)
  if (!title && (titleEl || groups[0].type === 'pie' || groups[0].type === 'doughnut') && val(kid(chart, 'autoTitleDeleted')) !== '1' && groups.flatMap((g) => g.series).length === 1) title = groups[0].series[0].name
  const legendPos = val(path(chart, 'legend', 'legendPos'))
  const legend = kid(chart, 'legend') ? ((legendPos as Chart['legend']) ?? 'r') : undefined
  const maxLen = Math.max(0, ...groups.flatMap((g) => g.series.map((s) => s.values.length)))
  if (!categories.length) categories = Array.from({ length: maxLen }, (_, i) => String(i + 1))
  const percentLabels = Array.from(plot.getElementsByTagNameNS('*', 'showPercent')).some((e) => val(e) === '1')
  return { title, categories, groups, legend, percentLabels: percentLabels || undefined }
}
