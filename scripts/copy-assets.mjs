// Copy runtime assets that must be served from our own origin (never a CDN) into public/vendor.
import { cpSync, copyFileSync, mkdirSync } from 'node:fs'

const copies = [
  ['node_modules/pdfjs-dist/standard_fonts', 'public/vendor/pdfjs/standard_fonts'],
  ['node_modules/pdfjs-dist/cmaps', 'public/vendor/pdfjs/cmaps'],
  ['node_modules/pdfjs-dist/wasm', 'public/vendor/pdfjs/wasm'],
]
for (const [from, to] of copies) {
  mkdirSync(to, { recursive: true })
  cpSync(from, to, { recursive: true })
}
// Tesseract: worker, LSTM-only cores (the browser picks one), and language data.
mkdirSync('public/vendor/tesseract/core', { recursive: true })
mkdirSync('public/vendor/tesseract/lang', { recursive: true })
copyFileSync('node_modules/tesseract.js/dist/worker.min.js', 'public/vendor/tesseract/worker.min.js')
for (const v of ['', '-simd', '-relaxedsimd']) {
  copyFileSync(`node_modules/tesseract.js-core/tesseract-core${v}-lstm.wasm.js`, `public/vendor/tesseract/core/tesseract-core${v}-lstm.wasm.js`)
}
const OCR_LANGS = ['aze', 'aze_cyrl', 'eng', 'rus', 'tur', 'chi_sim', 'hin', 'spa', 'fra', 'ara', 'ben', 'por', 'urd', 'ind', 'deu', 'jpn']
for (const lang of OCR_LANGS) {
  copyFileSync(`node_modules/@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`, `public/vendor/tesseract/lang/${lang}.traineddata.gz`)
}
// HEIC decoder: LGPL-3.0 libheif, kept as a separate file loaded only when needed (licence exception in the design doc).
mkdirSync('public/vendor/libheif', { recursive: true })
copyFileSync('node_modules/libheif-js/libheif-wasm/libheif-bundle.mjs', 'public/vendor/libheif/libheif-bundle.mjs')
copyFileSync('node_modules/libheif-js/libheif-wasm/LICENSE', 'public/vendor/libheif/LICENSE')
console.log('assets copied')
