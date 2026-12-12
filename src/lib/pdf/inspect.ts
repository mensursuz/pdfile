import {
  PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString, type PDFObject,
} from 'pdf-lib'
import { loadPdf } from './load'
import { runQpdf } from '../qpdf'

const N = (s: string) => PDFName.of(s)

// ---------------------------------------------------------------- metadata

export type Metadata = {
  title: string; author: string; subject: string; keywords: string; creator: string; producer: string
  /** ISO strings or '' */
  created: string; modified: string
}
export type MetadataInfo = Metadata & { hasXmp: boolean; custom: string[] }

const STD_KEYS = ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate', 'Trapped']

function infoDict(doc: PDFDocument): PDFDict | undefined {
  const info = doc.context.lookup(doc.context.trailerInfo.Info)
  return info instanceof PDFDict ? info : undefined
}

/** Parse "D:YYYYMMDDHHmmSSOHH'mm'" (any tail may be missing). */
export function parsePdfDate(s: string): Date | undefined {
  const m = /^D?:?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Zz+-])?(\d{2})?'?(\d{2})?/.exec(s.trim())
  if (!m) return undefined
  const [y, mo = '01', d = '01', h = '00', mi = '00', se = '00', tz, th = '00', tm = '00'] = m.slice(1)
  let iso = `${y}-${mo}-${d}T${h}:${mi}:${se}`
  iso += !tz || tz === 'Z' || tz === 'z' ? 'Z' : `${tz}${th}:${tm}`
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? undefined : date
}

const decode = (o: PDFObject | undefined) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : '')

