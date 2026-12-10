# pdfile — Mərhələ 2: Çevirmə alətləri — İcra planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Şəkil → PDF, Skan → PDF, PDF → JPG/PNG, Şəkilləri çıxar, PDF → Mətn/Markdown alətləri; həmçinin faizlə irəliləyiş göstəricisi.

**Architecture:** Mərhələ 1-in `ToolShell` axını şəkil girişini də qəbul edəcək şəkildə ümumiləşdirilir (`accept: 'pdf' | 'image'`). PDF yaradan/oxuyan saf hissələr (`imagesToPdf`, `listPdfImages`, yerləşdirmə və mətn düzümü alqoritmləri) `src/lib/` altında Node-da test olunur; pdf.js render və mətn çıxarma brauzerdə səhifə-səhifə, hər səhifədən sonra irəliləyiş və ləğv yoxlaması ilə gedir. Şəkil dekodlaşdırması (`createImageBitmap`, canvas) əsas axında, PDF yığılması worker-də.

**Tech Stack:** Mərhələ 1 ilə eyni; yeni asılılıq yoxdur (PNG kodlaşdırma canvas `toBlob` ilə, EXIF oxuma öz kodumuzla).

**Spec:** `docs/superpowers/specs/2026-12-10-pdf-tool-design.md` (§5 "Skan → PDF", "Şəkil → PDF", "PDF-dən çevir" sətirləri)

## Global Constraints

- Mərhələ 1 planındakı bütün Global Constraints qüvvədədir (fayl şəbəkəyə getmir, worker, CDN yoxdur, az/en/ru, AGPL yoxdur).
- Şəkil → PDF girişləri: JPG, PNG, WebP. pdf-lib yalnız JPG/PNG yerləşdirir → WebP canvas ilə PNG-yə çevrilir.
- PDF → şəkil: format JPG və ya PNG; DPI seçimləri 72 / 150 / 300; JPG keyfiyyəti 0.6–1.0.
- PDF → Mətn: TXT və Markdown; mətn qatı yoxdursa OCR təklif olunur (OCR mərhələ 4-dədir — indi "OCR aləti tezliklə" mesajı).
- Skan → PDF: telefonda arxa kamera (`capture="environment"`), kompüterdə `getUserMedia` ilə veb-kamera; çəkilmiş şəkillər sıralana, silinə bilər; filtrlər: orijinal / boz / ağ-qara.

## Review Focus

1. **Telefonla çəkilmiş JPEG (EXIF orientation 6/8)** → PDF-də şəkil yan düşməməlidir. (Task 1: `jpegOrientation` testi; Task 2 normalizasiya EXIF ≠ 1 olanda canvas ilə düzəldir.)
2. **Çox böyük səhifə yüksək DPI-də** (A0 plakat 300 DPI ≈ 9900×14000 px) → canvas limitini keçib boş şəkil verməməlidir; ölçü azaldılır. (Task 4: `clampScale` testi.)
3. **Mətn qatı olmayan (skan) PDF** → boş `.txt` yükləmək əvəzinə izah + OCR təklifi. (Task 6: `hasTextLayer` testi.)
4. **Şəkli olmayan PDF-də "Şəkilləri çıxar"** → "Şəkil tapılmadı" mesajı, boş ZIP yox; dəstəklənməyən rəng sxemləri sayılıb bildirilir. (Task 5 testi.)
5. **Kamera icazəsi rədd edilir və ya kamera yoxdur** → səhifə çökmür, "şəkil seç" alternativi görünür. (Task 3: UI vəziyyəti; tüstü testində `getUserMedia` yoxdur halı.)

---

### Task 1: Şəkil köməkçiləri (saf)

**Files:** Create `src/lib/image/exif.ts`, `src/lib/image/layout.ts`, `src/lib/image/filters.ts`, `src/test/images.ts` (PIL ilə yaradılmış kiçik JPEG/PNG fixture-ları `src/test/fixtures/` altında); Test: eyni adlı `*.test.ts`.

