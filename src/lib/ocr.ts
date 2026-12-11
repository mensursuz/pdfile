import { createWorker, OEM, type Worker } from 'tesseract.js'
import { relaxedSimd, simd } from 'wasm-feature-detect'

// Everything Tesseract needs is served from our own origin — never from a CDN.
const BASE = new URL(`${import.meta.env.BASE_URL}vendor/tesseract/`, location.href).href
const WORKER = `${BASE}worker.min.js`
const CORE_DIR = `${BASE}core`
const LANG_DIR = `${BASE}lang`
/** Cache Storage bucket the service worker serves OCR files from (offline use). */
export const OCR_CACHE = 'pdfile-ocr'

/** Shown first: the languages most users of this site need. */
export const MAIN_LANGS = ['aze', 'aze_cyrl', 'eng', 'rus', 'tur'] as const
/** The world's most widely spoken languages (keep in sync with scripts/copy-assets.mjs). */
export const MORE_LANGS = ['chi_sim', 'hin', 'spa', 'fra', 'ara', 'ben', 'por', 'urd', 'ind', 'deu', 'jpn'] as const
export const OCR_LANGS = [...MAIN_LANGS, ...MORE_LANGS] as const
export type OcrLang = (typeof OCR_LANGS)[number]
/** Approximate download size of each language model in MB. */
export const LANG_MB: Record<OcrLang, number> = {
  aze: 1.6, aze_cyrl: 1, eng: 2.9, rus: 2.7, tur: 2.1, chi_sim: 1.7, hin: 1.4, spa: 2.1, fra: 0.7,
  ara: 1.7, ben: 1.4, por: 1.4, urd: 1, ind: 1.2, deu: 1.3, jpn: 2,
}

export const langUrl = (l: OcrLang) => `${LANG_DIR}/${l}.traineddata.gz`

/** The one core build this browser will load (same choice tesseract.js makes). */
async function coreUrl() {
  const v = (await relaxedSimd()) ? '-relaxedsimd' : (await simd()) ? '-simd' : ''
  return `${CORE_DIR}/tesseract-core${v}-lstm.wasm.js`
}

const hasCaches = () => typeof caches !== 'undefined'

/** Which languages (with the engine) are stored for offline use. */
export async function offlineStatus(): Promise<Record<OcrLang, boolean>> {
  const out = Object.fromEntries(OCR_LANGS.map((l) => [l, false])) as Record<OcrLang, boolean>
  if (!hasCaches()) return out
  const cache = await caches.open(OCR_CACHE)
  const engine = (await cache.match(WORKER)) && (await cache.match(await coreUrl()))
  if (!engine) return out
  for (const l of OCR_LANGS) out[l] = !!(await cache.match(langUrl(l)))
  return out
}

/** Store the engine and the given languages in Cache Storage so OCR works offline. */
export async function downloadForOffline(langs: OcrLang[], progress?: (f: number) => void) {
  if (!hasCaches()) throw new Error('Cache Storage unavailable')
  const cache = await caches.open(OCR_CACHE)
  const urls = [WORKER, await coreUrl(), ...langs.map(langUrl)]
  for (let i = 0; i < urls.length; i++) {
    if (!(await cache.match(urls[i]))) await cache.add(urls[i])
    progress?.((i + 1) / urls.length)
  }
}

export type OcrLogger = (status: string, progress: number) => void

/** Start a Tesseract worker (its own Web Worker) for the given languages. */
export async function createOcr(langs: OcrLang[], dpi: number, logger?: OcrLogger): Promise<Worker> {
  const worker = await createWorker(langs, OEM.LSTM_ONLY, {
    workerPath: WORKER,
    corePath: CORE_DIR,
    langPath: LANG_DIR,
    workerBlobURL: false,
    gzip: true,
    cacheMethod: 'none', // offline copies live in Cache Storage, served by the service worker
    logger: logger ? (m) => logger(m.status, m.progress) : undefined,
  })
  await worker.setParameters({ user_defined_dpi: String(dpi) })
  return worker
}