export async function readMetadata(bytes: Uint8Array): Promise<MetadataInfo> {
  const doc = await loadPdf(bytes)
  const info = infoDict(doc)
  const get = (k: string) => decode(info?.lookup(N(k)))
  const date = (k: string) => parsePdfDate(get(k))?.toISOString() ?? ''
  const custom = info ? info.keys().map((k) => k.decodeText()).filter((k) => !STD_KEYS.includes(k) && get(k)) : []
  return {
    title: get('Title'), author: get('Author'), subject: get('Subject'), keywords: get('Keywords'),
    creator: get('Creator'), producer: get('Producer'), created: date('CreationDate'), modified: date('ModDate'),
    hasXmp: doc.catalog.has(N('Metadata')), custom,
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A minimal XMP packet matching the Info dictionary, keeping any PDF/A identification. */
export function buildXmp(m: Metadata, keep?: { pdfaPart?: string; pdfaConformance?: string }): string {
  const alt = (v: string) => `<rdf:Alt><rdf:li xml:lang="x-default">${esc(v)}</rdf:li></rdf:Alt>`
  const parts = [
    m.title && `<dc:title>${alt(m.title)}</dc:title>`,
    m.author && `<dc:creator><rdf:Seq><rdf:li>${esc(m.author)}</rdf:li></rdf:Seq></dc:creator>`,
    m.subject && `<dc:description>${alt(m.subject)}</dc:description>`,
    m.keywords && `<pdf:Keywords>${esc(m.keywords)}</pdf:Keywords>`,
    m.producer && `<pdf:Producer>${esc(m.producer)}</pdf:Producer>`,
    m.creator && `<xmp:CreatorTool>${esc(m.creator)}</xmp:CreatorTool>`,
    m.created && `<xmp:CreateDate>${m.created}</xmp:CreateDate>`,
    m.modified && `<xmp:ModifyDate>${m.modified}</xmp:ModifyDate>`,
    keep?.pdfaPart && `<pdfaid:part>${esc(keep.pdfaPart)}</pdfaid:part>`,
    keep?.pdfaConformance && `<pdfaid:conformance>${esc(keep.pdfaConformance)}</pdfaid:conformance>`,
  ].filter(Boolean).join('')
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">${parts}</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
}

/**
 * Write the given fields to the Info dictionary and a matching XMP packet. Empty fields are removed.
 * `removeAll` instead deletes the Info dictionary, the XMP packet and per-page metadata.
 */
export async function writeMetadata(bytes: Uint8Array, m: Metadata, o: { removeAll?: boolean } = {}): Promise<Uint8Array> {
  const doc = await loadPdf(bytes)
  if (o.removeAll) {
    stripMetadata(doc)
    return doc.save({ updateFieldAppearances: false })
  }
  const oldXmp = xmpText(doc)
  const info = doc.context.obj({}) as PDFDict
  const old = infoDict(doc)
  // Keep custom keys (e.g. "Company") unless the user removes all metadata.
  old?.entries().forEach(([k, v]) => { if (!STD_KEYS.includes(k.decodeText())) info.set(k, v) })
  const text = (k: string, v: string) => { if (v.trim()) info.set(N(k), PDFHexString.fromText(v.trim())) }
  text('Title', m.title); text('Author', m.author); text('Subject', m.subject); text('Keywords', m.keywords)
  text('Creator', m.creator); text('Producer', m.producer)
  const date = (k: string, iso: string) => { if (iso) info.set(N(k), PDFString.fromDate(new Date(iso))) }
  date('CreationDate', m.created); date('ModDate', m.modified)
  doc.context.trailerInfo.Info = doc.context.register(info)
  const keep = {
    pdfaPart: /pdfaid:part(?:>|=")(\d)/.exec(oldXmp)?.[1],
    pdfaConformance: /pdfaid:conformance(?:>|=")([ABUabu])/.exec(oldXmp)?.[1],
  }
  const xmp = doc.context.stream(new TextEncoder().encode(buildXmp(m, keep)), { Type: 'Metadata', Subtype: 'XML' })
  doc.catalog.set(N('Metadata'), doc.context.register(xmp))
  return doc.save({ updateFieldAppearances: false })
}

function xmpText(doc: PDFDocument): string {
  const s = doc.catalog.lookup(N('Metadata'))
  if (!(s instanceof PDFRawStream)) return ''
  try { return new TextDecoder().decode(s.getContents()) } catch { return '' }
}

function stripMetadata(doc: PDFDocument) {
  doc.context.trailerInfo.Info = doc.context.register(doc.context.obj({}))
  doc.catalog.delete(N('Metadata'))
  doc.catalog.delete(N('PieceInfo'))
  for (const p of doc.getPages()) { p.node.delete(N('Metadata')); p.node.delete(N('PieceInfo')) }
  // Image / form XObjects can carry their own XMP.
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFStream && obj.dict.get(N('Type')) !== N('Metadata')) obj.dict.delete(N('Metadata'))
  }
}

// ---------------------------------------------------------------- privacy

export type PrivacyReport = {
  metadata: { key: string; value: string }[]
  xmp: boolean
  javascript: number
  attachments: { name: string; size: number }[]
  /** Saved versions in the file; more than 1 means older contents may be recoverable. */
  revisions: number
  comments: number
  formFields: number
  hiddenLayers: boolean
  externalLinks: string[]
  thumbnails: number
}

const isJsAction = (o: PDFObject | undefined, doc: PDFDocument): boolean => {
  const d = o instanceof PDFRef ? doc.context.lookup(o) : o
  return d instanceof PDFDict && (d.get(N('S')) === N('JavaScript') || d.has(N('JS')))
}

function allDicts(doc: PDFDocument): PDFDict[] {
  const out: PDFDict[] = []
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict) out.push(obj)
    else if (obj instanceof PDFStream) out.push(obj.dict)
  }
  return out
}

/** Leaves of a name tree: [name, value] pairs. */
function nameTree(doc: PDFDocument, root: PDFDict | undefined, out: [string, PDFObject][] = [], depth = 0): [string, PDFObject][] {
  if (!root || depth > 32) return out
  const names = root.lookup(N('Names'))
  if (names instanceof PDFArray) for (let i = 0; i + 1 < names.size(); i += 2) out.push([decode(names.lookup(i)), names.get(i + 1)])
  const kids = root.lookup(N('Kids'))
  if (kids instanceof PDFArray) kids.asArray().forEach((k) => nameTree(doc, doc.context.lookup(k) as PDFDict, out, depth + 1))
  return out
}

