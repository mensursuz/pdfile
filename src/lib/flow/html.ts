import type { Align, Block, Cell, FlowDoc, FlowImage, Inline, Para, ParaTag, Row, Style } from './types'

/** Decode a data: URI image to PNG/JPEG bytes (other formats are redrawn as PNG). Remote images are never fetched. */
export async function dataUriImage(src: string): Promise<FlowImage | null> {
  const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(src.trim())
  if (!m) return null
  const mime = m[1].toLowerCase()
  let bytes: Uint8Array
  try {
    bytes = m[2] ? Uint8Array.from(atob(m[3].replace(/\s/g, '')), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(m[3]))
  } catch { return null }
  return imageFromBytes(bytes, mime)
}

/** PNG/JPEG as they are; anything the browser can decode (GIF, WebP, SVG, BMP) redrawn as PNG. */
export async function imageFromBytes(bytes: Uint8Array, mime: string): Promise<FlowImage | null> {
  try {
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime })
    const bmp = await createImageBitmap(blob)
    const { width, height } = bmp
    if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/jpg') {
      bmp.close()
      return { bytes, kind: mime === 'image/png' ? 'png' : 'jpg', width, height }
    }
    const c = document.createElement('canvas')
    c.width = width; c.height = height
    c.getContext('2d')!.drawImage(bmp, 0, 0)
    bmp.close()
    const png = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'))
    c.width = c.height = 0
    return png ? { bytes: new Uint8Array(await png.arrayBuffer()), kind: 'png', width, height } : null
  } catch {
    return null
  }
}

function cssColor(v: string | null | undefined): string | undefined {
  if (!v) return
  v = v.trim().toLowerCase()
  const named: Record<string, string> = { red: '#ff0000', blue: '#0000ff', green: '#008000', black: '#000000', white: '#ffffff', gray: '#808080', grey: '#808080', navy: '#000080', maroon: '#800000', orange: '#ffa500', purple: '#800080' }
  if (named[v]) return named[v]
  if (/^#[0-9a-f]{3}$|^#[0-9a-f]{6}$/.test(v)) return v
  const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(v)
  if (m) return '#' + [m[1], m[2], m[3]].map((n) => Math.min(255, +n).toString(16).padStart(2, '0')).join('')
}

function cssSize(v: string | undefined, base: number): number | undefined {
  if (!v) return
  const m = /^([\d.]+)(px|pt|em|rem|%)?$/.exec(v.trim())
  if (!m) return
  const n = parseFloat(m[1])
  switch (m[2]) {
    case 'px': return n * 0.75
    case 'em': case 'rem': return n * base
    case '%': return (n / 100) * base
    default: return n
  }
}

const styleMap = (el: Element) => {
  const out: Record<string, string> = {}
  for (const decl of (el.getAttribute('style') ?? '').split(';')) {
    const i = decl.indexOf(':')
    if (i > 0) out[decl.slice(0, i).trim().toLowerCase()] = decl.slice(i + 1).trim()
  }
  return out
}

const SKIP = new Set(['script', 'style', 'head', 'title', 'noscript', 'template', 'iframe', 'object', 'embed', 'svg', 'canvas', 'video', 'audio', 'button', 'input', 'select', 'textarea', 'meta', 'link'])
const BLOCK = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'figure', 'figcaption', 'address', 'center', 'dd', 'dt', 'dl', 'form', 'fieldset', 'legend', 'details', 'summary', 'body', 'html'])

type State = { style: Style; align?: Align; indent: number; quote: boolean; pre: boolean; lists: { ordered: boolean; n: number }[] }

class Builder {
  blocks: Block[] = []
  cur: Para | null = null
  constructor(private base: number) {}

  flush() {
    if (this.cur) {
      // Drop trailing whitespace; keep paragraphs that only hold a marker (empty list items).
      const last = this.cur.inlines[this.cur.inlines.length - 1]
      if (last && this.cur.tag !== 'pre') last.text = last.text.replace(/\s+$/, '')
      if (this.cur.inlines.some((i) => i.text.trim()) || this.cur.marker) this.blocks.push(this.cur)
    }
    this.cur = null
  }

