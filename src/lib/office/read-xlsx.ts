import JSZip from 'jszip'
import type { Align, Chart, FlowImage, Style } from '@/lib/flow/types'
import { applyTint, themeColors, type Theme } from './dml-color'
import { readChart } from './read-chart'
import { familyOf } from '@/lib/flow/faces'

type Parser = { parseFromString(s: string, type: string): Document }
type ImageLoader = (bytes: Uint8Array, mime: string) => Promise<FlowImage | null>
/** How a cell looks: font, fill, alignment and whether it has borders. */
export type CellLook = { font?: Style; bg?: string; align?: Align; vAlign?: 'top' | 'center' | 'bottom'; border?: boolean }
export type XlsxCell = { text: string; num?: boolean; colspan?: number; look?: CellLook }
/** A picture or chart, with the top-left cell it is anchored to and its size in pt. */
export type XlsxDrawing = { row: number; col: number; width: number; height: number } & ({ image: FlowImage } | { chart: Chart })
export type XlsxSheet = {
  name: string; rows: XlsxCell[][]; truncated?: boolean
  /** Column widths in pt (of the columns in rows). */ widths?: number[]
  /** Row heights in pt, where set. */ heights?: (number | undefined)[]
  drawings?: XlsxDrawing[]
  /** The workbook's default font. */ baseFont?: Style
}

const MAX_ROWS = 5000
const MAX_COLS = 60
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** Elements by local name, whatever the namespace prefix. */
export const els = (root: Document | Element, name: string) => Array.from(root.getElementsByTagNameNS('*', name))
export const el = (root: Document | Element, name: string) => root.getElementsByTagNameNS('*', name)[0] as Element | undefined

/** "../media/a.png" relative to "xl/worksheets/" → "xl/media/a.png" */
export function resolvePath(dir: string, target: string) {
  if (target.startsWith('/')) return target.slice(1)
  const parts = dir.split('/').filter(Boolean)
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop()
    else if (seg !== '.') parts.push(seg)
  }
  return parts.join('/')
}

export async function relsOf(zip: JSZip, parser: Parser, part: string): Promise<Map<string, string>> {
  const dir = part.slice(0, part.lastIndexOf('/') + 1)
  const relPath = `${dir}_rels/${part.slice(dir.length)}.rels`
  const xml = await zip.file(relPath)?.async('string')
  const map = new Map<string, string>()
  if (!xml) return map
  for (const r of els(parser.parseFromString(xml, 'application/xml'), 'Relationship')) {
    if (r.getAttribute('TargetMode') === 'External') continue
    map.set(r.getAttribute('Id') ?? '', resolvePath(dir, r.getAttribute('Target') ?? ''))
  }
  return map
}

