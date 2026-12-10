// GitHub Pages SPA: deep links (/pdfile/merge) serve 404.html, so make it the app.
import { copyFileSync } from 'node:fs'
copyFileSync('dist/index.html', 'dist/404.html')
