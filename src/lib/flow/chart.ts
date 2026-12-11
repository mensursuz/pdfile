import { rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import type { Chart, ChartGroup } from './types'

// Charts drawn with PDF vector graphics: bar/column, line, area, pie/doughnut and scatter,
// with title, axes, grid lines and a legend. Coordinates: (x, top) is the chart's top-left corner.

const hex = (h: string | undefined, fallback = '#4472c4') => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h ?? '') ?? /^#?([0-9a-f]{6})$/i.exec(fallback)!
  return rgb(parseInt(m[1].slice(0, 2), 16) / 255, parseInt(m[1].slice(2, 4), 16) / 255, parseInt(m[1].slice(4, 6), 16) / 255)
}
const TEXT = rgb(0.25, 0.25, 0.25)
const GRID = rgb(0.85, 0.85, 0.85)
const AXIS = rgb(0.6, 0.6, 0.6)

/** Round axis steps: 1, 2, 2.5, 5 × 10ⁿ. */
function niceScale(min: number, max: number, ticks = 5) {
  if (min === max) { if (max === 0) max = 1; else if (max > 0) min = 0; else max = 0 }
  const raw = (max - min) / ticks
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? 10 * mag
  return { lo: Math.floor(min / step) * step, hi: Math.ceil(max / step) * step, step }
}
const fmt = (v: number, percent = false) => {
  if (percent) return `${Math.round(v * 100)}%`
  const a = Math.abs(v)
  if (a >= 1e9) return `${+(v / 1e9).toFixed(1)}B`
  if (a >= 1e6) return `${+(v / 1e6).toFixed(1)}M`
  if (a >= 1e4) return `${+(v / 1e3).toFixed(1)}K`
  return String(+v.toFixed(a < 1 && a > 0 ? 3 : 2))
}

function fit(font: PDFFont, s: string, size: number, w: number) {
  if (font.widthOfTextAtSize(s, size) <= w) return s
  while (s.length > 1 && font.widthOfTextAtSize(s + '…', size) > w) s = s.slice(0, -1)
  return s + '…'
}

