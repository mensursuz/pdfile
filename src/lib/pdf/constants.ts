// Small values shared by the UI and the PDF writers. Kept apart so the UI
// doesn't pull pdf-lib/fontkit (≈1 MB) or qpdf into the main bundle.

/** Line height of edited text, in ems. */
export const LINE_HEIGHT = 1.25

export type Position = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'

export const formatPageNumber = (template: string, n: number, total: number) =>
  template.replaceAll('{n}', String(n)).replaceAll('{total}', String(total))

/** Header/footer text: {page} (or {n}), {total}, {date}, {file}. */
export const formatTemplate = (template: string, v: { page: number; total: number; date: string; file: string }) =>
  formatPageNumber(template.replaceAll('{page}', '{n}'), v.page, v.total).replaceAll('{date}', v.date).replaceAll('{file}', v.file)

/** Bates number: prefix + zero-padded number + suffix, e.g. "ABC-000123". */
export const batesLabel = (prefix: string, n: number, digits: number, suffix = '') =>
  `${prefix}${String(n).padStart(Math.max(1, Math.min(12, digits)), '0')}${suffix}`

export type Permissions = { print: boolean; copy: boolean; modify: boolean; annotate: boolean }
export const ALL_PERMISSIONS: Permissions = { print: true, copy: true, modify: true, annotate: true }
