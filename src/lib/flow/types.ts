// A small document model that Word, HTML and Excel files are converted to
// (on the main thread, where DOMParser exists) before the worker lays it out as PDF.

export type Family = 'sans' | 'serif' | 'mono'

export type Style = {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  /** #rrggbb */
  color?: string
  /** Text background (#rrggbb), e.g. Word highlighting. */
  highlight?: string
  /** Font size in pt; defaults from the paragraph kind. */
  size?: number
  /** http(s) or mailto link. */
  link?: string
  mono?: boolean
  family?: Family
  vert?: 'sup' | 'sub'
}

export type Inline = { text: string; style?: Style; /** Replaced by the page number / page count when drawn (headers, footers). */ field?: 'page' | 'pages' }
export type Align = 'left' | 'center' | 'right' | 'justify'
export type Tab = { pos: number; align: 'left' | 'center' | 'right' }

export type FlowImage = { bytes: Uint8Array; kind: 'png' | 'jpg'; width: number; height: number }

export type ParaTag = 'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'li' | 'pre' | 'quote'

export type Para = {
  kind: 'para'
  tag: ParaTag
  inlines: Inline[]
  align?: Align
  /** Extra left indent in pt (nested lists, indented paragraphs). */
  indent?: number
  /** Right indent in pt. */
  right?: number
  /** First-line indent in pt; negative = hanging (the marker sits in it). */
  firstLine?: number
  /** List marker drawn in the indent ("•", "1."). */
  marker?: string
  /** Spacing in pt, overriding the paragraph kind's. */
  before?: number
  after?: number
  /** Line spacing as a multiple of single spacing, or an exact line height in pt. */
  line?: number
  lineExact?: number
  tabs?: Tab[]
  /** Paragraph shading (#rrggbb). */
  bg?: string
  keepNext?: boolean
  pageBreakBefore?: boolean
}

export type Cell = { blocks: Block[]; colspan?: number; header?: boolean; bg?: string; align?: Align; vAlign?: 'top' | 'center' | 'bottom' }
export type Row = { cells: Cell[]; header?: boolean; /** Minimum height in pt. */ height?: number }
export type Table = {
  kind: 'table'; rows: Row[]
  /** Base text size in the table (pt). */
  size?: number
  borders?: boolean
  borderColor?: string
  /** Column widths in pt (scaled down if wider than the page). */
  widths?: number[]
  align?: Align
  /** Cell padding [vertical, horizontal] in pt. */
  pad?: [number, number]
  indent?: number
  /** Widen fixed columns to their longest word. */
  fitWords?: boolean
}

export type ChartType = 'bar' | 'line' | 'area' | 'pie' | 'doughnut' | 'scatter'
export type ChartSeries = { name: string; values: (number | null)[]; /** Scatter x values. */ x?: (number | null)[]; color?: string; /** Per-point colours (pie slices). */ colors?: (string | undefined)[] }
export type ChartGroup = { type: ChartType; series: ChartSeries[]; /** Horizontal bars. */ horizontal?: boolean; stacked?: 'stacked' | 'percent'; /** Lines between scatter points. */ lines?: boolean }
/** A chart from Excel/PowerPoint, drawn as vector graphics. */
export type Chart = { title?: string; categories: string[]; groups: ChartGroup[]; legend?: 'r' | 'b' | 't' | 'l'; percentLabels?: boolean }

export type Block =
  | Para
  | Table
  | { kind: 'image'; image: FlowImage; /** Wanted width in pt (else the natural size, px × 0.75). */ width?: number; height?: number; align?: Align }
  | { kind: 'chart'; chart: Chart; width: number; height: number; align?: Align }
  | { kind: 'pagebreak' }
  | { kind: 'columnbreak' }
  | { kind: 'hr' }
  /** From here on, text flows in `count` columns (a section change). */
  | { kind: 'columns'; count: number; gap?: number }

export type PageSpec = {
  width: number; height: number; margin: number
  top?: number; right?: number; bottom?: number; left?: number
  /** Distance of the header's top / footer's bottom from the page edge. */
  header?: number; footer?: number
}
export const A4: PageSpec = { width: 595.28, height: 841.89, margin: 56 }
export const A4_LANDSCAPE: PageSpec = { width: 841.89, height: 595.28, margin: 40 }

export type FlowDoc = {
  blocks: Block[]; page?: PageSpec; title?: string
  /** Body text size, default 11. */ size?: number
  /** Default font family, default sans. */ family?: Family
  header?: Block[]; footer?: Block[]
  /** Header/footer of the first page, when it differs. */
  firstHeader?: Block[]; firstFooter?: Block[]
  /** Columns at the start of the document. */ columns?: { count: number; gap?: number }
}
