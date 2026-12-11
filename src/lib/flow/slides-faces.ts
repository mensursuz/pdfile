import type { Face } from '@/lib/fonts'
import { faceOf } from './faces'
import type { Deck, SlideText } from './slides'

/** Faces a deck's text uses. */
export function deckFaces(deck: Deck): Face[] {
  const out = new Set<Face>(['sans'])
  const text = (t?: SlideText) => t?.paras.forEach((p) => p.inlines.forEach((i) => out.add(faceOf(i.style))))
  for (const s of deck.slides) for (const sh of s.shapes) { text(sh.text); if (sh.chart) out.add('sans-b'); sh.table?.rows.forEach((r) => r.cells.forEach((c) => text(c.text))) }
  return [...out]
}
