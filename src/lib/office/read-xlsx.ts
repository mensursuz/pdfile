import JSZip from 'jszip'

type Parser = { parseFromString(s: string, type: string): Document }
export type XlsxSheet = { name: string; rows: { text: string; num?: boolean; colspan?: number }[][]; truncated?: boolean }

const MAX_ROWS = 5000
const MAX_COLS = 60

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

/** Read the values of every sheet of an .xlsx file, formatted roughly as Excel shows them. */
export async function readXlsx(bytes: Uint8Array, parser: Parser): Promise<XlsxSheet[]> {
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

  const fmtOf: { id: number; code: string }[] = []
  const styles = await xml('xl/styles.xml')
  if (styles) {
    const custom = new Map(els(styles, 'numFmt').map((f) => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') ?? '']))
    const xfs = el(styles, 'cellXfs')
    if (xfs) for (const xf of els(xfs, 'xf')) {
      const id = Number(xf.getAttribute('numFmtId') ?? 0)
      fmtOf.push({ id, code: custom.get(id) ?? '' })
    }
  }

  const out: XlsxSheet[] = []
  for (const sh of els(wb, 'sheet')) {
    if (sh.getAttribute('state') === 'hidden' || sh.getAttribute('state') === 'veryHidden') continue
    const rid = sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? sh.getAttribute('r:id') ?? ''
    const path = rels.get(rid)
    const doc = path ? await xml(path) : undefined
    if (!doc) continue
    const grid: (string | undefined)[][] = []
    const numeric: boolean[][] = []
    let truncated = false
    for (const row of els(doc, 'row')) {
      const r = Number(row.getAttribute('r') ?? grid.length + 1) - 1
      if (r >= MAX_ROWS) { truncated = true; break }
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
          if (Number.isFinite(n) && (DATE_IDS.has(f.id) || (f.code && isDateFormat(f.code) && !/0\.0|#/.test(f.code)))) text = formatSerialDate(n, date1904, f.id !== 14 && /[hs]/i.test(f.code || 'h'))
          else { text = Number.isFinite(n) ? formatNumber(n, f.code, f.id) : v; num = true }
        }
        ;(grid[r] ??= [])[col] = text
        ;(numeric[r] ??= [])[col] = num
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
    const used = (x?: string) => x !== undefined && x.trim() !== ''
    let lastRow = grid.length - 1
    while (lastRow >= 0 && !(grid[lastRow] ?? []).some(used)) lastRow--
    let lastCol = -1
    for (let r = 0; r <= lastRow; r++) (grid[r] ?? []).forEach((x, c) => { if (used(x)) lastCol = Math.max(lastCol, c) })
    const rows: XlsxSheet['rows'] = []
    for (let r = 0; r <= lastRow; r++) {
      const row: XlsxSheet['rows'][number] = []
      for (let c = 0; c <= lastCol; c++) {
        const span = spans.get(`${r}:${c}`)
        row.push({ text: grid[r]?.[c] ?? '', num: numeric[r]?.[c] || undefined, colspan: span && span > 1 ? Math.min(span, lastCol - c + 1) : undefined })
        if (span && span > 1) c += span - 1
      }
      rows.push(row)
    }
    out.push({ name: sh.getAttribute('name') ?? `Sheet ${out.length + 1}`, rows, truncated: truncated || undefined })
  }
  return out
}