  para(st: State, tag?: ParaTag): Para {
    if (!this.cur) this.cur = { kind: 'para', tag: tag ?? (st.pre ? 'pre' : st.quote ? 'quote' : 'p'), inlines: [], align: st.align, indent: st.indent || undefined }
    return this.cur
  }

  text(t: string, st: State) {
    if (!st.pre) {
      t = t.replace(/\s+/g, ' ')
      const p = this.cur
      const prev = p?.inlines[p.inlines.length - 1]?.text ?? ''
      if (!p || !p.inlines.length || /[ \n]$/.test(prev)) t = t.replace(/^ /, '')
      if (!t) return
    }
    const p = this.para(st)
    const last = p.inlines[p.inlines.length - 1]
    if (last && JSON.stringify(last.style ?? {}) === JSON.stringify(st.style)) last.text += t
    else p.inlines.push({ text: t, style: Object.keys(st.style).length ? { ...st.style } : undefined })
  }

  async walk(node: Node, st: State): Promise<void> {
    if (node.nodeType === 3) { this.text(node.nodeValue ?? '', st); return }
    if (node.nodeType !== 1) return
    const el = node as Element
    const tag = el.tagName.toLowerCase()
    if (SKIP.has(tag) || el.getAttribute('hidden') !== null || /display\s*:\s*none/i.test(el.getAttribute('style') ?? '')) return
    const css = styleMap(el)
    const style: Style = { ...st.style }
    const align = (css['text-align'] ?? el.getAttribute('align') ?? '').toLowerCase()
    const next: State = { ...st, style, align: (['left', 'center', 'right', 'justify'].includes(align) ? align : st.align) as Align | undefined }

    if (/page-break-before\s*:\s*always|break-before\s*:\s*page/i.test(el.getAttribute('style') ?? '')) { this.flush(); this.blocks.push({ kind: 'pagebreak' }) }
    if (/^(b|strong)$/.test(tag) || /^(bold|[6-9]00)$/.test(css['font-weight'] ?? '')) style.bold = true
    if (/^(i|em|cite|var|dfn)$/.test(tag) || css['font-style'] === 'italic') style.italic = true
    if (/^(u|ins)$/.test(tag) || /underline/.test(css['text-decoration'] ?? '')) style.underline = true
    if (/^(s|strike|del)$/.test(tag) || /line-through/.test(css['text-decoration'] ?? '')) style.strike = true
    if (/^(code|kbd|samp|tt)$/.test(tag)) style.color = style.color ?? '#9f1239'
    if (tag === 'a' && el.getAttribute('href') && /^(https?:|mailto:)/i.test(el.getAttribute('href')!)) style.link = el.getAttribute('href')!
    if (tag === 'sup' || tag === 'sub' || tag === 'small') style.size = (st.style.size ?? this.base) * 0.75
    if (tag === 'big') style.size = (st.style.size ?? this.base) * 1.2
    const c = cssColor(css.color ?? (tag === 'font' ? el.getAttribute('color') : null))
    if (c) style.color = c
    const fs = cssSize(css['font-size'], st.style.size ?? this.base)
    if (fs && fs > 3 && fs < 100) style.size = fs

    const children = async (s: State = next) => { for (const ch of Array.from(el.childNodes)) await this.walk(ch, s) }

    if (/^h[1-6]$/.test(tag)) {
      this.flush(); this.para(next, tag as ParaTag); await children(); this.flush(); return
    }
    switch (tag) {
      case 'br': this.para(next).inlines.push({ text: '\n', style: undefined }); return
      case 'hr': this.flush(); this.blocks.push({ kind: 'hr' }); return
      case 'img': {
        const img = await dataUriImage(el.getAttribute('src') ?? '')
        if (!img) return
        this.flush()
        const w = cssSize(css.width, this.base) ?? (el.getAttribute('width') ? parseFloat(el.getAttribute('width')!) * 0.75 : undefined)
        this.blocks.push({ kind: 'image', image: img, width: w && w > 0 ? w : undefined, align: next.align })
        return
      }
      case 'pre': this.flush(); await children({ ...next, pre: true }); this.flush(); return
      case 'blockquote': this.flush(); await children({ ...next, quote: true, indent: st.indent }); this.flush(); return
      case 'ul': case 'ol': {
        this.flush()
        const start = parseInt(el.getAttribute('start') ?? '1', 10)
        await children({ ...next, lists: [...st.lists, { ordered: tag === 'ol', n: Number.isFinite(start) ? start : 1 }] })
        this.flush()
        return
      }
      case 'li': {
        this.flush()
        const list = st.lists[st.lists.length - 1] ?? { ordered: false, n: 1 }
        const depth = Math.max(1, st.lists.length)
        const marker = list.ordered ? `${list.n++}.` : ['•', '◦', '▪'][(depth - 1) % 3]
        this.cur = { kind: 'para', tag: 'li', inlines: [], marker, indent: (depth - 1) * 18 || undefined, align: next.align }
        await children({ ...next, indent: depth * 18 })
        this.flush()
        return
      }
      case 'table': { this.flush(); const t = await this.table(el, next); if (t.rows.length) this.blocks.push(t); return }
    }
    if (BLOCK.has(tag)) {
      // <li><p>…</p></li>: the first block of a list item continues its marker line.
      const emptyItem = this.cur?.tag === 'li' && !this.cur.inlines.some((i) => i.text.trim())
      if (!emptyItem) this.flush()
      await children()
      this.flush()
      return
    }
    await children()
  }