const colIndex = (ref: string) => {
  let n = 0
  for (const ch of ref.replace(/\d+$/, '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}


const kidsOf = (e: Element, name: string) => Array.from(e.childNodes).filter((n): n is Element => n.nodeType === 1 && (n as Element).localName === name)

/** Excel's legacy indexed colours. */
export const INDEXED = '000000ffffffff000000ff000000ffffff00ff00ff00ffff000000ffffffff000000ff000000ffffff00ff00ff00ffff800000008000000080808000800080008080c0c0c08080809999ff993366ffffccccffff660066ff80800066ccccccff000080ff00ffffff0000ffff8000808000000080800000ff00ccffccffffccffccffff9999ccffff99cccc99ffffcc993366ff33cccc99cc00ffcc00ff9900ff6600666699969696003366339966003300333300993300993366333399333333'
  .match(/.{6}/g)!
const xlColor = (e: Element | undefined, theme: Theme): string | undefined => {
  if (!e) return
  let hex: string | undefined
  const rgbA = e.getAttribute('rgb'), th = e.getAttribute('theme'), ix = e.getAttribute('indexed')
  if (rgbA) hex = rgbA.slice(-6)
  else if (th != null) hex = theme[['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'][Number(th)] ?? '']
  else if (ix != null) hex = Number(ix) === 64 ? undefined : INDEXED[Number(ix)]
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return
  const tint = Number(e.getAttribute('tint') ?? 0)
  return tint ? applyTint(`#${hex.toLowerCase()}`, tint) : `#${hex.toLowerCase()}`
}
function fontOf(f: Element, theme: Theme): Style {
  const k = (n: string) => kidsOf(f, n)[0]
  const on = (n: string) => !!k(n) && !['0', 'false'].includes(k(n)!.getAttribute('val') ?? 'true')
  const st: Style = { size: Number(k('sz')?.getAttribute('val') ?? 11) || 11 }
  if (on('b')) st.bold = true
  if (on('i')) st.italic = true
  if (k('u') && k('u')!.getAttribute('val') !== 'none') st.underline = true
  if (on('strike')) st.strike = true
  const c = xlColor(k('color'), theme)
  if (c && c !== '#000000') st.color = c
  const name = k('name')?.getAttribute('val')
  if (name) st.family = familyOf(name)
  return st
}
const fillOf = (f: Element, theme: Theme) => {
  const p = kidsOf(f, 'patternFill')[0]
  if (p && p.getAttribute('patternType') && p.getAttribute('patternType') !== 'none') {
    const c = xlColor(kidsOf(p, 'fgColor')[0], theme) ?? xlColor(kidsOf(p, 'bgColor')[0], theme)
    return c === '#ffffff' ? undefined : c
  }
  const g = kidsOf(f, 'gradientFill')[0]
  const stop = g && kidsOf(g, 'stop')[0]
  return stop ? xlColor(kidsOf(stop, 'color')[0], theme) : undefined
}
/** The parts of a style that differ from the workbook's default font. */
function diffStyle(a: Style, base: Style): Style | undefined {
  const out: Style = {}
  for (const key of Object.keys(a) as (keyof Style)[]) if (a[key] !== base[key]) (out as Record<string, unknown>)[key] = a[key]
  return Object.keys(out).length ? out : undefined
}

const DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])
const isDateFormat = (code: string) => /[dmyhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))
const pad = (n: number) => String(n).padStart(2, '0')

