import * as Comlink from 'comlink'
import { alternatePdfs, extractPages, mergePdfs, organizePdf, removePages, splitPdf } from '@/lib/pdf/organize'
import { nupPdf } from '@/lib/pdf/nup'
import { analyzeSize, cleanPrivacy, readMetadata, scanPrivacy, writeMetadata } from '@/lib/pdf/inspect'
import { splitBySize, splitHalves } from '@/lib/pdf/split-modes'
import { imagesToPdf } from '@/lib/pdf/images-to-pdf'
import { extractPdfImages } from '@/lib/pdf/extract-images'
import { addPageNumbers, addStampTexts, addWatermark, cropPages, rotateEach } from '@/lib/pdf/stamp'
import { compressPdf as compress, compressToTarget as toTarget, type CompressLevel } from '@/lib/pdf/compress'
import { flattenPdf } from '@/lib/pdf/flatten'
import { overlayTextLayers } from '@/lib/pdf/ocr-overlay'
import { protectPdf, unlockPdf } from '@/lib/pdf/security'
import { applyRedactions } from '@/lib/pdf/redact'
import { applyEdits } from '@/lib/pdf/annotate'
import { editText } from '@/lib/pdf/text-edit'
import { repairPdf } from '@/lib/pdf/repair'
import { rasterPdf } from '@/lib/pdf/raster-pdf'
import { fillForm, readFields } from '@/lib/pdf/forms'
import { layoutPdf } from '@/lib/flow/layout'
import { slidesPdf } from '@/lib/flow/slides'
import { encodeJpeg } from './encode-jpeg'
import { decodeHeic as heic } from '@/lib/image/heic'
import { registerPdfErrorTransfer } from '@/lib/pdf/transfer'

registerPdfErrorTransfer()

const compressPdf = (bytes: Uint8Array, level: CompressLevel, progress?: (f: number) => void) =>
  compress(bytes, level, encodeJpeg, progress)

const compressToTarget = (bytes: Uint8Array, target: number, progress?: (f: number) => void) =>
  toTarget(bytes, target, encodeJpeg, progress)

const decodeHeic = (bytes: Uint8Array) =>
  heic(bytes, new URL(`${import.meta.env.BASE_URL}vendor/libheif/libheif-bundle.mjs`, self.location.href).href)

const api = {
  decodeHeic, compressPdf, compressToTarget, flattenPdf, mergePdfs, alternatePdfs, nupPdf, readMetadata, writeMetadata, scanPrivacy, cleanPrivacy, analyzeSize, splitPdf, splitBySize, splitHalves, extractPages, removePages, organizePdf, imagesToPdf, extractPdfImages,
  rotateEach, addPageNumbers, addStampTexts, addWatermark, cropPages, overlayTextLayers, protectPdf, unlockPdf, applyRedactions, applyEdits, editText, repairPdf, rasterPdf, readFields, fillForm, layoutPdf, slidesPdf }
export type PdfWorkerApi = typeof api

Comlink.expose(api)
