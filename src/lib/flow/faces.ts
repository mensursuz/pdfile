import type { Face } from '@/lib/fonts'
import type { Block, Family, FlowDoc, Style } from './types'

export type FaceSet = Partial<Record<Face, Uint8Array>>

const HEAD_BOLD = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])

/** The bundled face for a run's style (mono has no italic: it is slanted instead). */
export function faceOf(st: Style | undefined, family: Family = 'sans'): Face {
  const fam = st?.mono ? 'mono' : st?.family ?? family
  if (fam === 'mono') return st?.bold ? 'mono-b' : 'mono'
  const s = (st?.bold ? 'b' : '') + (st?.italic ? 'i' : '')
  return (s ? `${fam}-${s}` : fam) as Face
}

/** Every face a document needs, so only those are loaded and embedded. */
export function facesUsed(flow: FlowDoc): Face[] {
  const out = new Set<Face>(['sans'])
  const fam = flow.family ?? 'sans'
  const walk = (blocks: Block[] | undefined) => {
    for (const b of blocks ?? []) {
      if (b.kind === 'para') {
        const bold = HEAD_BOLD.has(b.tag)
        const italic = b.tag === 'quote'
        out.add(faceOf({ bold }, fam))
        for (const i of b.inlines) out.add(faceOf({ ...i.style, bold: i.style?.bold || bold, italic: i.style?.italic || italic, mono: i.style?.mono || b.tag === 'pre' }, fam))
      } else if (b.kind === 'chart') {
        out.add(faceOf({}, fam)); out.add(faceOf({ bold: true }, fam))
      } else if (b.kind === 'table') {
        for (const r of b.rows) for (const c of r.cells) {
          if (c.header || r.header) for (const x of c.blocks) if (x.kind === 'para') for (const i of x.inlines) out.add(faceOf({ ...i.style, bold: true }, fam))
          walk(c.blocks)
        }
      }
    }
  }
  for (const part of [flow.blocks, flow.header, flow.footer, flow.firstHeader, flow.firstFooter]) walk(part)
  return [...out]
}

/** serif / sans / mono from a font's name (Word, Excel, PowerPoint font names). */
export function familyOf(name: string | undefined | null): Family | undefined {
  if (!name) return
  if (/mono|courier|consol|code|typewriter|menlo|lucida console/i.test(name)) return 'mono'
  if (/sans|arial|helvet|verdana|tahoma|calibri|segoe|roboto|open|lato|aptos|candara|corbel|gill|trebuchet|century gothic|franklin|futura|montserrat|inter|noto sans/i.test(name)) return 'sans'
  if (/times|serif|roman|georgia|garamond|cambria|book|minion|palatino|baskerville|caslon|didot|bodoni|charter|constantia|sylfaen|batang|mincho|song/i.test(name)) return 'serif'
  return 'sans'
}
