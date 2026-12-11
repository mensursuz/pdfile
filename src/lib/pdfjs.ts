import type { PDFDocumentProxy } from 'pdfjs-dist'
import { blockRect, groupTextItems, type RawItem, type TextBlock } from '@/lib/text/blocks'
// Bundled with the site — never loaded from a CDN.
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

// pdf.js (~400 KB) loads on first use, not with every tool page.
let lib: Promise<typeof import('pdfjs-dist')> | undefined
const loadPdfjs = () => (lib ??= import('pdfjs-dist').then((m) => {
  m.GlobalWorkerOptions.workerSrc = workerUrl
  return m
}))

/** Fetch pdf.js once the page is idle, so it is ready by the time a file is chosen. */
export function warmUpPdfjs() {
  const go = () => void loadPdfjs().catch(() => { lib = undefined })
  if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 4000 })
  else setTimeout(go, 1500)
}

const VENDOR = `${import.meta.env.BASE_URL}vendor/pdfjs/`
/** Options so pdf.js loads fonts, CMaps and decoders from our own origin. */
export const pdfjsAssets = {
  standardFontDataUrl: `${VENDOR}standard_fonts/`,
  cMapUrl: `${VENDOR}cmaps/`,
  cMapPacked: true,
  wasmUrl: `${VENDOR}wasm/`,
}

type Task = { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> }
const docs = new Map<string, Task>()

/** Open (and cache by id) a pdf.js document. pdf.js takes ownership of the buffer, so pass a copy. */
export function openDoc(id: string, bytes: Uint8Array): Promise<PDFDocumentProxy> {
  let task = docs.get(id)
  if (!task) {
    const loading = loadPdfjs().then((m) => m.getDocument({ data: bytes.slice(), enableXfa: false, ...pdfjsAssets }))
    task = { promise: loading.then((t) => t.promise), destroy: () => loading.then((t) => t.destroy()) }
    docs.set(id, task)
  }
  return task.promise
}

export function closeDoc(id: string) {
  const task = docs.get(id)
  docs.delete(id)
  void task?.destroy().catch(() => {})
}

// Render at most a few thumbnails at a time so 500-page files don't stall the page.
const MAX_CONCURRENT = 3
let active = 0
const queue: Array<() => void> = []
async function limited<T>(job: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((r) => queue.push(r))
  active++
  try { return await job() } finally { active--; queue.shift()?.() }
}

const thumbs = new Map<string, Promise<string>>()

/** Object URL of a JPEG thumbnail `width` CSS px wide (rendered at 2x for sharpness). */
export function renderThumbnail(id: string, bytes: Uint8Array, pageIndex: number, width: number): Promise<string> {
  const key = `${id}:${pageIndex}:${width}`
  let p = thumbs.get(key)
  if (!p) {
    p = limited(async () => {
      const doc = await openDoc(id, bytes)
      const page = await doc.getPage(pageIndex + 1)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: (width * 2) / Math.max(base.width, base.height) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, viewport }).promise
      page.cleanup()
      const blob = await new Promise<Blob>((res, rej) =>
        canvas.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/jpeg', 0.8),
      )
      return URL.createObjectURL(blob)
    })
    thumbs.set(key, p)
    p.catch(() => thumbs.delete(key))
  }
  return p
}

export function releaseThumbnails(id: string) {
  for (const [key, p] of thumbs) {
    if (key.startsWith(`${id}:`)) {
      thumbs.delete(key)
      void p.then(URL.revokeObjectURL, () => {})
    }
  }
  closeDoc(id)
}

/** Visual (rotation applied) size of a page in pt. */
export async function pageSize(id: string, bytes: Uint8Array, pageIndex: number): Promise<{ width: number; height: number }> {
  const doc = await openDoc(id, bytes)
  const vp = (await doc.getPage(pageIndex + 1)).getViewport({ scale: 1 })
  return { width: vp.width, height: vp.height }
}

export type PageBlock = TextBlock & { rect: { x: number; y: number; w: number; h: number }; /** CSS font-family: the PDF's own font (loaded by pdf.js when the page is drawn), then its generic family. */ font?: string }

/** Editable text blocks of a page, with their visual boxes. */
export async function pageTextBlocks(id: string, bytes: Uint8Array, pageIndex: number): Promise<PageBlock[]> {
  const doc = await openDoc(id, bytes)
  const page = await doc.getPage(pageIndex + 1)
  const vp = page.getViewport({ scale: 1 })
  const tc = await page.getTextContent()
  const items = (tc.items as (RawItem & { fontName?: string })[]).filter((i) => 'str' in i)
  const styles = tc.styles as Record<string, { fontFamily?: string }>
  const fontAt = (o: [number, number]) => {
    let best: (typeof items)[number] | undefined, d = Infinity
    for (const i of items) {
      const dd = Math.hypot(i.transform[4] - o[0], i.transform[5] - o[1])
      if (dd < d) { d = dd; best = i }
    }
    const name = best?.fontName
    return name ? `"${name}", ${styles[name]?.fontFamily ?? 'sans-serif'}` : undefined
  }
  return groupTextItems(items).map((b) => ({ ...b, font: fontAt(b.origin), rect: blockRect(b, (x, y) => vp.convertToViewportPoint(x, y)) }))
}
