import { readCfb, CfbError } from './cfb'
import { formatValue, INDEXED, type CellLook, type XlsxCell, type XlsxSheet } from './read-xlsx'
import { familyOf } from '@/lib/flow/faces'
import type { Align, Style } from '@/lib/flow/types'

// Excel 97–2003 (.xls, BIFF8; BIFF5 strings too): values, number formats, fonts, fills,
// alignment, merges and column widths. Charts and pictures are counted, not drawn.

const MAX_ROWS = 5000
const MAX_COLS = 60

export class XlsError extends Error {}

type Rec = { type: number; data: Uint8Array; pos: number }

function records(stream: Uint8Array): Rec[] {
  const out: Rec[] = []
  const dv = new DataView(stream.buffer, stream.byteOffset, stream.byteLength)
  for (let o = 0; o + 4 <= stream.length;) {
    const type = dv.getUint16(o, true), len = dv.getUint16(o + 2, true)
    out.push({ type, data: stream.subarray(o + 4, o + 4 + len), pos: o })
    o += 4 + len
  }
  return out
}

const latin1 = new TextDecoder('windows-1252')
const utf16 = new TextDecoder('utf-16le')

/** Reads strings that may run over CONTINUE records (each continuation restarts the char-width flag). */
class Reader {
  i = 0
  part = 0
  constructor(private parts: Uint8Array[]) {}
  get cur() { return this.parts[this.part] }
  private ensure() { while (this.part < this.parts.length && this.i >= this.cur.length) { this.part++; this.i = 0 } }
  u8() { this.ensure(); return this.cur ? this.cur[this.i++] : 0 }
  u16() { return this.u8() | (this.u8() << 8) }
  u32() { return (this.u16() | (this.u16() << 16)) >>> 0 }
  skip(n: number) { while (n > 0) { this.ensure(); if (!this.cur) return; const k = Math.min(n, this.cur.length - this.i); this.i += k; n -= k } }
  chars(cch: number, high: boolean) {
    let s = ''
    while (cch > 0) {
      this.ensure()
      if (!this.cur) break
      const avail = high ? Math.floor((this.cur.length - this.i) / 2) : this.cur.length - this.i
      const k = Math.min(cch, avail)
      const bytes = this.cur.subarray(this.i, this.i + (high ? k * 2 : k))
      s += high ? utf16.decode(bytes) : latin1.decode(bytes)
      this.i += bytes.length
      cch -= k
      if (cch > 0) { this.part++; this.i = 0; high = (this.u8() & 1) === 1 }
    }
    return s
  }
  /** XLUnicodeRichExtendedString */
  richString() {
    const cch = this.u16(), flags = this.u8()
    const runs = flags & 8 ? this.u16() : 0
    const ext = flags & 4 ? this.u32() : 0
    const s = this.chars(cch, (flags & 1) === 1)
    this.skip(runs * 4 + ext)
    return s
  }
}

/** XLUnicodeString (BIFF8) or a byte string (BIFF5). */
function xlString(d: Uint8Array, o: number, biff8: boolean, lenBytes = 2): { s: string; end: number } {
  const cch = lenBytes === 2 ? d[o] | (d[o + 1] << 8) : d[o]
  o += lenBytes
  if (!biff8) return { s: latin1.decode(d.subarray(o, o + cch)), end: o + cch }
  const high = (d[o] & 1) === 1
  o++
  const n = high ? cch * 2 : cch
  return { s: high ? utf16.decode(d.subarray(o, o + n)) : latin1.decode(d.subarray(o, o + n)), end: o + n }
}

function rk(v: number) {
  const n = v & 2 ? (v >> 2) : (() => { const b = new DataView(new ArrayBuffer(8)); b.setUint32(4, v & 0xfffffffc, true); return b.getFloat64(0, true) })()
  return v & 1 ? n / 100 : n
}