  async table(el: Element, st: State): Promise<Extract<Block, { kind: 'table' }>> {
    const rows: Row[] = []
    const trs = Array.from(el.querySelectorAll('tr')).filter((tr) => tr.closest('table') === el)
    for (const tr of trs) {
      const cells: Cell[] = []
      for (const td of Array.from(tr.children)) {
        const t = td.tagName.toLowerCase()
        if (t !== 'td' && t !== 'th') continue
        const sub = new Builder(this.base)
        const css = styleMap(td)
        const align = (css['text-align'] ?? td.getAttribute('align') ?? '').toLowerCase()
        const cst: State = { style: { ...st.style }, indent: 0, quote: false, pre: false, lists: [], align: (['left', 'center', 'right', 'justify'].includes(align) ? align : undefined) as Align | undefined }
        for (const ch of Array.from(td.childNodes)) await sub.walk(ch, cst)
        sub.flush()
        const span = parseInt(td.getAttribute('colspan') ?? '1', 10)
        cells.push({
          blocks: sub.blocks, colspan: span > 1 ? Math.min(span, 50) : undefined, header: t === 'th',
          bg: cssColor(css['background-color'] ?? css.background ?? td.getAttribute('bgcolor')), align: cst.align,
        })
      }
      if (cells.length) rows.push({ cells, header: tr.parentElement?.tagName.toLowerCase() === 'thead' || undefined })
    }
    return { kind: 'table', rows }
  }
}

/** Convert an HTML string (a web page, or Word via mammoth) to the flow model. External resources are ignored. */
export async function htmlToFlow(html: string, base = 11): Promise<FlowDoc> {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const b = new Builder(base)
  const st: State = { style: {}, indent: 0, quote: false, pre: false, lists: [] }
  await b.walk(doc.body ?? doc.documentElement, st)
  b.flush()
  const title = doc.title?.trim() || (b.blocks.find((x) => x.kind === 'para' && x.tag === 'h1') as Para | undefined)?.inlines.map((i: Inline) => i.text).join('').trim()
  return { blocks: b.blocks, title: title || undefined, size: base }
}
