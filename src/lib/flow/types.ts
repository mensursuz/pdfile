// A small document model that Word, HTML and Excel files are converted to
// (on the main thread, where DOMParser exists) before the worker lays it out as PDF.

export type Style = {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  /** #rrggbb */
  color?: string
  /** Font size in pt; defaults from the paragraph kind. */
  size?: number
  /** http(s) or mailto link. */
  link?: string
  mono?: boolean
}

export type Inline = { text: string; style?: Style }
export type Align = 'left' | 'center' | 'right' | 'justify'

export type FlowImage = { bytes: Uint8Array; kind: 'png' | 'jpg'; width: number; height: number }

export type ParaTag = 'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'li' | 'pre' | 'quote'

export type Para = {
  kind: 'para'
  tag: ParaTag
  inlines: Inline[]
  align?: Align
  /** Extra left indent in pt (nested lists, indented paragraphs). */
  indent?: number
  /** List marker drawn in the indent ("•", "1."). */
  marker?: string
}

export type Cell = { blocks: Block[]; colspan?: number; header?: boolean; bg?: string; align?: Align }
export type Row = { cells: Cell[]; header?: boolean }
export type Table = { kind: 'table'; rows: Row[]; /** Base text size in the table (pt). */ size?: number; borders?: boolean }

export type Block =
  | Para
  | Table
  | { kind: 'image'; image: FlowImage; /** Wanted width in pt (else the natural size, px × 0.75). */ width?: number; align?: Align }
  | { kind: 'pagebreak' }
  | { kind: 'hr' }

export type PageSpec = { width: number; height: number; margin: number }
export const A4: PageSpec = { width: 595.28, height: 841.89, margin: 56 }
export const A4_LANDSCAPE: PageSpec = { width: 841.89, height: 595.28, margin: 40 }

export type FlowDoc = { blocks: Block[]; page?: PageSpec; title?: string; /** Body text size, default 11. */ size?: number }
