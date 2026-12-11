import { readCfb, CfbError } from './cfb'
import { familyOf } from '@/lib/flow/faces'
import type { Align, Block, Cell, FlowDoc, Inline, Para, Row, Style, Table } from '@/lib/flow/types'

// Word 97–2003 (.doc): text from the piece table, character and paragraph formatting from the
// FKPs and the stylesheet, lists, tables, page size, columns, headers and footers.
// Pictures and drawn objects are counted, not drawn.

export class DocError extends Error {
  constructor(message: string, readonly code: 'encrypted' | 'tooOld' | 'broken' = 'broken') { super(message) }
}

type Sprm = { op: number; arg: Uint8Array }
type Run = { start: number; end: number; sprms: Sprm[]; istd?: number }

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const i16 = (b: Uint8Array, o: number) => (u16(b, o) << 16) >> 16
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
const i32 = (b: Uint8Array, o: number) => u32(b, o) | 0
const utf16 = new TextDecoder('utf-16le')
const cp1252 = new TextDecoder('windows-1252')

/** A grpprl: sprm codes with their operands (size from the sprm's spra bits). */
function sprms(b: Uint8Array, o = 0, end = b.length): Sprm[] {
  const out: Sprm[] = []
  while (o + 2 <= end) {
    const op = u16(b, o)
    o += 2
    let n: number
    switch (op >> 13) {
      case 0: case 1: n = 1; break
      case 2: case 4: case 5: n = 2; break
      case 3: n = 4; break
      case 7: n = 3; break
      default: {
        if (op === 0xd608 || op === 0xd606) { n = u16(b, o) + 1; out.push({ op, arg: b.subarray(o + 2, o + 1 + n) }); o += 1 + n; continue }
        if (op === 0xc615) { const cb = b[o]; n = cb === 255 ? 1 + b[o + 1] * 4 + 1 + b[o + 1 + b[o + 1] * 4 + 1] * 3 : cb + 1; out.push({ op, arg: b.subarray(o + 1, o + n) }); o += n; continue }
        n = b[o] + 1
        out.push({ op, arg: b.subarray(o + 1, o + n) })
        o += n
        continue
      }
    }
    out.push({ op, arg: b.subarray(o, o + n) })
    o += n
  }
  return out
}

const ICO = ['', '#000000', '#0000ff', '#00ffff', '#00ff00', '#ff00ff', '#ff0000', '#ffff00', '#ffffff', '#000080', '#008080', '#008000', '#800080', '#800000', '#808000', '#808080', '#c0c0c0']

type Chp = Style & { hidden?: boolean; caps?: boolean; spec?: boolean; pic?: boolean }
type Pap = { align?: Align; left?: number; right?: number; first?: number; before?: number; after?: number; line?: number; lineExact?: number; inTable?: boolean; ttp?: boolean; ilfo?: number; ilvl?: number; keepNext?: boolean; pageBreakBefore?: boolean; widths?: number[]; depth?: number }

function applyChp(c: Chp, list: Sprm[], fonts: string[], base?: Chp): Chp {
  const o: Chp = { ...c }
  const toggle = (v: number, cur?: boolean, st?: boolean) => (v === 0 ? false : v === 1 ? true : v === 0x80 ? !!st : v === 0x81 ? !st : cur)
  for (const { op, arg } of list) {
    switch (op) {
      case 0x0835: o.bold = toggle(arg[0], o.bold, base?.bold); break
      case 0x0836: o.italic = toggle(arg[0], o.italic, base?.italic); break
      case 0x0837: o.strike = toggle(arg[0], o.strike, base?.strike); break
      case 0x083a: case 0x083b: o.caps = toggle(arg[0], o.caps, base?.caps); break
      case 0x083c: o.hidden = toggle(arg[0], o.hidden, base?.hidden); break
      case 0x2a3e: o.underline = arg[0] !== 0; break
      case 0x4a43: o.size = u16(arg, 0) / 2; break
      case 0x2a42: o.color = ICO[arg[0]] || undefined; break
      case 0x6870: o.color = arg[3] & 0xff ? undefined : '#' + [0, 1, 2].map((i) => arg[i].toString(16).padStart(2, '0')).join(''); break
      case 0x2a48: o.vert = arg[0] === 1 ? 'sup' : arg[0] === 2 ? 'sub' : undefined; break
      case 0x2a0c: o.highlight = ICO[arg[0]] || undefined; break
      case 0x4a4f: case 0x4a5e: { const f = fonts[u16(arg, 0)]; if (f) o.family = familyOf(f); break }
      case 0x0855: o.spec = arg[0] === 1; break
      case 0x6a03: o.pic = true; break
    }
  }
  if (o.color === '#000000') o.color = undefined
  return o
}

