import JSZip from 'jszip'
import { el, els, relsOf } from './read-xlsx'
import { alphaOf, colorChild, colorOf, hex2, mix, solid, type Theme } from './dml-color'
import { readChart } from './read-chart'
import { customPath } from '@/lib/flow/geometry'
import type { Deck, Slide, SlidePara, SlideShape, SlideText } from '@/lib/flow/slides'
import type { Align, FlowImage, Inline, Style } from '@/lib/flow/types'

type Parser = { parseFromString(s: string, type: string): Document }
type ImageLoader = (bytes: Uint8Array, mime: string) => Promise<FlowImage | null>
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const EMU = 12700
const pt = (v: string | null | undefined, def = 0) => (v == null || v === '' ? def : Number(v) / EMU)
const kids = (e: Element | undefined, name?: string) => (e ? Array.from(e.childNodes).filter((n): n is Element => n.nodeType === 1 && (!name || (n as Element).localName === name)) : [])
const kid = (e: Element | undefined, name: string) => kids(e, name)[0]
const path = (e: Element | undefined, ...names: string[]) => names.reduce<Element | undefined>((cur, n) => kid(cur, n), e)
const rid = (e: Element, name: string) => e.getAttributeNS(R_NS, name) ?? e.getAttribute(`r:${name}`) ?? ''

// ---- package ----

type Part = { path: string; doc: Document; rels: Map<string, string> }

type PhInfo = { xfrm?: Box; bodyPr?: Element; lstStyle?: Element; spPr?: Element }
type Box = { x: number; y: number; w: number; h: number; flipH?: boolean; flipV?: boolean; rot?: number }
type Master = { part: Part; ph: Map<string, PhInfo>; txStyles?: Element; theme: Theme }
type Layout = { part: Part; ph: Map<string, PhInfo>; master: Master }

const phKey = (ph: Element | undefined) => ph ? { type: ph.getAttribute('type') ?? 'body', idx: ph.getAttribute('idx') ?? '' } : undefined
const phOf = (sp: Element) => el(sp, 'nvPr') ? kid(el(sp, 'nvPr'), 'ph') : undefined
function readXfrm(x: Element | undefined): Box | undefined {
  if (!x) return
  const off = kid(x, 'off'), ext = kid(x, 'ext')
  if (!off || !ext) return
  return { x: pt(off.getAttribute('x')), y: pt(off.getAttribute('y')), w: pt(ext.getAttribute('cx')), h: pt(ext.getAttribute('cy')), flipH: x.getAttribute('flipH') === '1' || undefined, flipV: x.getAttribute('flipV') === '1' || undefined, rot: Number(x.getAttribute('rot') ?? 0) / 60000 || undefined }
}

function placeholders(doc: Document): Map<string, PhInfo> {
  const map = new Map<string, PhInfo>()
  const tree = el(doc, 'spTree')
  for (const sp of kids(tree, 'sp')) {
    const k = phKey(phOf(sp))
    if (!k) continue
    const spPr = kid(sp, 'spPr')
    const info: PhInfo = { xfrm: readXfrm(kid(spPr, 'xfrm')), bodyPr: path(sp, 'txBody', 'bodyPr'), lstStyle: path(sp, 'txBody', 'lstStyle'), spPr }
    if (k.idx) map.set(`idx:${k.idx}`, info)
    if (!map.has(`type:${k.type}`)) map.set(`type:${k.type}`, info)
  }
  return map
}

function findPh(map: Map<string, PhInfo>, k: { type: string; idx: string }) {
  const type = k.type
  return (k.idx ? map.get(`idx:${k.idx}`) : undefined) ?? map.get(`type:${type}`) ??
    (type === 'ctrTitle' ? map.get('type:title') : type === 'subTitle' || type === 'obj' ? map.get('type:body') : undefined)
}

// ---- text ----

