import * as Comlink from 'comlink'
import { PdfError, type PdfErrorCode } from './errors'

type Serialized = { isError: true; value: { name: string; message: string; code?: PdfErrorCode } }

/**
 * Comlink's default "throw" handler drops custom fields; keep PdfError.code across
 * the worker boundary. Must run on both sides.
 */
export function registerPdfErrorTransfer() {
  const original = Comlink.transferHandlers.get('throw')!
  Comlink.transferHandlers.set('throw', {
    canHandle: original.canHandle,
    serialize(ser) {
      const { value } = ser as { value: unknown }
      if (value instanceof PdfError) {
        return [{ isError: true, value: { name: 'PdfError', message: value.message, code: value.code } }, []]
      }
      return original.serialize(ser)
    },
    deserialize(raw) {
      const s = raw as Serialized
      if (s.isError && s.value.name === 'PdfError' && s.value.code) throw new PdfError(s.value.code, s.value.message)
      return original.deserialize(raw)
    },
  })
}