function applyPap(p: Pap, list: Sprm[]): Pap {
  const o: Pap = { ...p }
  for (const { op, arg } of list) {
    switch (op) {
      case 0x2403: case 0x2461: o.align = (['left', 'center', 'right', 'justify', 'justify'] as Align[])[arg[0]] ?? 'left'; break
      case 0x840f: case 0x845e: o.left = i16(arg, 0) / 20; break
      case 0x840e: case 0x845d: o.right = i16(arg, 0) / 20; break
      case 0x8411: case 0x8460: o.first = i16(arg, 0) / 20; break
      case 0xa413: o.before = u16(arg, 0) / 20; break
      case 0xa414: o.after = u16(arg, 0) / 20; break
      case 0x6412: { const dya = i16(arg, 0), mult = u16(arg, 2); if (mult) { o.line = dya / 240; o.lineExact = undefined } else { o.lineExact = Math.abs(dya) / 20; o.line = undefined } break }
      case 0x2416: o.inTable = arg[0] === 1; break
      case 0x2417: o.ttp = arg[0] === 1; break
      case 0x6649: o.depth = i32(arg, 0); if (o.depth > 0) o.inTable = true; break
      case 0x244c: if (arg[0]) { o.inTable = true; o.ttp = true } break
      case 0x460b: o.ilfo = u16(arg, 0); break
      case 0x260a: o.ilvl = arg[0]; break
      case 0x2405: o.keepNext = arg[0] === 1; break
      case 0x2407: o.pageBreakBefore = arg[0] === 1; break
      case 0xd608: {
        const n = arg[0]
        const xs = Array.from({ length: n + 1 }, (_, i) => i16(arg, 1 + i * 2))
        o.widths = xs.slice(1).map((x, i) => Math.max(0, (x - xs[i]) / 20))
        break
      }
    }
  }
  return o
}

export type DocResult = { flow: FlowDoc; skipped: number }