/** Pie slice / doughnut ring as a polygon (angles in radians, clockwise from 12 o'clock). */
function arc(cx: number, cy: number, r: number, r0: number, a0: number, a1: number) {
  const pts: [number, number][] = []
  const steps = Math.max(2, Math.ceil(((a1 - a0) / (Math.PI * 2)) * 72))
  for (let i = 0; i <= steps; i++) { const a = a0 + ((a1 - a0) * i) / steps; pts.push([cx + r * Math.sin(a), cy + r * Math.cos(a)]) }
  if (r0 > 0) for (let i = steps; i >= 0; i--) { const a = a0 + ((a1 - a0) * i) / steps; pts.push([cx + r0 * Math.sin(a), cy + r0 * Math.cos(a)]) }
  else pts.push([cx, cy])
  return pts
}
/** Draw a polygon given in page coordinates (drawSvgPath flips y around its origin). */
function polygon(page: PDFPage, pts: [number, number][], fill: ReturnType<typeof rgb>, opts: { opacity?: number; border?: ReturnType<typeof rgb>; bw?: number } = {}) {
  if (pts.length < 3) return
  const d = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(2)} ${(-py).toFixed(2)}`).join(' ') + ' Z'
  page.drawSvgPath(d, { x: 0, y: 0, color: fill, opacity: opts.opacity, borderColor: opts.border, borderWidth: opts.bw ?? (opts.border ? 0.75 : 0) })
}

type Fonts = { regular: PDFFont; bold: PDFFont }

export function drawChart(page: PDFPage, chart: Chart, x: number, top: number, w: number, h: number, fonts: Fonts, frame = true) {
  const fs = Math.max(5.5, Math.min(9, Math.min(w, h) / 30))
  const { regular, bold } = fonts
  if (frame) page.drawRectangle({ x, y: top - h, width: w, height: h, color: rgb(1, 1, 1), borderColor: GRID, borderWidth: 0.5 })
  let plotTop = top - 6, plotBottom = top - h + 6, plotLeft = x + 6, plotRight = x + w - 6

  if (chart.title) {
    const ts = fs * 1.35
    const t = fit(bold, chart.title, ts, w - 12)
    page.drawText(t, { x: x + (w - bold.widthOfTextAtSize(t, ts)) / 2, y: plotTop - ts, size: ts, font: bold, color: TEXT })
    plotTop -= ts * 1.6
  }

  // Legend entries: categories for pie charts, series otherwise.
  const pie = chart.groups.find((g) => g.type === 'pie' || g.type === 'doughnut')
  const entries = pie
    ? chart.categories.map((c, i) => ({ name: c, color: pie.series[0].colors?.[i] ?? pie.series[0].color }))
    : chart.groups.flatMap((g) => g.series.map((s) => ({ name: s.name, color: s.color })))
  if (chart.legend && entries.length) {
    const sw = fs * 0.8
    if (chart.legend === 'r' || chart.legend === 'l') {
      const lw = Math.min(w * 0.3, Math.max(...entries.map((e) => regular.widthOfTextAtSize(e.name, fs))) + sw + 10)
      const lx = chart.legend === 'r' ? plotRight - lw : plotLeft
      const shown = entries.slice(0, Math.floor((plotTop - plotBottom) / (fs * 1.5)))
      let ly = (plotTop + plotBottom) / 2 + (shown.length * fs * 1.5) / 2
      for (const e of shown) {
        ly -= fs * 1.5
        page.drawRectangle({ x: lx, y: ly, width: sw, height: sw, color: hex(e.color) })
        page.drawText(fit(regular, e.name, fs, lw - sw - 6), { x: lx + sw + 4, y: ly, size: fs, font: regular, color: TEXT })
      }
      if (chart.legend === 'r') plotRight -= lw + 6; else plotLeft += lw + 6
    } else {
      const widths = entries.map((e) => sw + 4 + regular.widthOfTextAtSize(e.name, fs) + 10)
      const rows: number[][] = [[]]
      let used = 0
      widths.forEach((ew, i) => { if (used + ew > w - 12 && rows[rows.length - 1].length) { rows.push([]); used = 0 } rows[rows.length - 1].push(i); used += ew })
      const lh = fs * 1.5
      let ly = chart.legend === 't' ? plotTop - lh : plotBottom + (rows.length - 1) * lh
      for (const row of rows.slice(0, 3)) {
        let lx = x + (w - row.reduce((a, i) => a + widths[i], 0)) / 2
        for (const i of row) {
          page.drawRectangle({ x: lx, y: ly, width: sw, height: sw, color: hex(entries[i].color) })
          page.drawText(fit(regular, entries[i].name, fs, w - 24), { x: lx + sw + 4, y: ly, size: fs, font: regular, color: TEXT })
          lx += widths[i]
        }
        ly -= lh
      }
      const lhAll = Math.min(rows.length, 3) * lh + 4
      if (chart.legend === 't') plotTop -= lhAll; else plotBottom += lhAll
    }
  }

  if (pie) { drawPie(page, chart, pie, plotLeft, plotTop, plotRight, plotBottom, regular, fs); return }

  const axisGroups = chart.groups.filter((g) => g.type !== 'pie' && g.type !== 'doughnut')
  const horizontal = axisGroups.some((g) => g.horizontal)
  const scatter = axisGroups.every((g) => g.type === 'scatter')
  const percent = axisGroups.some((g) => g.stacked === 'percent')
  const n = chart.categories.length

  // Value range over every group, stacked groups summed per category.
  let vmin = Infinity, vmax = -Infinity
  const stackTotals = (g: ChartGroup) => Array.from({ length: n }, (_, i) => g.series.reduce((a, s) => a + Math.abs(s.values[i] ?? 0), 0))
  for (const g of axisGroups) {
    if (g.stacked) {
      const tot = stackTotals(g)
      for (let i = 0; i < n; i++) {
        let pos = 0, neg = 0
        for (const s of g.series) { const v = s.values[i] ?? 0; if (v >= 0) pos += v; else neg += v }
        if (g.stacked === 'percent') { pos = tot[i] ? pos / tot[i] : 0; neg = tot[i] ? neg / tot[i] : 0 }
        vmax = Math.max(vmax, pos); vmin = Math.min(vmin, neg)
      }
    } else for (const s of g.series) for (const v of s.values) if (v != null) { vmax = Math.max(vmax, v); vmin = Math.min(vmin, v) }
  }
  if (!Number.isFinite(vmin)) { vmin = 0; vmax = 1 }
  if (axisGroups.some((g) => g.type === 'bar' || g.type === 'area')) { vmin = Math.min(0, vmin); vmax = Math.max(0, vmax) }
  const vs = niceScale(vmin, vmax)
  if (percent) vs.hi = Math.min(vs.hi, 1)

  // Scatter x range.
  let xs = { lo: 0, hi: 1, step: 1 }
  if (scatter) {
    const all = axisGroups.flatMap((g) => g.series.flatMap((s) => (s.x?.length ? s.x : s.values.map((_, i) => i + 1)))).filter((v): v is number => v != null)
    xs = niceScale(Math.min(...all), Math.max(...all))
  }

  // Axis label room.
  const valueLabels: string[] = []
  for (let v = vs.lo; v <= vs.hi + vs.step / 2; v += vs.step) valueLabels.push(fmt(v, percent))
  const valueLabelW = Math.max(...valueLabels.map((l) => regular.widthOfTextAtSize(l, fs))) + 4
  const catLabels = scatter ? [] : chart.categories
  let catW = 0
  if (horizontal) {
    catW = Math.min((plotRight - plotLeft) * 0.3, Math.max(0, ...catLabels.map((l) => regular.widthOfTextAtSize(l, fs))) + 4)
    plotLeft += catW
    plotBottom += fs * 1.6
  } else {
    plotLeft += valueLabelW
    plotBottom += fs * 1.6
  }
  plotRight -= 4
  if (plotRight - plotLeft < 20 || plotTop - plotBottom < 20) return
  const pw = plotRight - plotLeft, ph = plotTop - plotBottom

  // Value axis position (along y for columns, along x for horizontal bars).
  const vpos = (v: number) => (v - vs.lo) / (vs.hi - vs.lo || 1)
  // Grid lines and value labels.
  valueLabels.forEach((label, i) => {
    const t = vpos(vs.lo + i * vs.step)
    if (t > 1.0001) return
    if (horizontal) {
      const gx = plotLeft + t * pw
      page.drawLine({ start: { x: gx, y: plotBottom }, end: { x: gx, y: plotTop }, thickness: 0.4, color: GRID })
      page.drawText(label, { x: gx - regular.widthOfTextAtSize(label, fs) / 2, y: plotBottom - fs * 1.3, size: fs, font: regular, color: TEXT })
    } else {
      const gy = plotBottom + t * ph
      page.drawLine({ start: { x: plotLeft, y: gy }, end: { x: plotRight, y: gy }, thickness: 0.4, color: GRID })
      page.drawText(label, { x: plotLeft - 3 - regular.widthOfTextAtSize(label, fs), y: gy - fs * 0.35, size: fs, font: regular, color: TEXT })
    }
  })

  // Category axis.
  const slot = (horizontal ? ph : pw) / Math.max(1, n)
  if (scatter) {
    for (let v = xs.lo; v <= xs.hi + xs.step / 2; v += xs.step) {
      const gx = plotLeft + ((v - xs.lo) / (xs.hi - xs.lo || 1)) * pw
      const l = fmt(v)
      page.drawLine({ start: { x: gx, y: plotBottom }, end: { x: gx, y: plotTop }, thickness: 0.4, color: GRID })
      page.drawText(l, { x: gx - regular.widthOfTextAtSize(l, fs) / 2, y: plotBottom - fs * 1.3, size: fs, font: regular, color: TEXT })
    }
  } else {
    const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor((horizontal ? ph : pw) / (horizontal ? fs * 1.3 : fs * 4)))))
    catLabels.forEach((c, i) => {
      if (i % every) return
      if (horizontal) {
        const cy = plotBottom + (i + 0.5) * slot
        const l = fit(regular, c, fs, catW)
        page.drawText(l, { x: plotLeft - 3 - regular.widthOfTextAtSize(l, fs), y: cy - fs * 0.35, size: fs, font: regular, color: TEXT })
      } else {
        const cx = plotLeft + (i + 0.5) * slot
        const l = fit(regular, c, fs, slot * every - 2)
        page.drawText(l, { x: cx - regular.widthOfTextAtSize(l, fs) / 2, y: plotBottom - fs * 1.3, size: fs, font: regular, color: TEXT })
      }
    })
  }
  // Zero line.
  const zero = vpos(Math.max(vs.lo, Math.min(vs.hi, 0)))
  if (horizontal) page.drawLine({ start: { x: plotLeft + zero * pw, y: plotBottom }, end: { x: plotLeft + zero * pw, y: plotTop }, thickness: 0.75, color: AXIS })
  else page.drawLine({ start: { x: plotLeft, y: plotBottom + zero * ph }, end: { x: plotRight, y: plotBottom + zero * ph }, thickness: 0.75, color: AXIS })

  // A value's point: along the category slot and the value axis.
  const at = (i: number, v: number): [number, number] => horizontal
    ? [plotLeft + vpos(v) * pw, plotBottom + (i + 0.5) * slot]
    : [plotLeft + (i + 0.5) * slot, plotBottom + vpos(v) * ph]

  for (const g of axisGroups) {
    if (g.type === 'bar') {
      const k = g.stacked ? 1 : g.series.length
      const groupW = slot * 0.7
      const bw = groupW / k
      const tot = g.stacked === 'percent' ? stackTotals(g) : undefined
      for (let i = 0; i < n; i++) {
        let pos = 0, neg = 0
        g.series.forEach((s, si) => {
          let v = s.values[i]
          if (v == null) return
          if (tot) v = tot[i] ? v / tot[i] : 0
          let a: number, b: number
          if (g.stacked) { if (v >= 0) { a = pos; b = pos += v } else { a = neg; b = neg += v } } else { a = 0; b = v }
          const off = -groupW / 2 + (g.stacked ? 0 : si * bw)
          const p0 = vpos(Math.max(vs.lo, Math.min(vs.hi, a))), p1 = vpos(Math.max(vs.lo, Math.min(vs.hi, b)))
          const color = hex(s.colors?.[i] ?? s.color)
          if (horizontal) {
            const cy = plotBottom + (i + 0.5) * slot
            page.drawRectangle({ x: plotLeft + Math.min(p0, p1) * pw, y: cy + off + bw * 0.04, width: Math.abs(p1 - p0) * pw, height: bw * 0.92, color })
          } else {
            const cx = plotLeft + (i + 0.5) * slot
            page.drawRectangle({ x: cx + off + bw * 0.04, y: plotBottom + Math.min(p0, p1) * ph, width: bw * 0.92, height: Math.abs(p1 - p0) * ph, color })
          }
        })
      }
    } else if (g.type === 'line' || g.type === 'area') {
      const base = new Array<number>(n).fill(0)
      const tot = g.stacked === 'percent' ? stackTotals(g) : undefined
      for (const s of g.series) {
        const pts: ([number, number] | null)[] = []
        const lower: [number, number][] = []
        for (let i = 0; i < n; i++) {
          let v = s.values[i]
          if (v == null) { pts.push(null); continue }
          if (tot) v = tot[i] ? v / tot[i] : 0
          const b = g.stacked ? base[i] : 0
          if (g.stacked) base[i] += v
          pts.push(at(i, b + v))
          lower.push(at(i, g.type === 'area' ? (g.stacked ? b : Math.max(vs.lo, 0)) : b))
        }
        const color = hex(s.color)
        if (g.type === 'area') {
          const upper = pts.filter((p): p is [number, number] => !!p)
          polygon(page, [...upper, ...lower.reverse()], color, { opacity: g.stacked ? 1 : 0.75 })
        } else {
          for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1], b = pts[i]
            if (a && b) page.drawLine({ start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness: 1.75, color })
          }
          if (n <= 40) for (const p of pts) if (p) page.drawCircle({ x: p[0], y: p[1], size: 1.8, color })
        }
      }
    } else if (g.type === 'scatter') {
      for (const s of g.series) {
        const color = hex(s.color)
        const pts = s.values.map((v, i) => {
          const xv = s.x?.length ? s.x[i] : i + 1
          if (v == null || xv == null) return null
          return [plotLeft + ((xv - xs.lo) / (xs.hi - xs.lo || 1)) * pw, plotBottom + vpos(v) * ph] as [number, number]
        })
        if (g.lines) for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; if (a && b) page.drawLine({ start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness: 1.5, color }) }
        for (const p of pts) if (p) page.drawCircle({ x: p[0], y: p[1], size: 2.2, color })
      }
    }

  }
  // Axis frame lines.
  page.drawLine({ start: { x: plotLeft, y: plotBottom }, end: { x: plotLeft, y: plotTop }, thickness: 0.5, color: AXIS })
}

function drawPie(page: PDFPage, chart: Chart, g: ChartGroup, l: number, t: number, r: number, b: number, font: PDFFont, fs: number) {
  const s = g.series[0]
  const vals = s.values.map((v) => Math.max(0, v ?? 0))
  const total = vals.reduce((a, v) => a + v, 0)
  if (!total) return
  const rad = Math.max(4, Math.min(r - l, t - b) / 2 - 4)
  const cx = (l + r) / 2, cy = (t + b) / 2
  const hole = g.type === 'doughnut' ? rad * 0.5 : 0
  let a = 0
  vals.forEach((v, i) => {
    if (!v) return
    const a1 = a + (v / total) * Math.PI * 2
    polygon(page, arc(cx, cy, rad, hole, a, a1), hex(s.colors?.[i] ?? s.color), { border: rgb(1, 1, 1), bw: 0.75 })
    // Percent labels inside large slices.
    if (chart.percentLabels && v / total > 0.04) {
      const mid = (a + a1) / 2, lr = hole ? (rad + hole) / 2 : rad * 0.62
      const label = `${Math.round((v / total) * 100)}%`
      page.drawText(label, { x: cx + lr * Math.sin(mid) - font.widthOfTextAtSize(label, fs) / 2, y: cy + lr * Math.cos(mid) - fs * 0.35, size: fs, font, color: rgb(1, 1, 1) })
    }
    a = a1
  })
}
