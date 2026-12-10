import { openDoc } from './pdfjs'
import { clampScale } from './render-math'
import type { LoadedPdf } from './files'

export type RenderOpts = { format: 'jpg' | 'png'; dpi: number; quality: number; background?: string }

/** Render one page to an image canvas at `dpi` (clamped to canvas limits). */
export async function renderPageCanvas(pdf: LoadedPdf, index: number, dpi: number): Promise<{ canvas: HTMLCanvasElement; reduced: boolean }> {
  const doc = await openDoc(pdf.id, pdf.bytes)
  const page = await doc.getPage(index + 1)
  const base = page.getViewport({ scale: 1 })
  const want = dpi / 72
  const scale = clampScale(base.width, base.height, want)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvas, canvasContext: ctx, viewport }).promise
  page.cleanup()
  return { canvas, reduced: scale < want - 1e-6 }
}

export async function renderPage(pdf: LoadedPdf, index: number, opts: RenderOpts): Promise<{ bytes: Uint8Array; reduced: boolean }> {
  const { canvas, reduced } = await renderPageCanvas(pdf, index, opts.dpi)
  const type = opts.format === 'png' ? 'image/png' : 'image/jpeg'
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), type, opts.quality))
  canvas.width = canvas.height = 0 // free memory early (Safari)
  return { bytes: new Uint8Array(await blob.arrayBuffer()), reduced }
}