/** Count saved versions: each incremental update ends with its own %%EOF (linearised files add one). */
export function countRevisions(bytes: Uint8Array): number {
  const s = new TextDecoder('latin1').decode(bytes)
  let n = 0
  for (let i = s.indexOf('%%EOF'); i >= 0; i = s.indexOf('%%EOF', i + 5)) n++
  if (/\/Linearized\s/.test(s.slice(0, 2048))) n--
  return Math.max(1, n)
}

const COMMENT_TYPES = new Set(['Text', 'FreeText', 'Highlight', 'Underline', 'Squiggly', 'StrikeOut', 'Square', 'Circle', 'Line', 'Polygon', 'PolyLine', 'Ink', 'Stamp', 'Caret', 'Popup', 'Sound', 'Redact'])

export async function scanPrivacy(bytes: Uint8Array): Promise<PrivacyReport> {
  const doc = await loadPdf(bytes)
  const info = infoDict(doc)
  const metadata = info ? info.keys().map((k) => ({ key: k.decodeText(), value: decode(info.lookup(k)) })).filter((e) => e.value && e.key !== 'Trapped') : []
  const dicts = allDicts(doc)
  let javascript = 0
  for (const d of dicts) if (d.get(N('S')) === N('JavaScript') || (d.has(N('JS')) && !d.has(N('Type')))) javascript++
  const names = doc.catalog.lookup(N('Names'))
  if (names instanceof PDFDict) {
    const js = names.lookup(N('JavaScript'))
    if (js instanceof PDFDict && javascript === 0) javascript += nameTree(doc, js).length
  }
  const attachments: PrivacyReport['attachments'] = []
  const fileSize = (spec: PDFObject | undefined, name: string) => {
    const fs = spec instanceof PDFRef ? doc.context.lookup(spec) : spec
    if (!(fs instanceof PDFDict)) return
    const ef = fs.lookup(N('EF'))
    const stream = ef instanceof PDFDict ? ef.lookup(N('F')) ?? ef.lookup(N('UF')) : undefined
    const params = stream instanceof PDFStream ? stream.dict.lookup(N('Params')) : undefined
    const size = params instanceof PDFDict ? params.lookup(N('Size')) : undefined
    const label = name || decode(fs.lookup(N('UF'))) || decode(fs.lookup(N('F')))
    attachments.push({ name: label, size: size instanceof PDFNumber ? size.asNumber() : stream instanceof PDFRawStream ? stream.getContentsSize() : 0 })
  }
  if (names instanceof PDFDict) {
    const ef = names.lookup(N('EmbeddedFiles'))
    if (ef instanceof PDFDict) for (const [n, v] of nameTree(doc, ef)) fileSize(v, n)
  }
  let comments = 0
  const externalLinks = new Set<string>()
  for (const p of doc.getPages()) {
    const annots = p.node.lookup(N('Annots'))
    if (!(annots instanceof PDFArray)) continue
    for (const a of annots.asArray()) {
      const d = doc.context.lookup(a)
      if (!(d instanceof PDFDict)) continue
      const sub = (d.get(N('Subtype')) as PDFName | undefined)?.decodeText() ?? ''
      if (COMMENT_TYPES.has(sub)) comments++
      if (sub === 'FileAttachment') fileSize(d.get(N('FS')), '')
      const act = d.lookup(N('A'))
      if (act instanceof PDFDict && act.get(N('S')) === N('URI')) externalLinks.add(decode(act.lookup(N('URI'))))
    }
  }
  const acro = doc.catalog.lookup(N('AcroForm'))
  const fields = acro instanceof PDFDict ? acro.lookup(N('Fields')) : undefined
  return {
    metadata, xmp: doc.catalog.has(N('Metadata')) || dicts.some((d) => d.get(N('Type')) === N('Metadata')),
    javascript, attachments, revisions: countRevisions(bytes), comments,
    formFields: fields instanceof PDFArray ? fields.size() : 0,
    hiddenLayers: doc.catalog.has(N('OCProperties')),
    externalLinks: [...externalLinks].filter(Boolean),
    thumbnails: doc.getPages().filter((p) => p.node.has(N('Thumb'))).length,
  }
}

