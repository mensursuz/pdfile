import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist'
// Bundled with the site — never loaded from a CDN.
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const VENDOR = `${import.meta.env.BASE_URL}vendor/pdfjs/`
/** Options so pdf.js loads fonts, CMaps and decoders from our own origin. */
export const pdfjsAssets = {
  standardFontDataUrl: `${VENDOR}standard_fonts/`,
  cMapUrl: `${VENDOR}cmaps/`,
  cMapPacked: true,
  wasmUrl: `${VENDOR}wasm/`,
}

const docs = new Map<string, PDFDocumentLoadingTask>()

/** Open (and cache by id) a pdf.js document. pdf.js takes ownership of the buffer, so pass a copy. */
export function openDoc(id: string, bytes: Uint8Array): Promise<PDFDocumentProxy> {
  let task = docs.get(id)
  if (!task) {
    task = pdfjs.getDocument({ data: bytes.slice(), enableXfa: false, ...pdfjsAssets })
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
