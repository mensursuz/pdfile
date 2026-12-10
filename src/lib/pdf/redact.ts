import { PDFArray, PDFDict, PDFName, PDFRef, type PDFDocument, type PDFPage } from 'pdf-lib'
import { loadPdf } from './load'
import { runQpdf } from '@/lib/qpdf'

const N = (s: string) => PDFName.of(s)

/** A page whose content is replaced by a flat image (already with the boxes burnt in). */
export type FlatPage = { index: number; jpg: Uint8Array; width: number; height: number }

/**
 * Remove every field (and widget) whose reference is in `gone` from the AcroForm tree,
 * so form values from redacted pages don't survive in the file.
 */
function dropFields(doc: PDFDocument, gone: Set<PDFRef>) {
  const acro = doc.catalog.lookupMaybe(N('AcroForm'), PDFDict)
  if (!acro || !gone.size) return
  const prune = (arr: PDFArray): boolean => {
    for (let i = arr.size() - 1; i >= 0; i--) {
      const ref = arr.get(i)
      const node = doc.context.lookup(ref)
      let empty = false
      if (node instanceof PDFDict) {
        const kids = node.lookupMaybe(N('Kids'), PDFArray)
        if (kids) empty = prune(kids)
      }
      if ((ref instanceof PDFRef && gone.has(ref)) || empty) arr.remove(i)
    }
    return arr.size() === 0
  }
  const fields = acro.lookupMaybe(N('Fields'), PDFArray)
  if (fields) prune(fields)
}

/** Replace the page's content in place (the page object, and so links/bookmarks to it, stay). */
function flatten(doc: PDFDocument, page: PDFPage, flat: FlatPage) {
  const node = page.node
  for (const k of ['Contents', 'Resources', 'Annots', 'BleedBox', 'TrimBox', 'ArtBox',
    'Group', 'Thumb', 'PieceInfo', 'StructParents', 'B', 'Tabs', 'AA', 'Metadata', 'UserUnit', 'VP']) node.delete(N(k))
  // Rotate/CropBox are inheritable: set them, don't just delete.
  const box = doc.context.obj([0, 0, flat.width, flat.height])
  node.set(N('MediaBox'), box)
  node.set(N('CropBox'), box)
  node.set(N('Rotate'), doc.context.obj(0))
}

/**
 * Truly redact: each listed page becomes a single image (rendered with black boxes by the
 * caller), its text, vector content, annotations and form values are dropped, and the file
 * is rewritten by qpdf so no unreferenced old objects or earlier revisions survive.
 * `clean` also removes metadata, bookmarks, attachments, scripts and all annotations.
 */
export async function applyRedactions(bytes: Uint8Array, pages: FlatPage[], opts: { clean: boolean }): Promise<Uint8Array> {
  const doc = await loadPdf(bytes)
  const all = doc.getPages()
  const goneAnnots = new Set<PDFRef>()
  const collectAnnots = (p: PDFPage) => {
    const annots = p.node.lookupMaybe(N('Annots'), PDFArray)
    annots?.asArray().forEach((a) => a instanceof PDFRef && goneAnnots.add(a))
  }

  for (const flat of pages) {
    const page = all[flat.index]
    if (!page) continue
    collectAnnots(page)
    const image = await doc.embedJpg(flat.jpg)
    flatten(doc, page, flat)
    page.drawImage(image, { x: 0, y: 0, width: flat.width, height: flat.height })
  }

  // Tagged-PDF structure can hold the original text (ActualText/Alt): always drop it.
  doc.catalog.delete(N('StructTreeRoot'))
  doc.catalog.delete(N('MarkInfo'))

  if (opts.clean) {
    for (const p of all) { collectAnnots(p); p.node.delete(N('Annots')); p.node.delete(N('PieceInfo')); p.node.delete(N('Thumb')) }
    for (const k of ['Metadata', 'Outlines', 'Names', 'OpenAction', 'AA', 'PieceInfo', 'AcroForm', 'Dests', 'Threads', 'SpiderInfo', 'Collection']) doc.catalog.delete(N(k))
    doc.context.trailerInfo.Info = doc.context.register(doc.context.obj({}))
    doc.catalog.set(N('PageMode'), N('UseNone'))
  } else {
    dropFields(doc, goneAnnots)
  }

  const saved = await doc.save({ useObjectStreams: false, updateFieldAppearances: false })
  // qpdf writes only objects reachable from the trailer: the old page content is gone for good.
  const r = await runQpdf(saved, (i, o) => [i, '--object-streams=generate', '--compress-streams=y', o])
  if (!r.output) throw new Error(`qpdf failed: ${r.stderr}`)
  return r.output
}
