/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'node:path'

// Production-only CSP: nothing may be fetched from anywhere but the site itself.
// (Dev server needs inline scripts for HMR, so it is not applied there.)
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ')

const csp = (): Plugin => ({
  name: 'pdfile-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
})

export default defineConfig({
  base: '/pdfile/',
  plugins: [
    react(),
    tailwindcss(),
    csp(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script', // external registerSW.js: allowed by the CSP
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'theme.js'],
      manifest: {
        name: 'pdfile — PDF alətləri',
        short_name: 'pdfile',
        description: 'Pulsuz PDF alətləri — fayllarınız kompüterinizdən çıxmır.',
        lang: 'az',
        theme_color: '#e5322d',
        background_color: '#ffffff',
        display: 'standalone',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App, pdf.js (fonts, CMaps, decoders) and qpdf are cached on first visit.
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,ttf,woff2,wasm,bcmap,pfb,json,icc}'],
        globIgnores: ['vendor/tesseract/**', 'vendor/libheif/**'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // OCR engine and language data (~20 MB): cached on first use or via
            // "Offline üçün yüklə" — the same cache name as src/lib/ocr.ts.
            urlPattern: ({ url }) => url.pathname.includes('/vendor/tesseract/'),
            handler: 'CacheFirst',
            options: { cacheName: 'pdfile-ocr', cacheableResponse: { statuses: [200] } },
          },
          {
            // HEIC decoder (LGPL libheif, ~2 MB): loaded and cached only when a HEIC photo needs it.
            urlPattern: ({ url }) => url.pathname.includes('/vendor/libheif/'),
            handler: 'CacheFirst',
            options: { cacheName: 'pdfile-heic', cacheableResponse: { statuses: [200] } },
          },
        ],
      },
    }),
  ],
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  worker: { format: 'es' },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