type Lvl = { size?: number; bold?: boolean; italic?: boolean; color?: string; align?: Align; bullet?: string | null; marL?: number; indent?: number; before?: number; after?: number; spacing?: number }
const ALIGN: Record<string, Align> = { l: 'left', ctr: 'center', r: 'right', just: 'justify', dist: 'justify' }

function spacing(e: Element | undefined, size: number | undefined): number | undefined {
  const pts = path(e, 'spcPts')?.getAttribute('val')
  if (pts) return Number(pts) / 100
  const pct = path(e, 'spcPct')?.getAttribute('val')
  if (pct) return (Number(pct) / 100000) * (size ?? 18)
}

/** Paragraph properties (a:pPr or a:lvlNpPr) merged over a base level. */
function readLvl(p: Element | undefined, theme: Theme, base: Lvl = {}): Lvl {
  if (!p) return base
  const out: Lvl = { ...base }
  const r = kid(p, 'defRPr')
  if (r) Object.assign(out, runProps(r, theme))
  if (p.getAttribute('algn')) out.align = ALIGN[p.getAttribute('algn')!] ?? out.align
  if (p.getAttribute('marL') != null) out.marL = pt(p.getAttribute('marL'))
  if (p.getAttribute('indent') != null) out.indent = pt(p.getAttribute('indent'))
  if (kid(p, 'buNone')) out.bullet = null
  else if (kid(p, 'buChar')) out.bullet = kid(p, 'buChar')!.getAttribute('char') ?? '•'
  else if (kid(p, 'buAutoNum')) out.bullet = '•'
  const b = spacing(kid(p, 'spcBef'), out.size), a = spacing(kid(p, 'spcAft'), out.size)
  if (b != null) out.before = b
  if (a != null) out.after = a
  const ln = path(p, 'lnSpc', 'spcPct')?.getAttribute('val')
  if (ln) out.spacing = Number(ln) / 100000
  return out
}

function runProps(r: Element, theme: Theme): Partial<Lvl> & Style {
  const o: Partial<Lvl> & Style = {}
  if (r.getAttribute('sz')) o.size = Number(r.getAttribute('sz')) / 100
  if (r.getAttribute('b')) o.bold = r.getAttribute('b') === '1' || r.getAttribute('b') === 'true'
  if (r.getAttribute('i')) o.italic = r.getAttribute('i') === '1' || r.getAttribute('i') === 'true'
  const c = solid(r, theme)
  if (c) o.color = c
  return o
}

type TextCtx = { theme: Theme; levels: Lvl[][] }

