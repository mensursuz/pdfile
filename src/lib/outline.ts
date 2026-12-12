import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { SectionStart } from './pdf/split-modes'

type OutlineNode = { title: string; dest: string | unknown[] | null; items: OutlineNode[] }

export type Bookmark = SectionStart & { level: number }

/** Bookmarks (outline) with their 0-based target pages, depth-first, up to `maxLevel` (1 = top level). */
export async function readBookmarks(doc: PDFDocumentProxy, maxLevel = 3): Promise<Bookmark[]> {
  const outline = (await doc.getOutline()) as OutlineNode[] | null
  if (!outline) return []
  const out: Bookmark[] = []
  const pageOf = async (dest: OutlineNode['dest']): Promise<number> => {
    try {
      const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest
      if (!Array.isArray(explicit) || !explicit.length) return -1
      const ref = explicit[0]
      if (typeof ref === 'number') return ref
      return await doc.getPageIndex(ref as Parameters<PDFDocumentProxy['getPageIndex']>[0])
    } catch { return -1 }
  }
  const walk = async (nodes: OutlineNode[], level: number) => {
    for (const n of nodes) {
      const page = await pageOf(n.dest)
      if (page >= 0) out.push({ title: n.title, page, level })
      if (level < maxLevel && n.items?.length) await walk(n.items, level + 1)
    }
  }
  await walk(outline, 1)
  return out
}

/** For each page, whether its text contains `needle` (already normalised). */
export async function pagesContaining(doc: PDFDocumentProxy, needle: string, norm: (s: string) => string, signal?: AbortSignal): Promise<boolean[]> {
  const hits: boolean[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const page = await doc.getPage(i)
    const tc = await page.getTextContent()
    const text = (tc.items as { str?: string; hasEOL?: boolean }[]).map((t) => (t.str ?? '') + (t.hasEOL ? ' ' : '')).join('')
    hits.push(norm(text).includes(needle))
    page.cleanup()
  }
  return hits
}