**Interfaces — Produces:**
- `jpegOrientation(bytes: Uint8Array): number` — EXIF Orientation (1–8); EXIF yoxdursa və ya JPEG deyilsə 1.
- `type PageSizeOpt = 'fit' | 'a4' | 'letter'`, `type OrientationOpt = 'auto' | 'portrait' | 'landscape'`, `type MarginOpt = 'none' | 'small' | 'large'` (0 / 20 / 40 pt).
- `pageFor(imgW, imgH, size: PageSizeOpt, orientation: OrientationOpt, margin: MarginOpt): [number, number]` — `fit` → şəkil ölçüsü (px = pt) + 2×margin; `auto` → şəkil enlidirsə landscape.
- `fitRect(imgW, imgH, pageW, pageH, margin): { x; y; width; height }` — nisbəti saxlayır, mərkəzləşdirir, kiçik şəkli böyütmür (`a4`/`letter` üçün yalnız kiçildir).
- `type ScanFilter = 'original' | 'gray' | 'bw'`; `applyFilter(rgba: Uint8ClampedArray, filter: ScanFilter): void` — boz: `0.299R+0.587G+0.114B`; ağ-qara: boz + Otsu həddi.

- [ ] Testlər: orientation 6 olan fixture → 6, EXIF-siz → 1, PNG → 1; `pageFor(800,600,'a4','auto','none')` → `[842,595]`; `fitRect(100,100,595,842,20)` → böyütmür, mərkəzdə; `fitRect(2000,1000,595,842,0)` → en 595; `applyFilter` boz → R=G=B; `bw` → yalnız 0/255.
- [ ] FAIL → implementasiya → PASS → commit `feat: image layout, exif and scan filters`.

### Task 2: Şəkil → PDF

**Files:** Create `src/lib/pdf/images-to-pdf.ts`, `src/lib/image/normalize.ts`, `src/hooks/useImageFiles.ts`, `src/tools/image-to-pdf/ImageToPdfTool.tsx`; Modify `ToolShell.tsx`, `FileDropzone.tsx`, `useJob.ts`, `ProcessingOverlay.tsx`, `ResultPanel.tsx`, `worker`, registry, locales. Test: `src/lib/pdf/images-to-pdf.test.ts`.

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `type PdfImage = { bytes: Uint8Array; kind: 'jpg' | 'png'; width: number; height: number }`
  - `imagesToPdf(images: PdfImage[], opts: { size: PageSizeOpt; orientation: OrientationOpt; margin: MarginOpt }): Promise<Uint8Array>` (worker API-yə əlavə).
  - `normalizeImage(file: File): Promise<PdfImage>` — JPG (orientation 1) və PNG olduğu kimi; WebP və EXIF-li JPG → `createImageBitmap` (`imageOrientation: 'from-image'`) → canvas → JPG 0.92 (WebP alfa varsa PNG). Dekod xətası → `FileError` `'image'`.
  - `interface LoadedImage { id; file; bytes; pageCount: 1; image: PdfImage; url: string }`, `useImageFiles()` — `useToolFiles` ilə eyni forma.
  - `ToolShell` yeni proplar: `accept: 'pdf' | 'image'`, `emptyState?: ReactNode`; `files` tipi ortaq `FileSet` interfeysi.
  - `useJob().run(zipName, (signal, progress: (f: number) => void) => …)`; `ProcessingOverlay` `progress` varsa faiz göstərir.
  - `ResultPanel` MIME tipini uzantıdan təyin edir (`.pdf/.jpg/.png/.txt/.md/.zip`).
- [ ] Testlər: 2 şəkil → 2 səhifə; `fit` → səhifə ölçüsü şəkil + margin; `a4` landscape şəkil `auto` → 842×595.
- [ ] Commit `feat: image to pdf tool`.

### Task 3: Skan → PDF

**Files:** Create `src/tools/scan/ScanTool.tsx`, `src/tools/scan/CameraCapture.tsx`, `src/lib/image/filter-image.ts` (`filterToJpeg(img: PdfImage, f: ScanFilter): Promise<PdfImage>` canvas + `applyFilter`).
- Boş vəziyyət: "Kameranı aç" (`getUserMedia({ video: { facingMode: 'environment' } })`) və "Şəkil çək / seç" (`<input type=file accept="image/*" capture="environment" multiple>`). `getUserMedia` yoxdursa və ya rədd edilsə — yalnız ikinci düymə + izah.
- Çəkilmiş şəkillər `SortableGrid`-də; filtr seçimi bütün şəkillərə tətbiq olunur (önizləmədə CSS `grayscale`/`contrast`); PDF ölçüsü A4, `auto`, `small`.
- [ ] Commit `feat: scan to pdf tool`.

### Task 4: PDF → JPG/PNG

