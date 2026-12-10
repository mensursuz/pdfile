// Copy runtime assets that must be served from our own origin (never a CDN) into public/vendor.
import { cpSync, mkdirSync } from 'node:fs'

const copies = [
  ['node_modules/pdfjs-dist/standard_fonts', 'public/vendor/pdfjs/standard_fonts'],
  ['node_modules/pdfjs-dist/cmaps', 'public/vendor/pdfjs/cmaps'],
  ['node_modules/pdfjs-dist/wasm', 'public/vendor/pdfjs/wasm'],
]
for (const [from, to] of copies) {
  mkdirSync(to, { recursive: true })
  cpSync(from, to, { recursive: true })
}
console.log('assets copied')
