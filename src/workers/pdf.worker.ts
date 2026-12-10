import * as Comlink from 'comlink'
import { extractPages, mergePdfs, organizePdf, removePages, splitPdf } from '@/lib/pdf/organize'
import { registerPdfErrorTransfer } from '@/lib/pdf/transfer'

registerPdfErrorTransfer()

const api = { mergePdfs, splitPdf, extractPages, removePages, organizePdf }
export type PdfWorkerApi = typeof api

Comlink.expose(api)
