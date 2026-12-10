import * as Comlink from 'comlink'
import { extractPages, mergePdfs, organizePdf, removePages, splitPdf } from '@/lib/pdf/organize'
import { imagesToPdf } from '@/lib/pdf/images-to-pdf'
import { extractPdfImages } from '@/lib/pdf/extract-images'
import { addPageNumbers, addWatermark, cropPages, rotateEach } from '@/lib/pdf/stamp'
import { registerPdfErrorTransfer } from '@/lib/pdf/transfer'

registerPdfErrorTransfer()

const api = { mergePdfs, splitPdf, extractPages, removePages, organizePdf, imagesToPdf, extractPdfImages,
  rotateEach, addPageNumbers, addWatermark, cropPages }
export type PdfWorkerApi = typeof api

Comlink.expose(api)