/** Remove every script: document-level, open actions, trigger (AA) and link/field actions. */
export function stripJavaScript(doc: PDFDocument) {
  for (const d of allDicts(doc)) {
    d.delete(N('AA'))
    for (const k of ['A', 'OpenAction', 'Next']) if (isJsAction(d.get(N(k)), doc)) d.delete(N(k))
  }
  const names = doc.catalog.lookup(N('Names'))
  if (names instanceof PDFDict) names.delete(N('JavaScript'))
}

export type CleanOpts = { metadata: boolean; javascript: boolean; attachments: boolean; comments: boolean; links: boolean; layers: boolean; thumbnails: boolean }

/** Remove what the user chose, then let qpdf rewrite the file so older versions are gone. */
export async function cleanPrivacy(bytes: Uint8Array, o: CleanOpts): Promise<Uint8Array> {
  const doc = await loadPdf(bytes)
  if (o.metadata) stripMetadata(doc)
  if (o.javascript) stripJavaScript(doc)
  if (o.attachments) {
    const names = doc.catalog.lookup(N('Names'))
    if (names instanceof PDFDict) names.delete(N('EmbeddedFiles'))
    doc.catalog.delete(N('Collection'))
  }
  for (const p of doc.getPages()) {
    const annots = p.node.lookup(N('Annots'))
    if (annots instanceof PDFArray) {
      const keep = annots.asArray().filter((a) => {
        const d = doc.context.lookup(a)
        if (!(d instanceof PDFDict)) return false
        const sub = (d.get(N('Subtype')) as PDFName | undefined)?.decodeText() ?? ''
        if (o.comments && COMMENT_TYPES.has(sub)) return false
        if (o.attachments && sub === 'FileAttachment') return false
        if (o.links && sub === 'Link') {
          const act = d.lookup(N('A'))
          if (act instanceof PDFDict && act.get(N('S')) === N('URI')) return false
        }
        return true
      })
      if (keep.length) p.node.set(N('Annots'), doc.context.obj(keep))
      else p.node.delete(N('Annots'))
    }
    if (o.thumbnails) p.node.delete(N('Thumb'))
  }
  if (o.layers) doc.catalog.delete(N('OCProperties'))
  const saved = await doc.save({ useObjectStreams: false, updateFieldAppearances: false })
  const r = await runQpdf(saved, (i, out) => [i, '--object-streams=generate', out])
  if (!r.output) throw new Error(`qpdf failed: ${r.stderr}`)
  return r.output
}

// ---------------------------------------------------------------- size

export type SizeCategory = 'images' | 'fonts' | 'content' | 'metadata' | 'attachments' | 'forms' | 'other'
export type SizeReport = {
  total: number
  categories: Record<SizeCategory, number>
  images: { pages: number[]; width: number; height: number; filter: string; bytes: number }[]
  fonts: { name: string; bytes: number; pages: number }[]
  revisions: number
  pageCount: number
}

const streamSize = (s: PDFStream) => (s instanceof PDFRawStream ? s.getContentsSize() : s.getContentsSize?.() ?? 0)

