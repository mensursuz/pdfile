import { readFileSync } from 'node:fs'
import { join } from 'node:path'
// Node build of pdf.js — reads back what we wrote, as a viewer would.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

export type PlacedText = { str: string; x: number; y: number; width: number }

/** Text per page in *viewport* coordinates (rotation applied, origin top-left). */
export async function pageTexts(bytes: Uint8Array): Promise<PlacedText[][]> {
  const task = getDocument({
    data: bytes.slice(),
    disableFontFace: true,
    standardFontDataUrl: join(__dirname, '..', '..', 'node_modules', 'pdfjs-dist', 'standard_fonts') + '/',
  })
  const doc = await task.promise
  const out: PlacedText[][] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const vp = page.getViewport({ scale: 1 })
    const tc = await page.getTextContent()
    out.push(
      (tc.items as { str: string; transform: number[]; width: number }[])
        .filter((t) => t.str?.trim())
        .map((t) => {
          const [x, y] = vp.convertToViewportPoint(t.transform[4], t.transform[5])
          return { str: t.str, x, y, width: t.width }
        }),
    )
  }
  await task.destroy()
  return out
}

export const fontBytes = (name = 'NotoSans-Regular.ttf') =>
  new Uint8Array(readFileSync(join(__dirname, '..', 'assets', 'fonts', name)))
