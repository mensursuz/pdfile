// PowerPoint preset shapes as SVG paths in the shape's own box (origin top-left, y down, pt).
// Adjust values are in 1/100000 as in DrawingML; missing ones take the Office defaults.

type Adj = Record<string, number>
const K = 0.5523 // cubic Bézier circle constant

const poly = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${r(x)} ${r(y)}`).join(' ') + ' Z'
const r = (n: number) => +n.toFixed(2)

function ellipse(w: number, h: number, x0 = 0, y0 = 0) {
  const rx = w / 2, ry = h / 2, cx = x0 + rx, cy = y0 + ry
  return `M${r(cx - rx)} ${r(cy)} C${r(cx - rx)} ${r(cy - ry * K)} ${r(cx - rx * K)} ${r(cy - ry)} ${r(cx)} ${r(cy - ry)} ` +
    `C${r(cx + rx * K)} ${r(cy - ry)} ${r(cx + rx)} ${r(cy - ry * K)} ${r(cx + rx)} ${r(cy)} ` +
    `C${r(cx + rx)} ${r(cy + ry * K)} ${r(cx + rx * K)} ${r(cy + ry)} ${r(cx)} ${r(cy + ry)} ` +
    `C${r(cx - rx * K)} ${r(cy + ry)} ${r(cx - rx)} ${r(cy + ry * K)} ${r(cx - rx)} ${r(cy)} Z`
}
function rounded(w: number, h: number, rad: [number, number, number, number]) {
  const [tl, tr, br, bl] = rad
  return `M${r(tl)} 0 H${r(w - tr)} Q${r(w)} 0 ${r(w)} ${r(tr)} V${r(h - br)} Q${r(w)} ${r(h)} ${r(w - br)} ${r(h)} H${r(bl)} Q0 ${r(h)} 0 ${r(h - bl)} V${r(tl)} Q0 0 ${r(tl)} 0 Z`
}
function regular(n: number, w: number, h: number, rot = -Math.PI / 2) {
  const pts: [number, number][] = []
  for (let i = 0; i < n; i++) { const a = rot + (i * 2 * Math.PI) / n; pts.push([w / 2 + (w / 2) * Math.cos(a), h / 2 + (h / 2) * Math.sin(a)]) }
  return poly(pts)
}
function star(n: number, w: number, h: number, inner: number) {
  const pts: [number, number][] = []
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n, k = i % 2 ? inner : 1
    pts.push([w / 2 + (w / 2) * k * Math.cos(a), h / 2 + (h / 2) * k * Math.sin(a)])
  }
  return poly(pts)
}

/** The outline of a preset shape, or undefined for one that is drawn as a rectangle. */
export function presetPath(prst: string, w: number, h: number, adj: Adj = {}): string | undefined {
  const ss = Math.min(w, h)
  const a = (name: string, def: number) => (adj[name] ?? def) / 100000
  switch (prst) {
    case 'rect': case 'flowChartProcess': case 'foldedCorner': case 'frame': case 'wedgeRectCallout': return
    case 'ellipse': case 'flowChartConnector': case 'cloud': case 'cloudCallout': case 'wedgeEllipseCallout': return ellipse(w, h)
    case 'roundRect': case 'flowChartAlternateProcess': case 'wedgeRoundRectCallout': { const k = Math.min(a('adj', 16667) * ss, ss / 2); return rounded(w, h, [k, k, k, k]) }
    case 'flowChartTerminator': { const k = Math.min(h / 2, w / 2); return rounded(w, h, [k, k, k, k]) }
    case 'round1Rect': { const k = a('adj', 16667) * ss; return rounded(w, h, [0, k, 0, 0]) }
    case 'round2SameRect': { const k = a('adj1', 16667) * ss; return rounded(w, h, [k, k, 0, 0]) }
    case 'round2DiagRect': { const k = a('adj1', 16667) * ss; return rounded(w, h, [k, 0, k, 0]) }
    case 'snip1Rect': { const k = a('adj', 16667) * ss; return poly([[0, 0], [w - k, 0], [w, k], [w, h], [0, h]]) }
    case 'snip2SameRect': { const k = a('adj1', 16667) * ss; return poly([[k, 0], [w - k, 0], [w, k], [w, h], [0, h], [0, k]]) }
    case 'triangle': case 'flowChartExtract': { const x = a('adj', 50000) * w; return poly([[x, 0], [w, h], [0, h]]) }
    case 'flowChartMerge': return poly([[0, 0], [w, 0], [w / 2, h]])
    case 'rtTriangle': return poly([[0, 0], [w, h], [0, h]])
    case 'diamond': case 'flowChartDecision': return poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]])
    case 'parallelogram': case 'flowChartInputOutput': { const k = Math.min(a('adj', 25000) * ss, w); return poly([[k, 0], [w, 0], [w - k, h], [0, h]]) }
    case 'trapezoid': { const k = Math.min(a('adj', 25000) * ss, w / 2); return poly([[k, 0], [w - k, 0], [w, h], [0, h]]) }
    case 'pentagon': return poly([[w / 2, 0], [w, h * 0.38], [w * 0.81, h], [w * 0.19, h], [0, h * 0.38]])
    case 'hexagon': { const k = a('adj', 25000) * ss; return poly([[k, 0], [w - k, 0], [w, h / 2], [w - k, h], [k, h], [0, h / 2]]) }
    case 'heptagon': return regular(7, w, h)
    case 'octagon': { const k = a('adj', 29289) * ss; return poly([[k, 0], [w - k, 0], [w, k], [w, h - k], [w - k, h], [k, h], [0, h - k], [0, k]]) }
    case 'decagon': return regular(10, w, h)
    case 'dodecagon': return regular(12, w, h)
    case 'homePlate': case 'flowChartOffpageConnector': { const k = Math.min(a('adj', 50000) * ss, w); return poly([[0, 0], [w - k, 0], [w, h / 2], [w - k, h], [0, h]]) }
    case 'chevron': { const k = Math.min(a('adj', 50000) * ss, w); return poly([[0, 0], [w - k, 0], [w, h / 2], [w - k, h], [0, h], [k, h / 2]]) }
    case 'rightArrow': { const t = a('adj1', 50000) * h, hd = Math.min(a('adj2', 50000) * ss, w); return poly([[0, (h - t) / 2], [w - hd, (h - t) / 2], [w - hd, 0], [w, h / 2], [w - hd, h], [w - hd, (h + t) / 2], [0, (h + t) / 2]]) }
    case 'leftArrow': { const t = a('adj1', 50000) * h, hd = Math.min(a('adj2', 50000) * ss, w); return poly([[w, (h - t) / 2], [hd, (h - t) / 2], [hd, 0], [0, h / 2], [hd, h], [hd, (h + t) / 2], [w, (h + t) / 2]]) }
    case 'upArrow': { const t = a('adj1', 50000) * w, hd = Math.min(a('adj2', 50000) * ss, h); return poly([[(w - t) / 2, h], [(w - t) / 2, hd], [0, hd], [w / 2, 0], [w, hd], [(w + t) / 2, hd], [(w + t) / 2, h]]) }
    case 'downArrow': { const t = a('adj1', 50000) * w, hd = Math.min(a('adj2', 50000) * ss, h); return poly([[(w - t) / 2, 0], [(w - t) / 2, h - hd], [0, h - hd], [w / 2, h], [w, h - hd], [(w + t) / 2, h - hd], [(w + t) / 2, 0]]) }
    case 'leftRightArrow': { const t = a('adj1', 50000) * h, hd = Math.min(a('adj2', 50000) * ss, w / 2); return poly([[0, h / 2], [hd, 0], [hd, (h - t) / 2], [w - hd, (h - t) / 2], [w - hd, 0], [w, h / 2], [w - hd, h], [w - hd, (h + t) / 2], [hd, (h + t) / 2], [hd, h]]) }
    case 'upDownArrow': { const t = a('adj1', 50000) * w, hd = Math.min(a('adj2', 50000) * ss, h / 2); return poly([[w / 2, 0], [w, hd], [(w + t) / 2, hd], [(w + t) / 2, h - hd], [w, h - hd], [w / 2, h], [0, h - hd], [(w - t) / 2, h - hd], [(w - t) / 2, hd], [0, hd]]) }
    case 'notchedRightArrow': { const t = a('adj1', 50000) * h, hd = Math.min(a('adj2', 50000) * ss, w), n = (hd * t) / h / 2; return poly([[0, (h - t) / 2], [w - hd, (h - t) / 2], [w - hd, 0], [w, h / 2], [w - hd, h], [w - hd, (h + t) / 2], [0, (h + t) / 2], [n, h / 2]]) }
    case 'plus': case 'mathPlus': { const k = a('adj', 25000) * ss; return poly([[k, 0], [w - k, 0], [w - k, k], [w, k], [w, h - k], [w - k, h - k], [w - k, h], [k, h], [k, h - k], [0, h - k], [0, k], [k, k]].map(([x, y]) => [x, y] as [number, number])) }
    case 'star4': return star(4, w, h, a('adj', 12500) * 2)
    case 'star5': return star(5, w, h, 0.382)
    case 'star6': return star(6, w, h, 0.577)
    case 'star8': return star(8, w, h, 0.75)
    case 'star10': case 'star12': case 'star16': case 'star24': case 'star32': return star(Number(prst.slice(4)), w, h, 0.8)
    case 'donut': { const k = a('adj', 25000) * ss; return ellipse(w, h) + ' ' + ellipse(w - 2 * k, h - 2 * k, k, k) }
    case 'heart': return `M${r(w / 2)} ${r(h / 4)} C${r(w / 2)} 0 0 0 0 ${r(h / 3)} C0 ${r(h * 0.6)} ${r(w / 2)} ${r(h * 0.85)} ${r(w / 2)} ${r(h)} C${r(w / 2)} ${r(h * 0.85)} ${r(w)} ${r(h * 0.6)} ${r(w)} ${r(h / 3)} C${r(w)} 0 ${r(w / 2)} 0 ${r(w / 2)} ${r(h / 4)} Z`
    case 'can': case 'flowChartMagneticDisk': { const e = Math.min(a('adj', 25000) * ss, h / 2) / 2; return `M0 ${r(e)} C0 ${r(e - e * 1.33)} ${r(w)} ${r(e - e * 1.33)} ${r(w)} ${r(e)} V${r(h - e)} C${r(w)} ${r(h + e * 0.33)} 0 ${r(h + e * 0.33)} 0 ${r(h - e)} Z` }
    case 'flowChartDocument': return `M0 0 H${r(w)} V${r(h * 0.83)} C${r(w * 0.7)} ${r(h * 0.7)} ${r(w * 0.3)} ${r(h * 1.05)} 0 ${r(h * 0.9)} Z`
    case 'flowChartPredefinedProcess': return
    case 'flowChartManualInput': return poly([[0, h * 0.2], [w, 0], [w, h], [0, h]])
    case 'flowChartManualOperation': return poly([[0, 0], [w, 0], [w * 0.8, h], [w * 0.2, h]])
    case 'flowChartPreparation': return poly([[w * 0.2, 0], [w * 0.8, 0], [w, h / 2], [w * 0.8, h], [w * 0.2, h], [0, h / 2]])
    case 'flowChartDelay': return `M0 0 H${r(w / 2)} C${r(w / 2 + (w / 2) * K)} 0 ${r(w)} ${r(h / 2 - (h / 2) * K)} ${r(w)} ${r(h / 2)} C${r(w)} ${r(h / 2 + (h / 2) * K)} ${r(w / 2 + (w / 2) * K)} ${r(h)} ${r(w / 2)} ${r(h)} H0 Z`
    default: return
  }
}

/** A DrawingML custom geometry (a:custGeom) as an SVG path scaled to the box. */
export function customPath(custGeom: Element, w: number, h: number): { d: string; filled: boolean } | undefined {
  const kids = (e: Element) => Array.from(e.childNodes).filter((n): n is Element => n.nodeType === 1)
  const paths = Array.from(custGeom.getElementsByTagNameNS('*', 'path')).filter((p) => (p.parentNode as Element)?.localName === 'pathLst')
  let d = ''
  let filled = false
  for (const p of paths) {
    const pw = Number(p.getAttribute('w') ?? 0) || w * 12700, ph = Number(p.getAttribute('h') ?? 0) || h * 12700
    const sx = w / pw, sy = h / ph
    if (p.getAttribute('fill') !== 'none') filled = true
    let cx = 0, cy = 0
    const pt = (e: Element): [number, number] => [Number(e.getAttribute('x') ?? 0) * sx, Number(e.getAttribute('y') ?? 0) * sy]
    for (const c of kids(p)) {
      const pts = kids(c).filter((k) => k.localName === 'pt').map(pt)
      switch (c.localName) {
        case 'moveTo': [cx, cy] = pts[0] ?? [cx, cy]; d += `M${r(cx)} ${r(cy)} `; break
        case 'lnTo': [cx, cy] = pts[0] ?? [cx, cy]; d += `L${r(cx)} ${r(cy)} `; break
        case 'cubicBezTo': if (pts.length === 3) { d += `C${pts.map(([x, y]) => `${r(x)} ${r(y)}`).join(' ')} `; [cx, cy] = pts[2] } break
        case 'quadBezTo': if (pts.length === 2) { d += `Q${pts.map(([x, y]) => `${r(x)} ${r(y)}`).join(' ')} `; [cx, cy] = pts[1] } break
        case 'arcTo': {
          const wr = Number(c.getAttribute('wR') ?? 0) * sx, hr = Number(c.getAttribute('hR') ?? 0) * sy
          const st = (Number(c.getAttribute('stAng') ?? 0) / 60000) * (Math.PI / 180), sw = (Number(c.getAttribute('swAng') ?? 0) / 60000) * (Math.PI / 180)
          // The arc starts at the current point, which lies on the ellipse at angle st.
          const ox = cx - wr * Math.cos(st), oy = cy - hr * Math.sin(st)
          const steps = Math.max(2, Math.ceil(Math.abs(sw) / (Math.PI / 18)))
          for (let i = 1; i <= steps; i++) { const t = st + (sw * i) / steps; cx = ox + wr * Math.cos(t); cy = oy + hr * Math.sin(t); d += `L${r(cx)} ${r(cy)} ` }
          break
        }
        case 'close': d += 'Z '; break
      }
    }
  }
  return d ? { d: d.trim(), filled } : undefined
}

/** Extra text margins [left, top, right, bottom] of a preset's text rectangle (pt). */
export function textInsets(prst: string | undefined, w: number, h: number, adj: Adj = {}): [number, number, number, number] {
  const ss = Math.min(w, h)
  const a = (name: string, def: number) => (adj[name] ?? def) / 100000
  switch (prst) {
    case 'ellipse': case 'flowChartConnector': case 'donut': return [w * 0.146, h * 0.146, w * 0.146, h * 0.146]
    case 'diamond': case 'flowChartDecision': return [w / 4, h / 4, w / 4, h / 4]
    case 'triangle': case 'flowChartExtract': return [w / 4, h / 2, w / 4, 0]
    case 'rtTriangle': return [w / 12, h * 7 / 12, w / 2, h / 12]
    case 'chevron': { const k = Math.min(a('adj', 50000) * ss, w); return [k, 0, k, 0] }
    case 'homePlate': { const k = Math.min(a('adj', 50000) * ss, w); return [0, 0, k / 2, 0] }
    case 'rightArrow': { const t = a('adj1', 50000) * h, hd = Math.min(a('adj2', 50000) * ss, w); return [0, (h - t) / 2, hd / 2, (h - t) / 2] }
    case 'leftArrow': { const t = a('adj1', 50000) * h, hd = Math.min(a('adj2', 50000) * ss, w); return [hd / 2, (h - t) / 2, 0, (h - t) / 2] }
    case 'hexagon': { const k = a('adj', 25000) * ss; return [k / 2, h / 8, k / 2, h / 8] }
    case 'octagon': { const k = a('adj', 29289) * ss / 2; return [k, k, k, k] }
    case 'pentagon': return [w * 0.19, h * 0.27, w * 0.19, 0]
    case 'star4': case 'star5': case 'star6': case 'star8': return [w * 0.3, h * 0.33, w * 0.3, h * 0.22]
    case 'parallelogram': case 'trapezoid': { const k = Math.min(a('adj', 25000) * ss, w / 2) / 1.5; return [k, 0, k, 0] }
    case 'plus': { const k = a('adj', 25000) * ss; return [0, k, 0, k] }
    case 'heart': return [w * 0.17, h * 0.2, w * 0.17, h * 0.25]
    default: return [0, 0, 0, 0]
  }
}
