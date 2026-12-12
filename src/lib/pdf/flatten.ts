import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRef, PDFStream, PDFOperator, PDFOperatorNames as Ops, type PDFDocument, type PDFPage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { loadPdf } from './load'
import { stripJavaScript } from './inspect'

const N = (s: string) => PDFName.of(s)
const num = (o: unknown, d = 0) => (o instanceof PDFNumber ? o.asNumber() : d)

export type FlattenOpts = { forms: boolean; annotations: boolean; javascript: boolean }
export type FlattenResult = { bytes: Uint8Array; fields: number; annotations: number }

// Annotation flags (PDF 32000 12.5.3).
const HIDDEN = 1 << 1
const NO_VIEW = 1 << 5
const INVISIBLE = 1 << 0

/** The normal appearance stream of an annotation (for check boxes, the one for the current state). */
function normalAppearance(doc: PDFDocument, annot: PDFDict): PDFRef | undefined {
  const ap = annot.lookup(N('AP'))
  if (!(ap instanceof PDFDict)) return undefined
  const n = ap.get(N('N'))
  const resolved = doc.context.lookup(n)
  if (resolved instanceof PDFStream) return n instanceof PDFRef ? n : doc.context.register(resolved)
  if (resolved instanceof PDFDict) {
    const as = annot.get(N('AS'))
    const state = as instanceof PDFName ? resolved.get(as) : undefined
    if (state instanceof PDFRef) return state
  }
  return undefined
}

/**
 * Draw an annotation's appearance into the page content, as a viewer would show it
 * (PDF 32000 12.5.5: the transformed BBox is fitted to Rect). Returns false if it has none.
 */
function bake(doc: PDFDocument, page: PDFPage, annot: PDFDict, name: string): boolean {
  const flags = num(annot.lookup(N('F')))
  if (flags & (HIDDEN | NO_VIEW | INVISIBLE)) return true // nothing visible: just drop it
  const ref = normalAppearance(doc, annot)
  const rect = annot.lookup(N('Rect'))
  if (!ref || !(rect instanceof PDFArray)) return false
  const stream = doc.context.lookup(ref) as PDFStream
  const bboxArr = stream.dict.lookup(N('BBox'))
  if (!(bboxArr instanceof PDFArray)) return false
  const [x1, y1, x2, y2] = rect.asArray().map((v) => num(v))
  const [bx1, by1, bx2, by2] = bboxArr.asArray().map((v) => num(v))
  const m = stream.dict.lookup(N('Matrix'))
  const [a, b, c, d, e, f] = m instanceof PDFArray ? m.asArray().map((v) => num(v)) : [1, 0, 0, 1, 0, 0]
  const pts = [[bx1, by1], [bx2, by1], [bx1, by2], [bx2, by2]].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f])
  const tx1 = Math.min(...pts.map((p) => p[0])), tx2 = Math.max(...pts.map((p) => p[0]))
  const ty1 = Math.min(...pts.map((p) => p[1])), ty2 = Math.max(...pts.map((p) => p[1]))
  const rx = Math.min(x1, x2), ry = Math.min(y1, y2)
  const sx = tx2 > tx1 ? Math.abs(x2 - x1) / (tx2 - tx1) : 1
  const sy = ty2 > ty1 ? Math.abs(y2 - y1) / (ty2 - ty1) : 1
  // Appearance streams need a Type/Subtype to be used with Do.
  stream.dict.set(N('Type'), N('XObject'))
  stream.dict.set(N('Subtype'), N('Form'))
  const key = page.node.newXObject(name, ref)
  page.pushOperators(
    PDFOperator.of(Ops.PushGraphicsState),
    PDFOperator.of(Ops.ConcatTransformationMatrix, [sx, 0, 0, sy, rx - tx1 * sx, ry - ty1 * sy].map((v) => PDFNumber.of(v))),
    PDFOperator.of(Ops.DrawObject, [key]),
    PDFOperator.of(Ops.PopGraphicsState),
  )
  return true
}

/** Bake form fields and/or annotations into the page so they can no longer be changed; optionally remove scripts. */
export async function flattenPdf(bytes: Uint8Array, o: FlattenOpts, fontBytes?: Uint8Array): Promise<FlattenResult> {
  const doc = await loadPdf(bytes)
  let fields = 0
  let annotations = 0
  if (o.forms) {
    const form = doc.getForm()
    fields = form.getFields().length
    // Rebuild stale appearances (NeedAppearances) with a Unicode font, if we can.
    if (fields && fontBytes) {
      try {
        doc.registerFontkit(fontkit)
        form.updateFieldAppearances(await doc.embedFont(fontBytes, { subset: false }))
      } catch { /* keep the existing appearances */ }
    }
  }
  if (o.javascript) stripJavaScript(doc)
  let seq = 0
  for (const page of doc.getPages()) {
    const annots = page.node.lookup(N('Annots'))
    if (!(annots instanceof PDFArray)) continue
    // Wrap the existing content so its graphics state can't leak into what we add.
    let wrapped = false
    const keep: PDFRef[] = []
    for (const r of annots.asArray()) {
      const d = doc.context.lookup(r)
      if (!(d instanceof PDFDict) || !(r instanceof PDFRef)) continue
      const sub = (d.get(N('Subtype')) as PDFName | undefined)?.decodeText()
      const isWidget = sub === 'Widget'
      const want = isWidget ? o.forms : o.annotations && sub !== 'Link' && sub !== 'Popup'
      if (sub === 'Popup' && o.annotations) continue // goes with its parent
      if (!want) { keep.push(r); continue }
      if (!wrapped) {
        const contents = page.node.get(N('Contents'))
        const before = doc.context.register(doc.context.stream('q\n'))
        const after = doc.context.register(doc.context.stream('\nQ\n'))
        const list = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : []
        page.node.set(N('Contents'), doc.context.obj([before, ...list, after]))
        wrapped = true
      }
      if (bake(doc, page, d, `Flat${seq++}`)) { if (!isWidget) annotations++ }
      else if (!isWidget) annotations++ // no appearance: nothing to show, drop it
    }
    if (keep.length) page.node.set(N('Annots'), doc.context.obj(keep))
    else page.node.delete(N('Annots'))
  }
  if (o.forms) doc.catalog.delete(N('AcroForm'))
  return { bytes: await doc.save({ updateFieldAppearances: false }), fields, annotations }
}