function formatSerialDate(v: number, date1904: boolean, withTime: boolean) {
  const ms = Math.round((v - (date1904 ? -1462 : 25569)) * 86400000)
  const d = new Date(ms)
  const date = `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`
  return withTime && v % 1 ? `${date} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : date
}

function formatNumber(v: number, code: string, id: number) {
  if (id === 9 || id === 10 || /%/.test(code)) {
    const dec = id === 10 ? 2 : (/0\.(0+)%/.exec(code)?.[1].length ?? 0)
    return `${(v * 100).toFixed(dec)}%`
  }
  const m = /0\.(0+)/.exec(code)
  if (m || id === 2 || id === 4) {
    const dec = m ? m[1].length : 2
    return v.toLocaleString('az-AZ', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: /#,##0|,/.test(code) || id === 4 })
  }
  return String(Number(v.toPrecision(12)))
}

/** A number as Excel shows it with the cell's number format (dates, percent, decimals). */
export function formatValue(n: number, f: { id: number; code: string }, date1904: boolean): { text: string; num: boolean } {
  if (Number.isFinite(n) && (DATE_IDS.has(f.id) || (f.code && isDateFormat(f.code) && !/0\.0|#/.test(f.code)))) return { text: formatSerialDate(n, date1904, f.id !== 14 && /[hs]/i.test(f.code || 'h')), num: false }
  return { text: Number.isFinite(n) ? formatNumber(n, f.code, f.id) : String(n), num: true }
}

/** Read the values of every sheet of an .xlsx file, formatted roughly as Excel shows them. */
export async function readXlsx(bytes: Uint8Array, parser: Parser, loadImage?: ImageLoader): Promise<XlsxSheet[]> {
  const zip = await JSZip.loadAsync(bytes)
  const xml = async (p: string) => {
    const s = await zip.file(p)?.async('string')
    return s ? parser.parseFromString(s, 'application/xml') : undefined
  }
  const wb = await xml('xl/workbook.xml')
  if (!wb) throw new Error('not an xlsx workbook')
  const date1904 = el(wb, 'workbookPr')?.getAttribute('date1904') === '1' || el(wb, 'workbookPr')?.getAttribute('date1904') === 'true'
  const rels = await relsOf(zip, parser, 'xl/workbook.xml')

  const shared: string[] = []
  const ss = await xml('xl/sharedStrings.xml')
  if (ss) for (const si of els(ss, 'si')) shared.push(els(si, 't').filter((t) => (t.parentNode as Element)?.localName !== 'rPh').map((t) => t.textContent ?? '').join(''))

  const themePath = [...rels.values()].find((v) => /theme\d*\.xml$/.test(v))
  const theme = themeColors(themePath ? await xml(themePath) : undefined)
  const fmtOf: { id: number; code: string }[] = []
  const looks: (CellLook | undefined)[] = []
  const styles = await xml('xl/styles.xml')
  let baseFont: Style = { size: 11 }
  if (styles) {
    const custom = new Map(els(styles, 'numFmt').map((f) => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') ?? '']))
    const fonts = el(styles, 'fonts') ? kidsOf(el(styles, 'fonts')!, 'font').map((f) => fontOf(f, theme)) : []
    baseFont = fonts[0] ?? baseFont
    const fills = el(styles, 'fills') ? kidsOf(el(styles, 'fills')!, 'fill').map((f) => fillOf(f, theme)) : []
    const borders = el(styles, 'borders') ? kidsOf(el(styles, 'borders')!, 'border').map((b) => ['left', 'right', 'top', 'bottom'].some((k) => { const e = kidsOf(b, k)[0]; return !!e?.getAttribute('style') && e.getAttribute('style') !== 'none' })) : []
    const xfs = el(styles, 'cellXfs')
    if (xfs) for (const xf of kidsOf(xfs, 'xf')) {
      const id = Number(xf.getAttribute('numFmtId') ?? 0)
      fmtOf.push({ id, code: custom.get(id) ?? '' })
      const font = fonts[Number(xf.getAttribute('fontId') ?? 0)]
      const al = kidsOf(xf, 'alignment')[0]
      const h = al?.getAttribute('horizontal'), v = al?.getAttribute('vertical')
      looks.push({
        font: font && font !== fonts[0] ? diffStyle(font, fonts[0]) : undefined,
        bg: fills[Number(xf.getAttribute('fillId') ?? 0)],
        align: h === 'center' || h === 'centerContinuous' ? 'center' : h === 'right' ? 'right' : h === 'left' ? 'left' : h === 'justify' ? 'justify' : undefined,
        vAlign: v === 'center' ? 'center' : v === 'top' ? 'top' : undefined,
        border: borders[Number(xf.getAttribute('borderId') ?? 0)] || undefined,
      })
    }
  }

  const out: XlsxSheet[] = []
  // Raw cell values per sheet name, for charts whose files keep no cached values.
  const raw = new Map<string, string[][]>()
  const pendingCharts: { list: XlsxDrawing[]; at: Omit<XlsxDrawing, 'chart' | 'image'>; doc: Document }[] = []
  for (const sh of els(wb, 'sheet')) {
    if (sh.getAttribute('state') === 'hidden' || sh.getAttribute('state') === 'veryHidden') continue
    const rid = sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? sh.getAttribute('r:id') ?? ''
    const path = rels.get(rid)
    const doc = path ? await xml(path) : undefined
    if (!doc) continue
    const grid: (string | undefined)[][] = []
    const numeric: boolean[][] = []
    const cellLook: (CellLook | undefined)[][] = []
    const rawGrid: string[][] = []
    raw.set(sh.getAttribute('name') ?? '', rawGrid)
    const rowH: (number | undefined)[] = []
    const hiddenRow: boolean[] = []
    // Column widths (characters → pt, as Excel prints them).
    const fmtPr = el(doc, 'sheetFormatPr')
    const defW = Number(fmtPr?.getAttribute('defaultColWidth') ?? (Number(fmtPr?.getAttribute('baseColWidth') ?? 8) + 0.71)) || 8.43
    const defH = Number(fmtPr?.getAttribute('defaultRowHeight') ?? 15) || 15
    const colW: number[] = []
    const hiddenCol: boolean[] = []
    for (const c of els(doc, 'col')) {
      const min = Number(c.getAttribute('min') ?? 1), max = Math.min(Number(c.getAttribute('max') ?? min), MAX_COLS)
      for (let i = min - 1; i < max; i++) {
        colW[i] = Number(c.getAttribute('width') ?? defW)
        if (c.getAttribute('hidden') === '1' || c.getAttribute('hidden') === 'true') hiddenCol[i] = true
      }
    }
    const widthPt = (i: number) => (hiddenCol[i] ? 0 : Math.round((colW[i] ?? defW) * 7 + 5) * 0.75)
    let truncated = false
    for (const row of els(doc, 'row')) {
      const r = Number(row.getAttribute('r') ?? grid.length + 1) - 1
      if (r >= MAX_ROWS) { truncated = true; break }
      if (row.getAttribute('hidden') === '1') { hiddenRow[r] = true; continue }
      if (row.getAttribute('ht') && row.getAttribute('customHeight') === '1') rowH[r] = Number(row.getAttribute('ht'))
      let next = 0
      for (const c of els(row, 'c')) {
        const ref = c.getAttribute('r')
        const col = ref ? colIndex(ref) : next
        next = col + 1
        if (col >= MAX_COLS) continue
        const t = c.getAttribute('t') ?? 'n'
        const v = el(c, 'v')?.textContent ?? ''
        let text: string
        let num = false
        if (t === 's') text = shared[Number(v)] ?? ''
        else if (t === 'inlineStr') text = els(c, 't').map((x) => x.textContent ?? '').join('')
        else if (t === 'b') text = v === '1' ? 'TRUE' : 'FALSE'
        else if (t === 'str' || t === 'e') text = v
        else if (v === '') text = ''
        else {
          const n = Number(v)
          const f = fmtOf[Number(c.getAttribute('s') ?? 0)] ?? { id: 0, code: '' }
          if (Number.isFinite(n)) ({ text, num } = formatValue(n, f, date1904))
          else { text = v; num = true }
        }
        ;(rawGrid[r] ??= [])[col] = t === 's' || t === 'inlineStr' ? text : v
        if (hiddenCol[col]) continue
        ;(grid[r] ??= [])[col] = text
        ;(numeric[r] ??= [])[col] = num
        ;(cellLook[r] ??= [])[col] = looks[Number(c.getAttribute('s') ?? 0)]
      }
    }
    // Horizontal merges become column spans.
    const spans = new Map<string, number>()
    for (const m of els(doc, 'mergeCell')) {
      const [a, b] = (m.getAttribute('ref') ?? '').split(':')
      if (!a || !b) continue
      const ra = Number(a.replace(/^\D+/, '')) - 1
      if (ra !== Number(b.replace(/^\D+/, '')) - 1) continue
      spans.set(`${ra}:${colIndex(a)}`, colIndex(b) - colIndex(a) + 1)
    }
    // Trim empty rows/columns at the edges.
    const used = (r: number, c: number) => { const x = grid[r]?.[c]; return (x !== undefined && x.trim() !== '') || !!cellLook[r]?.[c]?.bg || !!cellLook[r]?.[c]?.border }
    let lastRow = grid.length - 1
    while (lastRow >= 0 && !(grid[lastRow] ?? []).some((_, c) => used(lastRow, c))) lastRow--
    let lastCol = -1
    for (let r = 0; r <= lastRow; r++) (grid[r] ?? []).forEach((_, c) => { if (used(r, c)) lastCol = Math.max(lastCol, c) })

    // Pictures and charts, anchored to cells.
    const drawings: XlsxDrawing[] = []
    const sheetRels = await relsOf(zip, parser, path!)
    const rowPt = (i: number) => (hiddenRow[i] ? 0 : rowH[i] ?? defH)
    const span = (from: number, to: number, f: (i: number) => number) => { let t = 0; for (let i = from; i < to; i++) t += f(i); return t }
    for (const d of els(doc, 'drawing')) {
      const dpath = sheetRels.get(d.getAttributeNS(R_NS, 'id') ?? d.getAttribute('r:id') ?? '')
      const ddoc = dpath ? await xml(dpath) : undefined
      if (!ddoc || !dpath) continue
      const drels = await relsOf(zip, parser, dpath)
      for (const a of [...els(ddoc, 'twoCellAnchor'), ...els(ddoc, 'oneCellAnchor'), ...els(ddoc, 'absoluteAnchor')]) {
        const pos = (e: Element | undefined) => e && { col: Number(el(e, 'col')?.textContent ?? 0), colOff: Number(el(e, 'colOff')?.textContent ?? 0) / 12700, row: Number(el(e, 'row')?.textContent ?? 0), rowOff: Number(el(e, 'rowOff')?.textContent ?? 0) / 12700 }
        const from = pos(kidsOf(a, 'from')[0]), to = pos(kidsOf(a, 'to')[0])
        const ext = kidsOf(a, 'ext')[0] ?? el(a, 'ext')
        let width = ext ? Number(ext.getAttribute('cx')) / 12700 : 0, height = ext ? Number(ext.getAttribute('cy')) / 12700 : 0
        if (from && to) {
          width = span(from.col, to.col, widthPt) - from.colOff + to.colOff
          height = span(from.row, to.row, rowPt) - from.rowOff + to.rowOff
        }
        if (width < 4 || height < 4) continue
        const at = { row: from?.row ?? 0, col: from?.col ?? 0, width, height }
        const blip = el(a, 'blip')
        const chartRef = el(a, 'chart')
        if (chartRef) {
          const cpath = drels.get(chartRef.getAttributeNS(R_NS, 'id') ?? chartRef.getAttribute('r:id') ?? '')
          const cdoc = cpath ? await xml(cpath) : undefined
          if (cdoc) pendingCharts.push({ list: drawings, at, doc: cdoc })
        } else if (blip && loadImage) {
          const ipath = drels.get(blip.getAttributeNS(R_NS, 'embed') ?? blip.getAttribute('r:embed') ?? '')
          const ext2 = ipath?.split('.').pop()?.toLowerCase() ?? ''
          const mime = ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' } as Record<string, string>)[ext2]
          const bytes = ipath && mime ? await zip.file(ipath)?.async('uint8array') : undefined
          const image = bytes ? await loadImage(bytes, mime) : null
          if (image) drawings.push({ ...at, image })
        }
      }
    }
    const rows: XlsxSheet['rows'] = []
    const heights: (number | undefined)[] = []
    for (let r = 0; r <= lastRow; r++) {
      if (hiddenRow[r]) continue
      heights.push(rowH[r])
      const row: XlsxSheet['rows'][number] = []
      for (let c = 0; c <= lastCol; c++) {
        const cs = spans.get(`${r}:${c}`)
        row.push({ text: grid[r]?.[c] ?? '', num: numeric[r]?.[c] || undefined, colspan: cs && cs > 1 ? Math.min(cs, lastCol - c + 1) : undefined, look: cellLook[r]?.[c] })
        if (cs && cs > 1) c += cs - 1
      }
      rows.push(row)
    }
    const widths = Array.from({ length: lastCol + 1 }, (_, i) => widthPt(i))
    out.push({ name: sh.getAttribute('name') ?? `Sheet ${out.length + 1}`, rows, truncated: truncated || undefined, widths, heights: heights.some((h) => h) ? heights : undefined, drawings, baseFont })
  }
  const resolve = (f: string) => {
    const m = /^(?:'((?:[^']|'')+)'|([^!]+))!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/.exec(f.trim())
    if (!m) return
    const g = raw.get((m[1] ?? m[2]).replace(/''/g, "'"))
    if (!g) return
    const c0 = colIndex(m[3]), r0 = Number(m[4]) - 1, c1 = m[5] ? colIndex(m[5]) : c0, r1 = m[6] ? Number(m[6]) - 1 : r0
    const vals: string[] = []
    for (let r = r0; r <= Math.min(r1, r0 + 4000); r++) for (let c = c0; c <= Math.min(c1, c0 + 200); c++) vals.push(g[r]?.[c] ?? '')
    return vals
  }
  for (const p of pendingCharts) {
    const chart = readChart(p.doc, theme, resolve)
    if (chart) p.list.push({ ...p.at, chart } as XlsxDrawing)
  }
  for (const s of out) s.drawings?.sort((a, b) => a.row - b.row || a.col - b.col)
  return out
}
