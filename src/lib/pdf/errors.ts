export type PdfErrorCode = 'encrypted' | 'invalid' | 'empty' | 'password'

export class PdfError extends Error {
  readonly code: PdfErrorCode
  constructor(code: PdfErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'PdfError'
    this.code = code
  }
}

export const isPdfError = (e: unknown): e is PdfError =>
  e instanceof PdfError || (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'PdfError')