export function readDoc(bytes: Uint8Array): DocResult {
  let files: Map<string, Uint8Array>
  try { files = readCfb(bytes) } catch (e) { throw e instanceof CfbError ? new DocError(e.message) : e }
  const w = files.get('WordDocument')
  if (!w || u16(w, 0) !== 0xa5ec) throw new DocError('no WordDocument stream')
  if (u16(w, 2) < 0xc1) throw new DocError('Word 6/95 file', 'tooOld')
  const flags = u16(w, 0x0a)
  if (flags & 0x0100) throw new DocError('encrypted', 'encrypted')
  const table = files.get(flags & 0x0200 ? '1Table' : '0Table')
  if (!table) throw new DocError('no table stream')

  const csw = u16(w, 32)
  const lwAt = 34 + csw * 2 + 2
  const cslw = u16(w, 34 + csw * 2)
  const lw = (i: number) => i32(w, lwAt + i * 4)
  const ccpText = lw(3), ccpFtn = lw(4), ccpHdd = lw(5)
  const fcAt = lwAt + cslw * 4 + 2
  const fcLcb = (i: number) => ({ fc: u32(w, fcAt + i * 8), lcb: u32(w, fcAt + i * 8 + 4) })
  const tbl = (i: number) => { const { fc, lcb } = fcLcb(i); return lcb && fc + lcb <= table.length ? table.subarray(fc, fc + lcb) : undefined }

  // Piece table.
  const clx = tbl(33)
  if (!clx) throw new DocError('no piece table')
  let o = 0
  while (o < clx.length && clx[o] === 1) o += 3 + u16(clx, o + 1)
  if (clx[o] !== 2) throw new DocError('bad piece table')
  const plc = clx.subarray(o + 5, o + 5 + u32(clx, o + 1))
  const nPcd = (plc.length - 4) / 12
  const pieces = Array.from({ length: nPcd }, (_, i) => {
    const raw = u32(plc, (nPcd + 1) * 4 + i * 8 + 2)
    const compressed = (raw & 0x40000000) !== 0
    return { cp: u32(plc, i * 4), cpEnd: u32(plc, (i + 1) * 4), fc: compressed ? (raw & 0x3fffffff) / 2 : raw, compressed }
  })
  /** Characters of a CP range with the file offset (FC) of each. */
  const chars = (from: number, to: number) => {
    const text: string[] = []
    const fcs: number[] = []
    for (const p of pieces) {
      const a = Math.max(from, p.cp), b = Math.min(to, p.cpEnd)
      if (a >= b) continue
      const n = b - a
      const off = p.fc + (a - p.cp) * (p.compressed ? 1 : 2)
      const s = p.compressed ? cp1252.decode(w.subarray(off, off + n)) : utf16.decode(w.subarray(off, off + n * 2))
      for (let i = 0; i < s.length; i++) { text.push(s[i]); fcs.push(off + i * (p.compressed ? 1 : 2)) }
    }
    return { text, fcs }
  }

  // Font names (SttbfFfn).
  const fonts: string[] = []
  const ffn = tbl(15)
  if (ffn) {
    const n = u16(ffn, 0)
    let q = 4
    for (let i = 0; i < n && q < ffn.length; i++) {
      const cb = ffn[q]
      const name = utf16.decode(ffn.subarray(q + 1 + 39, q + 1 + cb)).split('\0')[0]
      fonts.push(name)
      q += cb + 1
    }
  }

  // Stylesheet: names and the formatting each style adds to its base.
  type Std = { name: string; type: number; base: number; papx: Sprm[]; chpx: Sprm[] }
  const stds: (Std | undefined)[] = []
  const stsh = tbl(1)
  if (stsh) {
    const cbStshi = u16(stsh, 0)
    const cstd = u16(stsh, 2), cbBase = u16(stsh, 4)
    let q = 2 + cbStshi
    for (let i = 0; i < cstd && q + 2 <= stsh.length; i++) {
      const cb = u16(stsh, q)
      const s = stsh.subarray(q + 2, q + 2 + cb)
      q += 2 + cb
      if (!cb) { stds.push(undefined); continue }
      const type = u16(s, 2) & 0xf, base = u16(s, 2) >> 4, cupx = u16(s, 4) & 0xf
      let p = cbBase
      const nameLen = u16(s, p)
      const name = utf16.decode(s.subarray(p + 2, p + 2 + nameLen * 2))
      p += 2 + nameLen * 2 + 2
      let papx: Sprm[] = [], chpx: Sprm[] = []
      for (let u = 0; u < cupx && p + 2 <= s.length; u++) {
        if (p % 2) p++
        const len = u16(s, p)
        const body = s.subarray(p + 2, p + 2 + len)
        if (type === 1 && u === 0) papx = sprms(body, 2)
        else if ((type === 1 && u === 1) || (type === 2 && u === 0)) chpx = sprms(body)
        p += 2 + len
      }
      stds.push({ name, type, base, papx, chpx })
    }
  }
  const styleCache = new Map<number, { chp: Chp; pap: Pap; name: string }>()
  const style = (istd: number, depth = 0): { chp: Chp; pap: Pap; name: string } => {
    const hit = styleCache.get(istd)
    if (hit) return hit
    const s = stds[istd]
    let r: { chp: Chp; pap: Pap; name: string } = { chp: { size: 10 }, pap: {}, name: '' }
    if (s && depth < 12) {
      const parent = s.base !== 0xfff && s.base !== istd ? style(s.base, depth + 1) : r
      r = { chp: applyChp(parent.chp, s.chpx, fonts, parent.chp), pap: applyPap(parent.pap, s.papx), name: s.name }
    }
    styleCache.set(istd, r)
    return r
  }

  // Formatting runs from the FKPs (by file offset).
  const fkpRuns = (plcIndex: number, papx: boolean): Run[] => {
    const plcf = tbl(plcIndex)
    if (!plcf) return []
    const n = (plcf.length - 4) / 8
    const runs: Run[] = []
    for (let i = 0; i < n; i++) {
      const page = u32(plcf, (n + 1) * 4 + i * 4) * 512
      const fkp = w.subarray(page, page + 512)
      if (fkp.length < 512) continue
      const crun = fkp[511]
      for (let k = 0; k < crun; k++) {
        const start = u32(fkp, k * 4), end = u32(fkp, (k + 1) * 4)
        const at = (crun + 1) * 4 + k * (papx ? 13 : 1)
        const off = fkp[at] * 2
        if (!off) { runs.push({ start, end, sprms: [], istd: papx ? 0 : undefined }); continue }
        if (papx) {
          let cb = fkp[off], q = off + 1
          if (cb === 0) { cb = fkp[q]; q++; cb *= 2 } else cb = cb * 2 - 1
          runs.push({ start, end, istd: u16(fkp, q), sprms: sprms(fkp, q + 2, q + cb) })
        } else {
          const cb = fkp[off]
          runs.push({ start, end, sprms: sprms(fkp, off + 1, off + 1 + cb) })
        }
      }
    }
    return runs.sort((a, b) => a.start - b.start)
  }
  const chpRuns = fkpRuns(12, false), papRuns = fkpRuns(13, true)
  const find = (runs: Run[], fc: number) => {
    let lo = 0, hi = runs.length - 1
    while (lo <= hi) {
      const m = (lo + hi) >> 1
      if (runs[m].end <= fc) lo = m + 1
      else if (runs[m].start > fc) hi = m - 1
      else return runs[m]
    }
  }

  // Lists: LSTs with their levels, and LFOs that point at them.
  type Lvl = { start: number; nfc: number; text: string; pap: Pap; chp: Sprm[] }
  const lsts = new Map<number, Lvl[]>()
  // The levels follow the LSTFs in the table stream, outside lcbPlfLst.
  const plfLst = fcLcb(73).lcb ? table.subarray(fcLcb(73).fc) : undefined
  if (plfLst) {
    const n = u16(plfLst, 0)
    const heads = Array.from({ length: n }, (_, i) => ({ lsid: i32(plfLst, 2 + i * 28), simple: (plfLst[2 + i * 28 + 26] & 1) === 1 }))
    let q = 2 + n * 28
    for (const h of heads) {
      const levels: Lvl[] = []
      for (let l = 0; l < (h.simple ? 1 : 9) && q + 28 <= plfLst.length; l++) {
        const start = i32(plfLst, q), nfc = plfLst[q + 4]
        const cbChp = plfLst[q + 24], cbPap = plfLst[q + 25]
        q += 28
        const pap = applyPap({}, sprms(plfLst, q, q + cbPap))
        q += cbPap
        const chp = sprms(plfLst, q, q + cbChp)
        q += cbChp
        const len = u16(plfLst, q)
        const text = utf16.decode(plfLst.subarray(q + 2, q + 2 + len * 2))
        q += 2 + len * 2
        levels.push({ start, nfc, text, pap, chp })
      }
      lsts.set(h.lsid, levels)
    }
  }
  const lfos: number[] = []
  const plfLfo = tbl(74)
  if (plfLfo) { const n = i32(plfLfo, 0); for (let i = 0; i < n && 4 + i * 16 + 4 <= plfLfo.length; i++) lfos.push(i32(plfLfo, 4 + i * 16)) }
  const counters = new Map<number, number[]>()
  const roman = (n: number) => { let s = ''; for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as [number, string][]) while (n >= v) { s += r; n -= v } return s }
  const letter = (n: number) => String.fromCharCode(97 + ((n - 1) % 26))
  const fmtNum = (n: number, nfc: number) => nfc === 1 ? roman(n).toUpperCase() : nfc === 2 ? roman(n) : nfc === 3 ? letter(n).toUpperCase() : nfc === 4 ? letter(n) : nfc === 22 ? String(n).padStart(2, '0') : String(n)
  const marker = (ilfo: number, ilvl: number) => {
    const lsid = lfos[ilfo - 1]
    const levels = lsid !== undefined ? lsts.get(lsid) : undefined
    const lvl = levels?.[Math.min(ilvl, (levels?.length ?? 1) - 1)]
    if (!levels || !lvl) return { text: '•', lvl }
    const c = counters.get(lsid) ?? []
    for (let i = 0; i < ilvl; i++) c[i] ??= (levels[i]?.start ?? 1)
    c[ilvl] = c[ilvl] === undefined ? lvl.start : c[ilvl] + 1
    c.length = ilvl + 1
    counters.set(lsid, c)
    if (lvl.nfc === 23) {
      const ch = lvl.text.codePointAt(0) ?? 0x2022
      return { text: ch >= 0xf000 || ch < 0x20 ? (ch === 0xf0a7 ? '▪' : ch === 0xf0d8 ? '➢' : '•') : String.fromCodePoint(ch), lvl }
    }
    if (lvl.nfc === 255) return { text: '', lvl }
    let text = ''
    for (const ch of lvl.text) { const k = ch.charCodeAt(0); text += k < 9 ? fmtNum(c[k] ?? levels[k]?.start ?? 1, levels[k]?.nfc ?? 0) : ch }
    return { text, lvl }
  }

  let skipped = 0

  /** Paragraphs of a CP range, as blocks (tables grouped). */
  const story = (from: number, to: number): Block[] => {
    const { text, fcs } = chars(from, to)
    const out: Block[] = []
    let rows: Row[] = []
    let cells: Cell[] = []
    let cellBlocks: Block[] = []
    let widths: number[] | undefined
    const flushTable = () => {
      if (!rows.length) return
      const t: Table = { kind: 'table', rows, borders: true, pad: [1.5, 5.4] }
      const ncol = Math.max(...rows.map((r) => r.cells.reduce((n, c) => n + (c.colspan ?? 1), 0)))
      if (widths && widths.length === ncol) t.widths = widths
      out.push(t)
      rows = []
      widths = undefined
    }
    const field: { instr: string; result: boolean; shown?: boolean }[] = []
    let i = 0
    while (i < text.length) {
      // One paragraph: up to \r or a cell mark.
      let j = i
      while (j < text.length && text[j] !== '\r' && text[j] !== '\x07') j++
      const end = Math.min(j, text.length - 1)
      const pRun = find(papRuns, fcs[end] ?? fcs[i])
      const st = style(pRun?.istd ?? 0)
      const pap = applyPap(st.pap, pRun?.sprms ?? [])
      const para: Para = {
        kind: 'para', tag: 'p', inlines: [], align: pap.align,
        indent: pap.left || undefined, right: pap.right || undefined, firstLine: pap.first || undefined,
        before: pap.before ?? 0, after: pap.after ?? 0, line: pap.line, lineExact: pap.lineExact, keepNext: pap.keepNext, pageBreakBefore: pap.pageBreakBefore,
      }
      if (pap.ilfo && !(pap.inTable && pap.ttp)) {
        const m = marker(pap.ilfo, pap.ilvl ?? 0)
        if (m.lvl) {
          const lp = m.lvl.pap
          if (para.indent === undefined && lp.left) para.indent = lp.left
          if (para.firstLine === undefined && lp.first) para.firstLine = lp.first
        }
        if (m.text) {
          if ((para.firstLine ?? 0) < 0) para.marker = m.text
          else para.inlines.push({ text: m.text + ' ', style: {} })
        }
      }
      const blocks: Block[] = []
      for (let k = i; k < j; k++) {
        const ch = text[k]
        const run = find(chpRuns, fcs[k])
        const chp = applyChp(st.chp, run?.sprms ?? [], fonts, st.chp)
        if (ch === '\x13') { field.push({ instr: '', result: false }); continue }
        if (ch === '\x14') { const f = field[field.length - 1]; if (f) f.result = true; continue }
        if (ch === '\x15') {
          const f = field.pop()
          if (f && !f.result) { const m = /^\s*(PAGE|NUMPAGES)\b/.exec(f.instr); if (m) para.inlines.push({ text: '', style: {}, field: m[1] === 'PAGE' ? 'page' : 'pages' }) }
          continue
        }
        const f = field[field.length - 1]
        if (f && !f.result) { f.instr += ch; continue }
        if (f && f.result && /^\s*(PAGE|NUMPAGES)\b/.test(f.instr)) {
          if (!f.shown) para.inlines.push({ text: '', style: {}, field: /^\s*PAGE\b/.test(f.instr) ? 'page' : 'pages' })
          f.shown = true
          continue
        }
        if (chp.hidden) continue
        if (chp.spec && (ch === '\x01' || ch === '\x08')) { skipped++; continue }
        let t = ch
        if (ch === '\x0b') t = '\n'
        else if (ch === '\x0c') { blocks.push({ ...para, inlines: para.inlines.splice(0) }, { kind: 'pagebreak' }); continue }
        else if (ch === '\x0e') { blocks.push({ ...para, inlines: para.inlines.splice(0) }, { kind: 'columnbreak' }); continue }
        else if (ch === '\x1e') t = '-'
        else if (ch === '\x1f' || ch === '\x01' || ch === '\x08' || ch === '\x02' || ch === '\x05') continue
        else if (ch === '\t') t = '\t'
        else if (ch < ' ') continue
        if (chp.caps) t = t.toUpperCase()
        const s: Style = { bold: chp.bold || undefined, italic: chp.italic || undefined, underline: chp.underline || undefined, strike: chp.strike || undefined, size: chp.size, color: chp.color, highlight: chp.highlight, vert: chp.vert, family: chp.family }
        const last = para.inlines[para.inlines.length - 1] as Inline | undefined
        if (last && !last.field && JSON.stringify(last.style) === JSON.stringify(s)) last.text += t
        else para.inlines.push({ text: t, style: s })
      }
      if (!para.inlines.length) para.inlines.push({ text: '', style: { size: st.chp.size } })
      blocks.push(para)
      const isCellEnd = text[j] === '\x07'
      if (pap.inTable || isCellEnd) {
        if (pap.ttp) {
          // Row end: its paragraph holds the column widths.
          if (pap.widths) widths = pap.widths
          rows.push({ cells })
          cells = []
          cellBlocks = []
        } else {
          cellBlocks.push(...blocks)
          if (isCellEnd) { cells.push({ blocks: cellBlocks }); cellBlocks = [] }
        }
      } else {
        flushTable()
        out.push(...blocks)
      }
      i = j + 1
    }
    if (cells.length) rows.push({ cells })
    flushTable()
    return out
  }

  // Sections: page setup, columns and how each starts (new page or continuous).
  type Sec = { cp: number; page: NonNullable<FlowDoc['page']>; cols: number; gap: number; bkc: number }
  const secs: Sec[] = []
  const sed = tbl(6)
  if (sed && sed.length >= 16) {
    const n = (sed.length - 4) / 16
    for (let k = 0; k < n; k++) {
      const fcSepx = i32(sed, (n + 1) * 4 + k * 12 + 2)
      const sec: Sec = { cp: u32(sed, k * 4), page: { width: 612, height: 792, margin: 72, top: 72, bottom: 72, left: 90, right: 90 }, cols: 1, gap: 36, bkc: 2 }
      if (fcSepx > 0 && fcSepx + 2 < w.length) {
        const cb = u16(w, fcSepx)
        for (const { op, arg } of sprms(w, fcSepx + 2, fcSepx + 2 + cb)) {
          const pg = sec.page
          if (op === 0xb01f) pg.width = u16(arg, 0) / 20
          else if (op === 0xb020) pg.height = u16(arg, 0) / 20
          else if (op === 0xb021) pg.left = u16(arg, 0) / 20
          else if (op === 0xb022) pg.right = u16(arg, 0) / 20
          else if (op === 0x9023) pg.top = Math.abs(i16(arg, 0)) / 20
          else if (op === 0x9024) pg.bottom = Math.abs(i16(arg, 0)) / 20
          else if (op === 0xb017) pg.header = u16(arg, 0) / 20
          else if (op === 0xb018) pg.footer = u16(arg, 0) / 20
          else if (op === 0x500b) sec.cols = u16(arg, 0) + 1
          else if (op === 0x900c) sec.gap = u16(arg, 0) / 20
          else if (op === 0x3009) sec.bkc = arg[0]
        }
      }
      secs.push(sec)
    }
  }
  const blocks: Block[] = []
  if (!secs.length) blocks.push(...story(0, ccpText))
  secs.forEach((sec, k) => {
    const from = sec.cp, to = Math.min(ccpText, secs[k + 1]?.cp ?? ccpText)
    if (from >= to) return
    if (k) {
      if (sec.bkc !== 0) blocks.push({ kind: 'pagebreak' })
      if (sec.cols !== secs[k - 1].cols || (sec.bkc !== 0 && sec.cols > 1)) blocks.push({ kind: 'columns', count: sec.cols, gap: sec.gap })
    }
    blocks.push(...story(from, to))
  })
  const flow: FlowDoc = { blocks, size: style(0).chp.size ?? 10, family: style(0).chp.family }
  if (secs[0]) {
    flow.page = secs[0].page
    if (secs[0].cols > 1) flow.columns = { count: secs[0].cols, gap: secs[0].gap }
  }
  // Headers and footers of the first section (odd = default).
  const hdd = tbl(11)
  if (hdd && ccpHdd > 0) {
    const n = (hdd.length / 4) - 1
    const cpAt = (k: number) => (k <= n ? u32(hdd, k * 4) : 0)
    const base = ccpText + ccpFtn
    const part = (k: number) => {
      if (6 + k + 1 > n) return undefined
      const a = cpAt(6 + k), b = cpAt(6 + k + 1)
      if (b <= a) return undefined
      const bl = story(base + a, base + b).filter((x) => x.kind !== 'para' || x.inlines.some((i) => i.text.trim() || i.field))
      return bl.length ? bl : undefined
    }
    flow.header = part(1)
    flow.footer = part(3)
  }
  return { flow, skipped }
}