function readText(txBody: Element | undefined, tc: TextCtx, bodyPrs: (Element | undefined)[], fontScale = 1): SlideText | undefined {
  if (!txBody) return
  const paras: SlidePara[] = []
  const lst = kid(txBody, 'lstStyle')
  for (const p of kids(txBody, 'p')) {
    const pPr = kid(p, 'pPr')
    const lvl = Math.min(8, Number(pPr?.getAttribute('lvl') ?? 0))
    let L: Lvl = {}
    for (const levels of tc.levels) L = { ...L, ...levels[lvl] }
    L = readLvl(path(lst, `lvl${lvl + 1}pPr`), tc.theme, L)
    L = readLvl(pPr, tc.theme, L)
    const inlines: Inline[] = []
    for (const r of kids(p)) {
      if (r.localName === 'br') { inlines.push({ text: '\n' }); continue }
      if (r.localName !== 'r' && r.localName !== 'fld') continue
      const t = kid(r, 't')?.textContent ?? ''
      if (!t) continue
      const rPr = kid(r, 'rPr')
      const rp = rPr ? runProps(rPr, tc.theme) : {}
      const style: Style = {
        bold: rp.bold ?? L.bold, italic: rp.italic ?? L.italic, color: rp.color ?? L.color,
        size: (rp.size ?? L.size ?? 18) * fontScale,
        underline: !!rPr?.getAttribute('u') && rPr.getAttribute('u') !== 'none',
        strike: !!rPr?.getAttribute('strike') && rPr.getAttribute('strike') !== 'noStrike',
      }
      inlines.push({ text: rPr?.getAttribute('cap') === 'all' ? t.toUpperCase() : t, style })
    }
    const size = (kid(p, 'endParaRPr')?.getAttribute('sz') ? Number(kid(p, 'endParaRPr')!.getAttribute('sz')) / 100 : L.size ?? 18) * fontScale
    const hasText = inlines.some((i) => i.text.trim())
    paras.push({
      inlines, size, align: L.align, indent: L.marL,
      bullet: hasText && L.bullet ? L.bullet : undefined,
      spaceBefore: L.before, spaceAfter: L.after, lineSpacing: L.spacing,
    })
  }
  if (!paras.some((p) => p.inlines.some((i) => i.text.trim()))) return
  // bodyPr: the shape's own over its layout's and master's.
  let anchor: SlideText['anchor'], inset: number[] = [7.2, 3.6, 7.2, 3.6], autofit = false, wrapText = true
  for (const b of [...bodyPrs].reverse()) {
    if (!b) continue
    const a = b.getAttribute('anchor')
    if (a === 't' || a === 'ctr' || a === 'b') anchor = a
    ;(['lIns', 'tIns', 'rIns', 'bIns'] as const).forEach((k, i) => { if (b.getAttribute(k) != null) inset[i] = pt(b.getAttribute(k)) })
    if (kid(b, 'normAutofit')) autofit = true
    if (kid(b, 'noAutofit') || kid(b, 'spAutoFit')) autofit = false
    if (b.getAttribute('wrap') === 'none') wrapText = false
    if (b.getAttribute('wrap') === 'square') wrapText = true
  }
  inset = inset.map((v) => Math.max(0, v))
  return { paras, anchor, inset: inset as [number, number, number, number], autofit, wrap: wrapText }
}

function levelsOf(e: Element | undefined, theme: Theme): Lvl[] {
  const out: Lvl[] = []
  for (let i = 0; i < 9; i++) out.push(readLvl(path(e, `lvl${i + 1}pPr`), theme))
  return out
}

// ---- reader ----

export type PptxResult = { deck: Deck; skipped: number }

