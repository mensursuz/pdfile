# pdfile

Brauzerdə işləyən pulsuz PDF alətləri — fayllar kompüterinizdən çıxmır.
Free in-browser PDF tools — your files never leave your device.

## Alətlər (32)

| Qrup | Alətlər |
|---|---|
| Təşkil | Birləşdir, Böl, Səhifələri sil, Səhifələri çıxar, Təşkil et, Skan → PDF |
| Optimallaşdırma | Sıx (3 səviyyə), OCR (az, en, ru, tr + dünyanın ən çox işlənən 10 dili), PDF bərpası, PDF → PDF/A-2b |
| PDF-ə | Şəkil → PDF, Word → PDF, Excel → PDF, PowerPoint → PDF, HTML → PDF |
| PDF-dən | PDF → JPG/PNG, Şəkilləri çıxar, PDF → Word/Excel/PowerPoint, PDF → Mətn/Markdown |
| Redaktə | Fırlat, Səhifə nömrəsi, Su nişanı, Kəs, PDF-i redaktə et (mövcud mətni düzəltmək daxil), PDF formları |
| Təhlükəsizlik | Şifrəni aç, Şifrə qoy (AES-256), İmzala, Gizlət, Müqayisə et |

Hamısı brauzerdə işləyir; sayt bir dəfə açıldıqdan sonra offline da işləyir (PWA).
Planlar və icra qeydi: `docs/superpowers/plans/`.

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
- `src/lib/qpdf.ts` — qpdf (WASM): sıxma, şifrələmə, gizlətmədən sonra faylın təmiz yenidən yazılması.
- `src/lib/ocr.ts` — tesseract.js; worker, core və dil faylları `public/vendor/tesseract/`-dən (`scripts/copy-assets.mjs`).
- `src/components/tool/BoxLayer.tsx` + `src/lib/pdf/annotate.ts` — İmzala və Redaktə üçün səhifədə obyekt yerləşdirmək.
- `src/lib/pdf/redact.ts` — həqiqi gizlətmə: səhifə şəkilə çevrilir, köhnə məzmun qpdf ilə fayldan atılır.
- `src/lib/pdf/text-edit.ts` — PDF-dəki mövcud mətni redaktə: content stream oxunur, köhnə qliflər silinir, yeni mətn Noto Sans ilə eyni yerə yazılır.
- `src/lib/flow/` — Word/HTML/Excel → PDF üçün kiçik səhifə düzümü mühərriki (`layoutPdf`) və PowerPoint slaydlarının çəkilməsi (`slidesPdf`).
- `src/lib/office/` — DOCX/XLSX/PPTX yazmaq (PDF → Office) və XLSX/PPTX oxumaq (Office → PDF); Word mammoth ilə HTML-ə çevrilir.
- Production build-də Content-Security-Policy yalnız saytın öz fayllarına icazə verir; service worker (vite-plugin-pwa) offline iş üçündür.

## Yayımlamaq (GitHub Pages)

1. Repo → Settings → Pages → Source: **GitHub Actions**.
2. `main` branch-ə push → `.github/workflows/deploy.yml` test, build, smoke edib saytı yayımlayır:
   `https://<istifadəçi>.github.io/pdfile/`.

## Lisenziya

MIT. Bütün asılılıqlar MIT/Apache/BSD/ISC-dir (AGPL yoxdur). Şriftlər (Noto Sans, Caveat, Marck Script) — SIL OFL 1.1.
PDF/A üçün sRGB ICC profili (`src/assets/icc/`) — International Color Consortium, sərbəst yayılır (pdfkit paketindən, MIT).
Office: mammoth (BSD-2), pptxgenjs (MIT), JSZip (MIT).
