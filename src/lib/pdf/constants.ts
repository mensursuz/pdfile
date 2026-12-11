// Small values shared by the UI and the PDF writers. Kept apart so the UI
// doesn't pull pdf-lib/fontkit (≈1 MB) or qpdf into the main bundle.

/** Line height of edited text, in ems. */
export const LINE_HEIGHT = 1.25

export type Position = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'

export const formatPageNumber = (template: string, n: number, total: number) =>
  template.replaceAll('{n}', String(n)).replaceAll('{total}', String(total))

export type Permissions = { print: boolean; copy: boolean; modify: boolean; annotate: boolean }
export const ALL_PERMISSIONS: Permissions = { print: true, copy: true, modify: true, annotate: true }
