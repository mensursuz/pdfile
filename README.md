# pdfile

Brauzerdə işləyən pulsuz PDF alətləri — fayllar kompüterinizdən çıxmır.
Free in-browser PDF tools — your files never leave your device.

## Vəziyyət

**Mərhələ 1 hazırdır:** Birləşdir, Böl, Səhifələri sil, Səhifələri çıxar, Təşkil et.
Qalan alətlər ana səhifədə "Tezliklə" kimi görünür. Yol xəritəsi:
`docs/superpowers/plans/2026-12-10-phase1-foundation-organize.md`.

## İşə salmaq

```bash
npm install
npm run dev        # http://localhost:5173/pdfile/
npm test           # unit testlər (Vitest)
npm run build      # dist/
npm run smoke      # build üzərində brauzer testi (Playwright)
```

## Necə qurulub

- `src/lib/pdf/` — PDF əməliyyatları (pdf-lib), saf funksiyalar, Node-da test olunur.
- `src/workers/pdf.worker.ts` — həmin funksiyalar Web Worker-də (Comlink); "Ləğv et" worker-i dayandırır.
- `src/lib/pdfjs.ts` — miniatürlər (pdf.js, worker saytın özündən yüklənir).
- `src/components/tool/ToolShell.tsx` — bütün alətlərin ortaq axını: seç → parametrlər → emal → yüklə.
- `src/tools/registry.ts` — alətlərin siyahısı; yeni alət = yeni qovluq + registry-də `component`.
- Production build-də Content-Security-Policy yalnız saytın öz fayllarına icazə verir.

## Lisenziya

MIT. Bütün asılılıqlar MIT/Apache/BSD/ISC-dir (AGPL yoxdur).