const BUILTIN_FMT: Record<number, string> = { 0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 14: 'dd.mm.yyyy', 22: 'dd.mm.yyyy h:mm' }

export type XlsResult = { sheets: XlsxSheet[]; skipped: number }

export function readXls(bytes: Uint8Array): XlsResult {
  let files: Map<string, Uint8Array>
  try { files = readCfb(bytes) } catch (e) { throw e instanceof CfbError ? new XlsError(e.message) : e }
  const stream = files.get('Workbook') ?? files.get('Book') ?? files.get('WORKBOOK')
  if (!stream) throw new XlsError('no Workbook stream')
  const recs = records(stream)
  const byPos = new Map(recs.map((r, i) => [r.pos, i]))

  // Workbook globals.
  let biff8 = true
  let date1904 = false
  const sst: string[] = []
  const formats = new Map<number, string>()
  type Font = Style
  const fonts: Font[] = []
  const fontColor: number[] = []
  const xfs: { font: number; fmt: number; look: CellLook; fill?: number; fls: number }[] = []
  const palette = INDEXED.map((h) => `#${h}`)
  const sheets: { name: string; pos: number }[] = []
  let i = 0
  for (; i < recs.length; i++) {
    const { type, data: d } = recs[i]
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength)
    if (type === 0x0809 && i === 0) biff8 = d.length >= 2 && dv.getUint16(0, true) === 0x0600
    else if (type === 0x002f) throw new XlsError('encrypted')
    else if (type === 0x0022) date1904 = dv.getUint16(0, true) === 1
    else if (type === 0x0085) {
      const pos = dv.getUint32(0, true), state = d[4], kind = d[5]
      const { s } = xlString(d, 6, biff8, 1)
      if (state === 0 && kind === 0) sheets.push({ name: s, pos })
    } else if (type === 0x00fc) {
      const parts = [d.subarray(8)]
      for (let j = i + 1; j < recs.length && recs[j].type === 0x003c; j++) parts.push(recs[j].data)
      const r = new Reader(parts)
      const n = dv.getUint32(4, true)
      for (let k = 0; k < n && r.part < parts.length; k++) sst.push(r.richString())
    } else if (type === 0x041e) {
      formats.set(dv.getUint16(0, true), xlString(d, 2, biff8).s)
    } else if (type === 0x0031) {
      const size = dv.getUint16(0, true) / 20, grbit = dv.getUint16(2, true), icv = dv.getUint16(4, true), bls = dv.getUint16(6, true), uls = d[10]
      const name = xlString(d, 14, biff8, 1).s
      const f: Font = { size }
      if (bls >= 600) f.bold = true
      if (grbit & 2) f.italic = true
      if (grbit & 8) f.strike = true
      if (uls) f.underline = true
      f.family = familyOf(name)
      fonts.push(f)
      fontColor.push(icv)
      if (fonts.length === 4) { fonts.push(f); fontColor.push(icv) } // index 4 does not exist
    } else if (type === 0x00e0 && biff8 && d.length >= 20) {
      const alc = d[6] & 7, alcV = (d[6] >> 4) & 7
      const fls = (dv.getUint32(14, true) >>> 26) & 0x3f
      const fill = dv.getUint16(18, true) & 0x7f
      const borders = dv.getUint32(10, true) & 0xffff
      const align: Align | undefined = alc === 1 ? 'left' : alc === 2 || alc === 6 ? 'center' : alc === 3 ? 'right' : alc === 5 ? 'justify' : undefined
      xfs.push({ font: dv.getUint16(0, true), fmt: dv.getUint16(2, true), fls, fill, look: { align, vAlign: alcV === 0 ? 'top' : alcV === 1 ? 'center' : undefined, border: borders !== 0 || undefined } })
    } else if (type === 0x00e0) {
      xfs.push({ font: dv.getUint16(0, true), fmt: dv.getUint16(2, true), fls: 0, look: {} })
    } else if (type === 0x0092) {
      const n = dv.getUint16(0, true)
      for (let k = 0; k < n; k++) palette[8 + k] = '#' + [0, 1, 2].map((b) => d[2 + k * 4 + b].toString(16).padStart(2, '0')).join('')
    } else if (type === 0x000a) break
  }
  const color = (icv: number) => (icv >= 8 && icv < 64 ? palette[icv] : icv < 8 ? palette[icv] : undefined)
  const baseFont = fonts[0] ?? { size: 10 }
  const looks = xfs.map((x) => {
    const f = fonts[x.font]
    const c = color(fontColor[x.font])
    let font: Style | undefined
    if (f) {
      const diff: Style = {}
      for (const k of ['bold', 'italic', 'underline', 'strike', 'size', 'family'] as const) if (f[k] !== baseFont[k]) (diff as Record<string, unknown>)[k] = f[k]
      if (c && c !== '#000000') diff.color = c
      if (Object.keys(diff).length) font = diff
    }
    const bg = x.fls === 1 ? color(x.fill ?? 64) : undefined
    return { ...x.look, font, bg: bg === '#ffffff' ? undefined : bg }
  })
  const fmtOf = (ixfe: number) => { const id = xfs[ixfe]?.fmt ?? 0; return { id, code: formats.get(id) ?? BUILTIN_FMT[id] ?? '' } }

  let skipped = 0
  const out: XlsxSheet[] = []
  for (const sh of sheets) {
    let j = byPos.get(sh.pos)
    if (j === undefined) continue
    const grid: XlsxCell[][] = []
    const colW: number[] = []
    const hiddenCol: boolean[] = []
    const rowH: (number | undefined)[] = []
    const hiddenRow: boolean[] = []
    const spans = new Map<string, number>()
    let defW = 8.43
    let truncated = false
    let depth = 0
    let pendingString: { r: number; c: number; ixfe: number } | undefined
    const set = (r: number, c: number, ixfe: number, text: string, num = false) => {
      if (r >= MAX_ROWS) { truncated = true; return }
      if (c >= MAX_COLS) return
      ;(grid[r] ??= [])[c] = { text, num: num || undefined, look: looks[ixfe] }
    }
    const number = (r: number, c: number, ixfe: number, v: number) => { const f = formatValue(v, fmtOf(ixfe), date1904); set(r, c, ixfe, f.text, f.num) }
    for (; j < recs.length; j++) {
      const rec: Rec = recs[j]
      const { type, data: d } = rec
      const dv = new DataView(d.buffer, d.byteOffset, d.byteLength)
      if (type === 0x0809) { depth++; continue }
      if (type === 0x000a) { depth--; if (depth <= 0) break; continue }
      if (depth > 1) continue // a chart or other substream inside the sheet
      const r = d.length >= 4 ? dv.getUint16(0, true) : 0, c = d.length >= 4 ? dv.getUint16(2, true) : 0, ixfe = d.length >= 6 ? dv.getUint16(4, true) : 0
      switch (type) {
        case 0x00fd: set(r, c, ixfe, sst[dv.getUint32(6, true)] ?? ''); break
        case 0x0203: number(r, c, ixfe, dv.getFloat64(6, true)); break
        case 0x027e: number(r, c, ixfe, rk(dv.getUint32(6, true))); break
        case 0x00bd: {
          const last = dv.getUint16(d.length - 2, true)
          for (let k = 0; c + k <= last && 4 + k * 6 + 6 <= d.length - 2; k++) number(r, c + k, dv.getUint16(4 + k * 6, true), rk(dv.getUint32(6 + k * 6, true)))
          break
        }
        case 0x0204: case 0x00d6: set(r, c, ixfe, xlString(d, 6, biff8).s); break
        case 0x0205: set(r, c, ixfe, d[7] ? '#ERR' : d[6] ? 'TRUE' : 'FALSE'); break
        case 0x0201: if (looks[ixfe]?.bg || looks[ixfe]?.border) set(r, c, ixfe, ''); break
        case 0x00be: {
          const last = dv.getUint16(d.length - 2, true)
          for (let k = 0; c + k <= last; k++) { const x = dv.getUint16(4 + k * 2, true); if (looks[x]?.bg || looks[x]?.border) set(r, c + k, x, '') }
          break
        }
        case 0x0006: {
          if (dv.getUint16(12, true) === 0xffff) {
            const t = d[6]
            if (t === 0) pendingString = { r, c, ixfe }
            else if (t === 1) set(r, c, ixfe, d[8] ? 'TRUE' : 'FALSE')
            else if (t === 2) set(r, c, ixfe, '#ERR')
          } else number(r, c, ixfe, dv.getFloat64(6, true))
          break
        }
        case 0x0207: if (pendingString) { set(pendingString.r, pendingString.c, pendingString.ixfe, xlString(d, 0, biff8).s); pendingString = undefined } break
        case 0x00e5: {
          const n = dv.getUint16(0, true)
          for (let k = 0; k < n; k++) {
            const o = 2 + k * 8
            const r0 = dv.getUint16(o, true), r1 = dv.getUint16(o + 2, true), c0 = dv.getUint16(o + 4, true), c1 = dv.getUint16(o + 6, true)
            if (r0 === r1 && c1 > c0) spans.set(`${r0}:${c0}`, c1 - c0 + 1)
          }
          break
        }
        case 0x007d: {
          const first = dv.getUint16(0, true), last = Math.min(dv.getUint16(2, true), MAX_COLS - 1), w = dv.getUint16(4, true) / 256, hidden = dv.getUint16(8, true) & 1
          for (let k = first; k <= last; k++) { colW[k] = w; if (hidden) hiddenCol[k] = true }
          break
        }
        case 0x0055: defW = dv.getUint16(0, true) + 0.71; break
        case 0x0208: {
          const h = dv.getUint16(6, true), flags = d.length >= 16 ? dv.getUint32(12, true) : 0
          if (flags & 0x20) hiddenRow[r] = true
          if (flags & 0x40) rowH[r] = (h & 0x7fff) / 20
          break
        }
        case 0x005d: skipped++; break // an embedded object (picture, chart, control)
      }
    }
    // Trim to the used range, as for .xlsx.
    const used = (x?: XlsxCell) => !!x && (x.text.trim() !== '' || !!x.look?.bg || !!x.look?.border)
    let lastRow = grid.length - 1
    while (lastRow >= 0 && !(grid[lastRow] ?? []).some(used)) lastRow--
    let lastCol = -1
    for (let r = 0; r <= lastRow; r++) (grid[r] ?? []).forEach((x, c) => { if (used(x) && !hiddenCol[c]) lastCol = Math.max(lastCol, c) })
    const rows: XlsxCell[][] = []
    const heights: (number | undefined)[] = []
    for (let r = 0; r <= lastRow; r++) {
      if (hiddenRow[r]) continue
      heights.push(rowH[r])
      const row: XlsxCell[] = []
      for (let c = 0; c <= lastCol; c++) {
        const cell = hiddenCol[c] ? { text: '' } : grid[r]?.[c] ?? { text: '' }
        const cs = spans.get(`${r}:${c}`)
        row.push(cs && cs > 1 ? { ...cell, colspan: Math.min(cs, lastCol - c + 1) } : cell)
        if (cs && cs > 1) c += cs - 1
      }
      rows.push(row)
    }
    const widths = Array.from({ length: lastCol + 1 }, (_, c) => (hiddenCol[c] ? 0 : Math.round((colW[c] ?? defW) * 7 + 5) * 0.75))
    out.push({ name: sh.name, rows, truncated: truncated || undefined, widths, heights: heights.some((h) => h) ? heights : undefined, baseFont })
  }
  return { sheets: out, skipped }
}