/** Where the bytes of a PDF go: images, fonts, page content, metadata, attachments … */
export async function analyzeSize(bytes: Uint8Array): Promise<SizeReport> {
  const doc = await loadPdf(bytes)
  const ctx = doc.context
  const cats: Record<SizeCategory, number> = { images: 0, fonts: 0, content: 0, metadata: 0, attachments: 0, forms: 0, other: 0 }

  const contentRefs = new Set<PDFRef>()
  const imagePages = new Map<PDFRef, Set<number>>()
  const fontFileOwner = new Map<PDFRef, { name: string; pages: Set<number> }>()
  const pages = doc.getPages()

  const visitResources = (res: PDFDict | undefined, pi: number, depth = 0) => {
    if (!res || depth > 8) return
    const xo = res.lookup(N('XObject'))
    if (xo instanceof PDFDict) {
      for (const [, v] of xo.entries()) {
        if (!(v instanceof PDFRef)) continue
        const s = ctx.lookup(v)
        if (!(s instanceof PDFStream)) continue
        if (s.dict.get(N('Subtype')) === N('Image')) {
          if (!imagePages.has(v)) imagePages.set(v, new Set())
          imagePages.get(v)!.add(pi)
        } else visitResources(s.dict.lookup(N('Resources')) as PDFDict | undefined, pi, depth + 1)
      }
    }
    const fonts = res.lookup(N('Font'))
    if (fonts instanceof PDFDict) {
      for (const [, v] of fonts.entries()) {
        const f = ctx.lookup(v)
        if (!(f instanceof PDFDict)) continue
        const descendants = f.lookup(N('DescendantFonts'))
        const fd = (descendants instanceof PDFArray ? (ctx.lookup(descendants.get(0)) as PDFDict | undefined) : f)?.lookup(N('FontDescriptor'))
        if (!(fd instanceof PDFDict)) continue
        for (const k of ['FontFile', 'FontFile2', 'FontFile3']) {
          const ref = fd.get(N(k))
          if (!(ref instanceof PDFRef)) continue
          const name = ((f.get(N('BaseFont')) as PDFName | undefined)?.decodeText() ?? '?').replace(/^[A-Z]{6}\+/, '')
          if (!fontFileOwner.has(ref)) fontFileOwner.set(ref, { name, pages: new Set() })
          fontFileOwner.get(ref)!.pages.add(pi)
        }
      }
    }
  }

  pages.forEach((p, pi) => {
    const c = p.node.get(N('Contents'))
    if (c instanceof PDFRef) contentRefs.add(c)
    const arr = p.node.lookup(N('Contents'))
    if (arr instanceof PDFArray) arr.asArray().forEach((r) => r instanceof PDFRef && contentRefs.add(r))
    visitResources(p.node.Resources(), pi)
  })

  const images: SizeReport['images'] = []
  const fonts: SizeReport['fonts'] = []
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFStream)) { cats.other += obj.sizeInBytes(); continue }
    const size = streamSize(obj) + obj.dict.sizeInBytes()
    const type = obj.dict.get(N('Type'))
    const sub = obj.dict.get(N('Subtype'))
    if (sub === N('Image')) {
      cats.images += size
      const num = (k: string) => (obj.dict.lookup(N(k)) as PDFNumber | undefined)?.asNumber?.() ?? 0
      const f = obj.dict.lookup(N('Filter'))
      const filter = f instanceof PDFName ? f.decodeText() : f instanceof PDFArray ? f.asArray().map((x) => (x as PDFName).decodeText()).join('+') : 'none'
      // Soft masks belong to the image that uses them; list only images placed on pages.
      if (imagePages.has(ref)) images.push({ pages: [...imagePages.get(ref)!].map((x) => x + 1), width: num('Width'), height: num('Height'), filter, bytes: size })
    } else if (fontFileOwner.has(ref)) {
      cats.fonts += size
      const o = fontFileOwner.get(ref)!
      fonts.push({ name: o.name, bytes: size, pages: o.pages.size })
    } else if (contentRefs.has(ref)) cats.content += size
    else if (type === N('Metadata')) cats.metadata += size
    else if (type === N('EmbeddedFile')) cats.attachments += size
    else if (sub === N('Form')) cats.forms += size
    else cats.other += size
  }
  images.sort((a, b) => b.bytes - a.bytes)
  fonts.sort((a, b) => b.bytes - a.bytes)
  const counted = Object.values(cats).reduce((s, v) => s + v, 0)
  // Cross-reference tables, old versions and whitespace.
  cats.other += Math.max(0, bytes.byteLength - counted)
  return { total: bytes.byteLength, categories: cats, images, fonts, revisions: countRevisions(bytes), pageCount: pages.length }
}
