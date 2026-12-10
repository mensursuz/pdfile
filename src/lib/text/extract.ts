import { openDoc } from '@/lib/pdfjs'
import type { LoadedPdf } from '@/lib/files'
import { itemsToLines, type Line, type TextItem } from './layout'
import { throwIfAborted, type Progress } from '@/hooks/useJob'

type PdfJsItem = { str: string; transform: number[]; width: number; height: number; hasEOL: boolean }

/** Text lines of every page via pdf.js. */
export async function extractLines(pdf: LoadedPdf, progress: Progress, signal: AbortSignal): Promise<Line[][]> {
  const doc = await openDoc(pdf.id, pdf.bytes)
  const pages: Line[][] = []
  for (let i = 1; i <= doc.numPages; i++) {
    throwIfAborted(signal)
    const page = await doc.getPage(i)
    const content = await page.getTextContent()
    const items: TextItem[] = (content.items as PdfJsItem[])
      .filter((it) => 'str' in it)
      .map((it) => ({
        str: it.str,
        x: it.transform[4],
        y: it.transform[5],
        width: it.width,
        height: it.height || Math.hypot(it.transform[2], it.transform[3]),
        hasEOL: it.hasEOL,
      }))
    pages.push(itemsToLines(items))
    page.cleanup()
    progress(i / doc.numPages)
  }
  return pages
}
