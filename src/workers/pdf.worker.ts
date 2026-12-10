import * as Comlink from 'comlink'
import { extractPages, mergePdfs, organizePdf, removePages, splitPdf } from '@/lib/pdf/organize'
import { imagesToPdf } from '@/lib/pdf/images-to-pdf'
import { extractPdfImages } from '@/lib/pdf/extract-images'
import { registerPdfErrorTransfer } from '@/lib/pdf/transfer'

registerPdfErrorTransfer()

const api = { mergePdfs, splitPdf, extractPages, removePages, organizePdf, imagesToPdf, extractPdfImages }
export type PdfWorkerApi = typeof api

Comlink.expose(api)