**Files:** Create `src/lib/render.ts`, `src/tools/pdf-to-image/PdfToImageTool.tsx`; Test `src/lib/render.test.ts`.
- Produces: `clampScale(w: number, h: number, scale: number, maxSide = 8192, maxArea = 50_000_000): number`; `renderPage(pdf: LoadedPdf, index: number, opts: { format: 'jpg' | 'png'; dpi: 72 | 150 | 300; quality: number }): Promise<Uint8Array>`.
- Seçim: bütün səhifələr və ya aralıq (`parseRanges`). Adlar `outputName(name, String(i+1), ext)`. Hər səhifədən sonra `progress` və `signal.aborted` yoxlanılır.
- [ ] Testlər: `clampScale(595,842,300/72)` dəyişmir; `clampScale(2384,3370,300/72)` (A0) → hər tərəf ≤ 8192, sahə ≤ 50M.
- [ ] Commit `feat: pdf to image tool`.

### Task 5: Şəkilləri çıxar

**Files:** Create `src/lib/pdf/extract-images.ts`, `src/lib/image/raw-to-png.ts`, `src/tools/extract-images/ExtractImagesTool.tsx`; Test `src/lib/pdf/extract-images.test.ts`.
- Produces: `type RawImage = { kind: 'jpg' | 'jp2'; bytes: Uint8Array } | { kind: 'pixels'; width: number; height: number; rgba: Uint8ClampedArray }`; `extractPdfImages(bytes: Uint8Array): Promise<{ images: RawImage[]; skipped: number }>` (worker) — `XObject /Subtype /Image` axınları, ref-ə görə təkrarsız; `DCTDecode` → jpg baytları olduğu kimi; `JPXDecode` → jp2; `FlateDecode`/filtrsiz 8 bpc `DeviceRGB`/`DeviceGray`/`ICCBased N=1|3`/`Indexed` → RGBA; digərləri (CMYK Flate, 1 bpc, CCITT, JBIG2) → `skipped`. 8×8-dən kiçik şəkillər atlanır. `rawToPng(img): Promise<Uint8Array>` canvas ilə (əsas axın).
- [ ] Testlər: pdf-lib ilə JPG + PNG yerləşdirilmiş PDF → 2 şəkil; jpg baytları orijinalla eyni; PNG → `pixels` ölçüləri düz; eyni şəkil 2 səhifədə → 1 dəfə; şəkilsiz PDF → `images: []`.
- [ ] Commit `feat: extract images tool`.

### Task 6: PDF → Mətn / Markdown

**Files:** Create `src/lib/text/layout.ts`, `src/lib/text/extract.ts`, `src/tools/pdf-to-text/PdfToTextTool.tsx`; Test `src/lib/text/layout.test.ts`.
- Produces: `type TextItem = { str: string; x: number; y: number; width: number; height: number; hasEOL: boolean }`; `itemsToLines(items: TextItem[]): Line[]` (`Line = { text: string; y: number; size: number }`; eyni baza xəttinə (±size×0.5) düşən elementlər x-ə görə birləşir, aralıq > 0.25×size olanda boşluq); `pagesToText(pages: Line[][]): string` (səhifələr `\f` deyil, boş sətir + `\n`); `pagesToMarkdown(pages: Line[][]): string` (median ölçüdən ≥1.5× → `#`, ≥1.2× → `##`; şaquli boşluq > 1.5×sətir hündürlüyü → yeni paraqraf; səhifələr arasında `\n\n---\n\n`; `- `/`• ` ilə başlayan sətirlər siyahı); `hasTextLayer(pages: Line[][]): boolean` (cəmi ≥ 1 hərf-rəqəm simvolu).
- `extractText(pdf: LoadedPdf, progress, signal): Promise<Line[][]>` — pdf.js `getTextContent` səhifə-səhifə.
- UI: format seçimi, önizləmə (`textarea readOnly`, ilk 20 000 simvol), "Kopyala" düyməsi, yükləmə.
- [ ] Testlər: iki element eyni sətirdə birləşir; fərqli y → ayrı sətirlər, yuxarıdan aşağı; böyük şrift → `# `; boş səhifələr → `hasTextLayer === false`; Azərbaycan hərfləri dəyişmədən qalır.
- [ ] Commit `feat: pdf to text tool`.

### Task 7: Tüstü testi və yekun

**Files:** Modify `scripts/smoke.mjs`, README.
- Hər yeni alət üçün: PNG+JPG → PDF (2 səhifə); PDF → PNG ZIP (N fayl, PNG imzası); şəkilləri çıxar (fixture PDF-dən 2 şəkil); PDF → MD (`#` başlıq var); skan səhifəsi `getUserMedia` olmadan açılır və fayl seçimi ilə PDF verir.
- [ ] `npm test && npm run build && npm run smoke` — PASS. Commit `test: smoke coverage for convert tools`.