/** Read a .pptx into positioned shapes. Charts, SmartArt and embedded objects are counted in `skipped`. */
export async function readPptx(bytes: Uint8Array, parser: Parser, loadImage: ImageLoader): Promise<PptxResult> {
  const zip = await JSZip.loadAsync(bytes)
  const part = async (p: string): Promise<Part | undefined> => {
    const s = await zip.file(p)?.async('string')
    return s ? { path: p, doc: parser.parseFromString(s, 'application/xml'), rels: await relsOf(zip, parser, p) } : undefined
  }
  const pres = await part('ppt/presentation.xml')
  if (!pres) throw new Error('not a pptx presentation')
  const sz = el(pres.doc, 'sldSz')
  const width = pt(sz?.getAttribute('cx'), 720), height = pt(sz?.getAttribute('cy'), 540)
  const imageCache = new Map<string, Promise<FlowImage | null>>()
  const image = (p: string | undefined) => {
    if (!p) return Promise.resolve(null)
    let c = imageCache.get(p)
    if (!c) {
      const ext = p.split('.').pop()?.toLowerCase() ?? ''
      const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'svg' ? 'image/svg+xml' : ext === 'bmp' ? 'image/bmp' : ext === 'webp' ? 'image/webp' : ''
      c = mime ? (zip.file(p)?.async('uint8array').then((b) => loadImage(b, mime)) ?? Promise.resolve(null)) : Promise.resolve(null)
      imageCache.set(p, c)
    }
    return c
  }

  const masters = new Map<string, Master>()
  const layouts = new Map<string, Layout>()
  const master = async (p: string) => {
    let m = masters.get(p)
    if (!m) {
      const mp = (await part(p))!
      const theme: Theme = {}
      const themePath = [...mp.rels.values()].find((v) => /theme\d*\.xml$/.test(v))
      const th = themePath ? await part(themePath) : undefined
      const scheme = th && el(th.doc, 'clrScheme')
      for (const c of kids(scheme)) {
        const v = colorOf(colorChild(c), {})
        if (v) theme[c.localName] = v.slice(1)
      }
      m = { part: mp, ph: placeholders(mp.doc), txStyles: el(mp.doc, 'txStyles'), theme }
      masters.set(p, m)
    }
    return m
  }
  const layout = async (p: string) => {
    let l = layouts.get(p)
    if (!l) {
      const lp = (await part(p))!
      const mPath = [...lp.rels.values()].find((v) => /slideMasters?\//.test(v) || /slideMaster\d*\.xml$/.test(v))
      l = { part: lp, ph: placeholders(lp.doc), master: await master(mPath!) }
      layouts.set(p, l)
    }
    return l
  }

  const bgOf = async (doc: Document, p: Part, theme: Theme): Promise<{ bg?: string; bgImage?: FlowImage } | undefined> => {
    const bg = el(doc, 'bg')
    if (!bg) return
    const pr = kid(bg, 'bgPr')
    if (pr) {
      const c = solid(pr, theme)
      if (c) return { bg: c }
      const grad = kid(pr, 'gradFill')
      if (grad) { const g = colorOf(colorChild(el(grad, 'gs')), theme); if (g) return { bg: g } }
      const blip = path(pr, 'blipFill', 'blip')
      if (blip) { const img = await image(p.rels.get(rid(blip, 'embed'))); if (img) return { bgImage: img } }
    }
    const ref = kid(bg, 'bgRef')
    if (ref) { const c = colorOf(colorChild(ref), theme); if (c) return { bg: c } }
  }

  let skipped = 0
  const slides: Slide[] = []
  for (const s of els(pres.doc, 'sldId')) {
    const sp = pres.rels.get(rid(s, 'id'))
    const slidePart = sp ? await part(sp) : undefined
    if (!slidePart) continue
    if (el(slidePart.doc, 'sld')?.getAttribute('show') === '0') continue
    const lPath = [...slidePart.rels.values()].find((v) => /slideLayout\d*\.xml$/.test(v))
    const lay = lPath ? await layout(lPath) : undefined
    const mas = lay?.master
    const theme = mas?.theme ?? {}
    const back = (await bgOf(slidePart.doc, slidePart, theme)) ?? (lay && (await bgOf(lay.part.doc, lay.part, theme))) ?? (mas && (await bgOf(mas.part.doc, mas.part, theme))) ?? {}
    const slide: Slide = { ...back, shapes: [] }

    const txStyle = (type: string) => {
      const ts = mas?.txStyles
      const e = type === 'title' || type === 'ctrTitle' ? kid(ts, 'titleStyle') : ['body', 'obj', 'subTitle', ''].includes(type) ? kid(ts, 'bodyStyle') : kid(ts, 'otherStyle')
      return levelsOf(e, theme)
    }
    const otherStyle = levelsOf(kid(mas?.txStyles, 'otherStyle'), theme)

    // Layout/master shapes that are not placeholders (logos, bars) are drawn behind the slide's own.
    const decorations = async (p: Part | undefined) => {
      if (!p) return
      await walk(kids(el(p.doc, 'spTree')), p, (b) => b, true)
    }

    const walk = async (nodes: Element[], p: Part, map: (b: Box) => Box, decoOnly = false): Promise<void> => {
      for (const n of nodes) {
        const ph = n.localName === 'sp' || n.localName === 'pic' ? phOf(n) : undefined
        if (decoOnly && ph) continue
        if (n.localName === 'grpSp') {
          const x = path(n, 'grpSpPr', 'xfrm')
          const box = readXfrm(x)
          const chOff = kid(x, 'chOff'), chExt = kid(x, 'chExt')
          if (box && chOff && chExt) {
            const cx = pt(chOff.getAttribute('x')), cy = pt(chOff.getAttribute('y'))
            const sx = pt(chExt.getAttribute('cx')) ? box.w / pt(chExt.getAttribute('cx')) : 1
            const sy = pt(chExt.getAttribute('cy')) ? box.h / pt(chExt.getAttribute('cy')) : 1
            const gcx = box.x + box.w / 2, gcy = box.y + box.h / 2
            const turn = ((box.rot ?? 0) * Math.PI) / 180
            await walk(kids(n), p, (b) => {
              let nb: Box = { ...b, x: box.x + (b.x - cx) * sx, y: box.y + (b.y - cy) * sy, w: b.w * sx, h: b.h * sy }
              // Group flips mirror the child's place; group rotation turns it around the group's centre.
              if (box.flipH) nb = { ...nb, x: 2 * gcx - nb.x - nb.w, flipH: !nb.flipH || undefined }
              if (box.flipV) nb = { ...nb, y: 2 * gcy - nb.y - nb.h, flipV: !nb.flipV || undefined }
              if (turn) {
                const mx = nb.x + nb.w / 2 - gcx, my = nb.y + nb.h / 2 - gcy
                const rx = mx * Math.cos(turn) - my * Math.sin(turn), ry = mx * Math.sin(turn) + my * Math.cos(turn)
                nb = { ...nb, x: gcx + rx - nb.w / 2, y: gcy + ry - nb.h / 2, rot: ((nb.rot ?? 0) + (box.rot ?? 0)) % 360 }
              }
              return map(nb)
            }, decoOnly)
          } else await walk(kids(n), p, map, decoOnly)
          continue
        }
        if (n.localName === 'AlternateContent') { await walk(kids(kid(n, 'Fallback')), p, map, decoOnly); continue }
        if (n.localName !== 'sp' && n.localName !== 'pic' && n.localName !== 'cxnSp' && n.localName !== 'graphicFrame') continue
        const k = phKey(ph)
        const fromLayout = k && lay ? findPh(lay.ph, k) : undefined
        const fromMaster = k && mas ? findPh(mas.ph, k) : undefined
        const spPr = kid(n, 'spPr')
        const own = readXfrm(kid(spPr, 'xfrm') ?? kid(n, 'xfrm'))
        const box0 = own ?? fromLayout?.xfrm ?? fromMaster?.xfrm
        if (!box0) continue
        const box = map(box0)
        const shape: SlideShape = { ...box }

        if (n.localName === 'graphicFrame') {
          const tbl = el(n, 'tbl')
          const chartEl = el(n, 'chart')
          if (!tbl && chartEl) {
            const cp = p.rels.get(rid(chartEl, 'id'))
            const cpart = cp ? await part(cp) : undefined
            const chart = cpart && readChart(cpart.doc, theme)
            if (chart) slide.shapes.push({ ...shape, chart }); else skipped++
            continue
          }
          const relIds = el(n, 'relIds')
          if (!tbl && relIds) {
            // SmartArt: PowerPoint stores the drawn shapes next to the diagram data.
            const dm = p.rels.get(rid(relIds, 'dm'))
            const dmPart = dm ? await part(dm) : undefined
            const ext = dmPart ? el(dmPart.doc, 'dataModelExt') : undefined
            let drawPath = ext ? p.rels.get(ext.getAttribute('relId') ?? '') : undefined
            const drawings = [...p.rels.values()].filter((v) => /diagrams\/drawing[^/]*\.xml$/.test(v))
            if (!drawPath && drawings.length === 1) drawPath = drawings[0]
            const dpart = drawPath ? await part(drawPath) : undefined
            const tree = dpart ? el(dpart.doc, 'spTree') : undefined
            if (dpart && tree) await walk(kids(tree), dpart, (b) => map({ ...b, x: box0.x + b.x, y: box0.y + b.y }), decoOnly)
            else skipped++
            continue
          }
          if (!tbl) { skipped++; continue }
          const cols = els(tbl, 'gridCol').map((g) => pt(g.getAttribute('w')))
          const sxT = box.w / (cols.reduce((a, b) => a + b, 0) || 1)
          const tc: TextCtx = { theme, levels: [otherStyle] }
          // Table styles live in tableStyles.xml; approximate the default themed look (accent 1 header, banded rows).
          const tblPr = kid(tbl, 'tblPr')
          const styled = !!kid(tblPr, 'tableStyleId') || !!tblPr?.getAttribute('firstRow')
          const firstRow = tblPr?.getAttribute('firstRow') === '1', bandRow = tblPr?.getAttribute('bandRow') === '1'
          const accent = '#' + (theme.accent1 ?? '4f81bd')
          const tint = (hex: string, f: number) => '#' + [1, 3, 5].map((i) => hex2(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * f)).join('')
          shape.table = {
            cols: cols.map((c) => c * sxT),
            border: styled ? '#ffffff' : undefined,
            rows: kids(tbl, 'tr').map((tr, ri) => ({
              h: pt(tr.getAttribute('h')),
              cells: kids(tr, 'tc').filter((c) => c.getAttribute('hMerge') !== '1' && c.getAttribute('hMerge') !== 'true').map((c) => {
                const tcPr = kid(c, 'tcPr')
                const ins = (k: string, d: number) => (tcPr?.getAttribute(k) != null ? pt(tcPr.getAttribute(k)) : d)
                const text = readText(kid(c, 'txBody'), tc, []) ?? { paras: [] }
                text.inset = [ins('marL', 7.2), ins('marT', 3.6), ins('marR', 7.2), ins('marB', 3.6)]
                if (tcPr?.getAttribute('anchor') === 'ctr' || tcPr?.getAttribute('anchor') === 'b') text.anchor = tcPr.getAttribute('anchor') as 'ctr' | 'b'
                let fill = solid(tcPr, theme)
                if (!fill && styled && !kid(tcPr, 'noFill')) {
                  const head = firstRow && ri === 0
                  fill = head ? accent : tint(accent, bandRow && (ri - (firstRow ? 1 : 0)) % 2 === 0 ? 0.4 : 0.2)
                  if (head) for (const para of text.paras) for (const i of para.inlines) i.style = { ...i.style, bold: true, color: i.style?.color && i.style.color !== '#000000' ? i.style.color : '#ffffff' }
                }
                return { text, fill, span: Number(c.getAttribute('gridSpan') ?? 1) }
              }),
            })),
          }
          // Rows grow to fit their text in PowerPoint; keep at least the stored height.
          slide.shapes.push(shape)
          continue
        }

        // Fill and outline: own spPr, else the shape's style references.
        const style = kid(n, 'style')
        const inherit = fromLayout?.spPr ?? fromMaster?.spPr
        const fillSrc = [spPr, inherit].find((e) => e && (kid(e, 'solidFill') || kid(e, 'noFill') || kid(e, 'gradFill')))
        if (fillSrc && !kid(fillSrc, 'noFill')) {
          const grad = kid(fillSrc, 'gradFill')
          // Gradients are drawn in their average colour.
          shape.fill = grad ? mix(els(grad, 'gs').map((g) => colorOf(colorChild(g), theme)).filter((c): c is string => !!c)) : solid(fillSrc, theme)
          const a = alphaOf(colorChild(kid(fillSrc, 'solidFill')))
          if (a !== undefined && a < 1) shape.fillOpacity = a
        } else if (!fillSrc && style && n.localName === 'sp') shape.fill = colorOf(colorChild(kid(style, 'fillRef')), theme)
        if (kid(style, 'fillRef')?.getAttribute('idx') === '0' && !fillSrc) shape.fill = undefined
        const ln = kid(spPr, 'ln') ?? kid(inherit, 'ln')
        if (ln && !kid(ln, 'noFill')) {
          const c = solid(ln, theme) ?? colorOf(colorChild(kid(style, 'lnRef')), theme)
          if (c) shape.line = { color: c, width: ln.getAttribute('w') ? pt(ln.getAttribute('w')) : 0.75 }
        } else if (!ln && style && kid(style, 'lnRef')?.getAttribute('idx') !== '0') {
          const c = colorOf(colorChild(kid(style, 'lnRef')), theme)
          if (c) shape.line = { color: c, width: 0.75 }
        }
        const prst = kid(spPr, 'prstGeom')
        const geom = prst?.getAttribute('prst') ?? undefined
        shape.geom = n.localName === 'cxnSp' || geom === 'line' || geom === 'straightConnector1' || geom?.includes('Connector') ? 'line' : geom ?? 'rect'
        const adj: Record<string, number> = {}
        for (const gd of els(prst ?? spPr ?? n, 'gd')) { const m = /^val (-?\d+)/.exec(gd.getAttribute('fmla') ?? ''); if (m) adj[gd.getAttribute('name') ?? ''] = Number(m[1]) }
        if (Object.keys(adj).length) shape.adj = adj
        const cust = kid(spPr, 'custGeom')
        if (cust) {
          const cp = customPath(cust, box.w, box.h)
          if (cp) { shape.path = cp.d; if (!cp.filled) shape.fill = undefined }
        }
        if (ln) {
          const end = (k: string) => { const t = kid(ln, k)?.getAttribute('type'); return !!t && t !== 'none' }
          if (end('headEnd') || end('tailEnd')) shape.arrows = { head: end('headEnd') || undefined, tail: end('tailEnd') || undefined }
        }
        const shdw = path(spPr, 'effectLst', 'outerShdw')
        if (shdw) {
          const dist = pt(shdw.getAttribute('dist')), dir = (Number(shdw.getAttribute('dir') ?? 0) / 60000) * (Math.PI / 180)
          const c = colorChild(shdw)
          shape.shadow = { dx: dist * Math.cos(dir), dy: dist * Math.sin(dir), color: colorOf(c, theme) ?? '#000000', opacity: alphaOf(c) ?? 0.35 }
        }

        if (n.localName === 'pic' || path(spPr, 'blipFill') || kid(n, 'blipFill')) {
          const blip = el(kid(n, 'blipFill') ?? n, 'blip')
          const img = blip ? await image(p.rels.get(rid(blip, 'embed'))) : null
          if (img) shape.image = img
          else if (n.localName === 'pic') { skipped++; continue }
        }

        const type = k?.type ?? ''
        const fontRefColor = colorOf(colorChild(kid(style, 'fontRef')), theme)
        const levels = k ? [txStyle(type), levelsOf(fromMaster?.lstStyle, theme), levelsOf(fromLayout?.lstStyle, theme)] : [otherStyle]
        if (fontRefColor) levels.push(Array.from({ length: 9 }, () => ({ color: fontRefColor })))
        const fontScale = Number(path(kid(n, 'txBody'), 'bodyPr', 'normAutofit')?.getAttribute('fontScale') ?? 100000) / 100000
        const text = readText(kid(n, 'txBody'), { theme, levels }, [path(n, 'txBody', 'bodyPr'), fromLayout?.bodyPr, fromMaster?.bodyPr], fontScale)
        if (text) {
          if (!k && !text.anchor) text.anchor = 't'
          if (k && !text.anchor) text.anchor = type === 'title' || type === 'ctrTitle' ? 'ctr' : 't'
          shape.text = text
        }
        if (!shape.fill && !shape.line && !shape.image && !shape.text) continue
        slide.shapes.push(shape)
      }
    }

    if (el(slidePart.doc, 'sld')?.getAttribute('showMasterSp') !== '0') {
      if (lay && el(lay.part.doc, 'sldLayout')?.getAttribute('showMasterSp') !== '0') await decorations(mas?.part)
      await decorations(lay?.part)
    }
    await walk(kids(el(slidePart.doc, 'spTree')), slidePart, (b) => b)
    slides.push(slide)
  }
  const title = (await zip.file('docProps/core.xml')?.async('string'))?.match(/<dc:title>([^<]*)<\/dc:title>/)?.[1]
  return { deck: { width, height, slides, title: title || undefined }, skipped }
}
