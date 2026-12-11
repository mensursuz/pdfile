# pdfile — Mərhələ 1: Təməl + Təşkil qrupu — İcra planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** İşləyən sayt skeleti (layout, ana səhifə alət kartları, i18n az/en/ru, fayl yükləmə, miniatürlər, Web Worker, GitHub Pages deploy) və Təşkil qrupunun 5 aləti: Birləşdir, Böl, Səhifələri sil, Səhifələri çıxar, Təşkil et.

**Architecture:** PDF əməliyyatları `src/lib/pdf/` altında `Uint8Array → Uint8Array` saf funksiyalardır (pdf-lib), Vitest ilə Node-da test olunur və Comlink vasitəsilə bir Web Worker-dən çağırılır; ləğv etmək = worker-i `terminate()` edib yenisini yaratmaq. Miniatürlər pdf.js ilə (öz worker-i ilə) render olunur. Hər alət `src/tools/registry.ts`-də qeyd olunur və öz route-u olan lazy səhifədir; bütün alətlər eyni `ToolShell` axınından keçir: seç → parametrlər → emal → yüklə.

**Tech Stack:** Vite 8, React 19, TypeScript, Tailwind 4 (`@tailwindcss/vite`), shadcn/ui üslubunda komponentlər (Radix + cva, əl ilə `src/components/ui/`-yə əlavə — shadcn CLI şəbəkə tələb edir), lucide-react, react-router-dom 7, react-i18next, pdf-lib, pdfjs-dist 5, comlink, @dnd-kit, react-dropzone, jszip, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-pdf-tool-design.md`

## Yol xəritəsi (bütün mərhələlər)

Hər mərhələ ayrıca plan alır (`docs/superpowers/plans/`), əvvəlki bitdikdən sonra yazılır.

| # | Mərhələ | Alətlər / işlər |
|---|---|---|
| 1 | **Təməl + Təşkil** (bu plan) | layout, i18n, dropzone, miniatürlər, worker, deploy; Birləşdir, Böl, Sil, Çıxar, Təşkil et |
| 2 | Çevirmə | Şəkil→PDF, Skan→PDF (kamera), PDF→JPG/PNG, Şəkilləri çıxar, PDF→Mətn/Markdown |
| 3 | Sadə redaktə | Fırlat, Səhifə nömrəsi, Su nişanı, Kəs; Noto Sans şriftinin `@pdf-lib/fontkit` ilə daxil edilməsi |
| 4 | OCR + Sıx | tesseract.js (aze, aze_cyrl, eng, rus — `public/`-dən), qpdf WASM, 3 sıxma səviyyəsi |
| 5 | Təhlükəsizlik | Şifrəni aç, Şifrə qoy (AES-256), İmzala, Gizlət (rasterləşdirmə + metadata təmizləmə), Müqayisə |
| 6 | Tam redaktor | PDF-i redaktə et (mətn/şəkil/fiqur/ağ örtük + "həqiqətən sil"), PDF formları |
| 7 | Cilalama | PWA/offline, CSP, Playwright ssenariləri, böyük fayl xəbərdarlıqları, tünd tema yoxlaması |

## Global Constraints

- Fayl, fayl məzmunu və ya fayl adı heç vaxt şəbəkəyə getmir; analitika yoxdur.
- Ağır əməliyyatlar Web Worker-də; UI donmamalıdır. Uzun əməliyyatda irəliləyiş + "Ləğv et".
- AGPL/yoluxucu lisenziyalı asılılıq yoxdur (Ghostscript, MuPDF qadağandır). Yalnız MIT/Apache/BSD.
- Üçüncü tərəf CDN yoxdur: pdf.js worker-i də daxil olmaqla bütün fayllar saytın özündən (Vite bundle).
- İnterfeys dilləri: `az` (standart), `en`, `ru`; dil seçimi `localStorage`-də saxlanılır.
- Hər alətin öz URL-i: `/merge`, `/split`, `/remove-pages`, `/extract-pages`, `/organize`.
- GitHub Pages: `base` = `/pdfile/`; SPA dərin linkləri üçün `dist/404.html` = `dist/index.html`.
- 100 MB-dan böyük fayl və ya 500-dən çox səhifə → xəbərdarlıq (bloklamır). Telefonda (≤768px enli ekran) 30 MB / 150 səhifə.
- Layihə lisenziyası MIT. Açıq və tünd tema.
- Səhifə indeksləri kodda 0-dan, interfeysdə 1-dən başlayır.

## Review Focus

1. **Şifrəli PDF yüklənir** → pdf-lib `EncryptedPDFError` atır; istifadəçi "Bu PDF şifrəlidir, əvvəlcə Şifrəni aç alətindən istifadə edin" mesajını görməlidir, səhifə çökməməlidir. (Task 2: `loadPdf` testi; Task 5: xəta göstərilməsi.)
2. **PDF olmayan və ya zədəli fayl** (`.pdf` uzantılı mətn faylı) → aydın xəta, digər yüklənmiş fayllar itmir. (Task 2: `loadPdf` testi.)
3. **Böl aralıqları səhvdir** (`"5-3"`, `"0"`, `"abc"`, səhifə sayından böyük) → `parseRanges` konkret xəta kodu qaytarır, düymə deaktivdir. (Task 3 testləri.)
4. **Bütün səhifələr silinir** → nəticə 0 səhifəli PDF olmamalıdır; düymə deaktiv + izah. (Task 3: `removePages` testi; Task 8.)
5. **Azərbaycan hərfli fayl adları** (`Müqavilə_ŞİRKƏT.pdf`) → yüklənən fayl adı qorunur: `Müqavilə_ŞİRKƏT-merged.pdf`. (Task 4: `outputName` testi.)

---

### Task 1: Layihə skeleti, Tailwind, i18n, routing, layout

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig*.json`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/index.css`, `src/lib/utils.ts` (`cn`), `src/components/ui/{button,card,input,label,progress,switch,tooltip}.tsx`, `src/components/layout/{Header,Footer,LanguageSwitcher,ThemeToggle}.tsx`, `src/i18n/index.ts`, `src/i18n/locales/{az,en,ru}.json`, `src/tools/registry.ts`, `src/pages/{Home,NotFound}.tsx`, `LICENSE`
- Test: `src/i18n/locales.test.ts`, `src/tools/registry.test.ts`

**Interfaces:**
- Produces:
  - `type ToolGroup = 'organize' | 'optimize' | 'toPdf' | 'fromPdf' | 'edit' | 'security'`
  - `interface ToolDef { id: string; path: string; group: ToolGroup; icon: LucideIcon; component?: React.LazyExoticComponent<React.ComponentType> }` — `component` yoxdursa kart "Tezliklə" kimi göstərilir. Başlıq/təsvir: `t(\`tools.${id}.title\`)`, `t(\`tools.${id}.desc\`)`.
  - `export const tools: ToolDef[]` — spec §5-dəki 23 alətin hamısı (indi 5-i `component` ilə).
  - `cn(...classes)` — `clsx` + `tailwind-merge`.

- [ ] **Step 1:** Testlər: (a) `az`, `en`, `ru` JSON-larının açar dəstləri eynidir (rekursiv düzləşdirilmiş açarlar); (b) registry-də hər `id` və `path` unikaldır, hər alətin `tools.<id>.title` və `.desc` açarı 3 dildə mövcuddur.
- [ ] **Step 2:** `npx vitest run` — FAIL.
- [ ] **Step 3:** Skelet: Vite React-TS, `@tailwindcss/vite`, `base: '/pdfile/'`, `BrowserRouter basename={import.meta.env.BASE_URL}`, i18n (`i18next-browser-languagedetector`, `fallbackLng: 'az'`, `supportedLngs: ['az','en','ru']`, detector order `['localStorage']`). Ana səhifə: qruplara bölünmüş alət kartları. Tema: `class="dark"` `<html>`-də, `localStorage`.
- [ ] **Step 4:** `npx vitest run && npm run build` — PASS.
- [ ] **Step 5:** Commit `feat: scaffold app shell with i18n, routing and tool registry`.

### Task 2: PDF yükləmə və xəta təsnifatı

**Files:**
- Create: `src/lib/pdf/load.ts`, `src/lib/pdf/errors.ts`, `src/test/fixtures.ts` (test üçün pdf-lib ilə N səhifəli PDF yaradan `makePdf(pageCount, opts?)`)
- Test: `src/lib/pdf/load.test.ts`

**Interfaces:**
- Produces:
  - `type PdfErrorCode = 'encrypted' | 'invalid' | 'empty'`
  - `class PdfError extends Error { code: PdfErrorCode }`
  - `loadPdf(bytes: Uint8Array): Promise<PDFDocument>` — boş → `empty`; `EncryptedPDFError` → `encrypted`; digər parse xətası → `invalid`.
  - `makePdf(pageCount: number, opts?: { encrypted?: boolean; sizes?: [number, number][] }): Promise<Uint8Array>` (fixtures; `encrypted` üçün trailer-ə `/Encrypt` lüğəti əlavə olunmuş baytlar).

- [ ] **Step 1:** Testlər: 3 səhifəli PDF → `getPageCount() === 3`; `new Uint8Array()` → `code 'empty'`; `TextEncoder('salam')` → `code 'invalid'`; şifrəli fixture → `code 'encrypted'`.
- [ ] **Step 2:** FAIL. **Step 3:** İmplementasiya. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: add pdf loading with typed errors`.

### Task 3: Təşkil əməliyyatları (saf funksiyalar)

**Files:**
- Create: `src/lib/pdf/organize.ts`, `src/lib/pdf/ranges.ts`
- Test: `src/lib/pdf/organize.test.ts`, `src/lib/pdf/ranges.test.ts`

**Interfaces:**
- Consumes: `loadPdf`, `PdfError` (Task 2).
- Produces:
  - `mergePdfs(files: Uint8Array[]): Promise<Uint8Array>`
  - `type PageRange = { start: number; end: number }` (0-dan, daxil)
  - `parseRanges(input: string, pageCount: number): { ok: true; ranges: PageRange[] } | { ok: false; error: 'syntax' | 'outOfBounds' | 'reversed' | 'empty' }` — format `"1-3, 5, 8-10"`, 1-dən.
  - `everyN(pageCount: number, n: number): PageRange[]`
  - `rangesToIndices(ranges: PageRange[]): number[]` (sıralı, unikal) və `formatRanges(indices: number[]): string` (`[0,1,2,4]` → `"1-3, 5"`) — seçim ↔ mətn sahəsi sinxronu üçün.
  - `splitPdf(bytes: Uint8Array, ranges: PageRange[]): Promise<Uint8Array[]>`
  - `extractPages(bytes: Uint8Array, indices: number[]): Promise<Uint8Array>` — verilən sırada.
  - `removePages(bytes: Uint8Array, indices: number[]): Promise<Uint8Array>` — hamısı silinərsə `PdfError('empty')`.
  - `type PageOp = { source: number | 'blank'; rotation: 0 | 90 | 180 | 270 }`
  - `organizePdf(bytes: Uint8Array, ops: PageOp[]): Promise<Uint8Array>` — `rotation` mövcud fırlanmaya əlavə olunur; `blank` səhifə ölçüsü əvvəlki səhifəninki (yoxdursa A4 595×842).

- [ ] **Step 1:** Testlər: merge 2+3 → 5 səhifə, ikinci faylın ilk səhifəsinin ölçüsü 5-ci indeksdə deyil 2-ci indeksdədir (fərqli ölçülü fixture); `parseRanges('1-3, 5', 10)` → `[{0,2},{4,4}]`; `'5-3'`→`reversed`; `'0'`,`'11'`→`outOfBounds`; `'abc'`→`syntax`; `''`→`empty`; `everyN(7,3)` → `[{0,2},{3,5},{6,6}]`; split nəticə sayları; `extractPages(b,[2,0])` sırası; `removePages` bütün səhifələr → `empty`; `organizePdf` fırlatma 90+90=180, blank əlavəsi səhifə sayını artırır.
- [ ] **Step 2:** FAIL. **Step 3:** İmplementasiya (`PDFDocument.create()` + `copyPages`). **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: add merge/split/extract/remove/organize operations`.

### Task 4: Worker, ləğv etmə, yükləmə köməkçiləri

**Files:**
- Create: `src/workers/pdf.worker.ts`, `src/lib/worker-client.ts`, `src/lib/download.ts`
- Test: `src/lib/download.test.ts`

**Interfaces:**
- Consumes: Task 3 funksiyaları.
- Produces:
  - `type PdfWorkerApi` = Task 3-ün `mergePdfs, splitPdf, extractPages, removePages, organizePdf` (Comlink `expose`). Xətalar worker sərhədini `{ code }` ilə keçir (`PdfError` Comlink transfer handler-i).
  - `runInWorker<T>(fn: (api: Remote<PdfWorkerApi>) => Promise<T>, signal?: AbortSignal): Promise<T>` — `abort` → worker `terminate()`, `DOMException('AbortError')`.
  - `outputName(original: string, suffix: string, ext?: string): string` — `('Müqavilə_ŞİRKƏT.pdf','merged')` → `'Müqavilə_ŞİRKƏT-merged.pdf'`; uzantısız ad işləyir.
  - `downloadBlob(data: Uint8Array | Blob, filename: string): void`
  - `zipFiles(files: { name: string; data: Uint8Array }[]): Promise<Blob>` (jszip).

- [ ] **Step 1:** Testlər `outputName` (Azərbaycan hərfləri, uzantısız, `.PDF` böyük hərf) və `zipFiles` (jszip ilə geri oxu: 2 fayl, adlar eyni).
- [ ] **Step 2–4:** FAIL → implementasiya → PASS; `npm run build` worker bundle-ı yaradır.
- [ ] **Step 5:** Commit `feat: add comlink pdf worker with cancellation and download helpers`.

### Task 5: Ortaq UI — Dropzone, miniatürlər, ToolShell

**Files:**
- Create: `src/components/tool/{ToolShell,FileDropzone,PageGrid,PageThumb,ProcessingOverlay,ResultPanel,ErrorAlert}.tsx`, `src/lib/thumbnails.ts`, `src/lib/limits.ts`, `src/hooks/usePdfFile.ts`
- Test: `src/lib/limits.test.ts`

**Interfaces:**
- Consumes: `loadPdf`/`PdfError` (Task 2), `runInWorker`, `downloadBlob`, `zipFiles` (Task 4).
- Produces:
  - `interface LoadedPdf { id: string; file: File; bytes: Uint8Array; pageCount: number }`
  - `usePdfFile()` → `{ load(files: File[]): Promise<LoadedPdf[]>, errors: { fileName: string; code: PdfErrorCode }[] }` — səhifə sayı pdf.js ilə (`getDocument({ data: bytes.slice() })`), şifrəli → `encrypted`.
  - `renderThumbnail(bytes: Uint8Array, pageIndex: number, width: number): Promise<string>` (object URL; pdf.js `GlobalWorkerOptions.workerSrc` Vite `?url` importu ilə, CDN yox). Sənəd keşi `WeakMap`/Map id ilə.
  - `sizeWarning(totalBytes: number, pageCount: number, isMobile: boolean): 'large' | null` — desktop `> 100*1024*1024` və ya `> 500`; mobil `> 30*1024*1024` və ya `> 150`.
  - `<ToolShell toolId accept multiple onFiles>` — başlıq/təsvir, dropzone, xəta və ölçü xəbərdarlığı, `children` parametr sahəsi.
  - `<PageGrid pdf selectable? sortable? items onChange>` — @dnd-kit `SortableContext`, lazy (IntersectionObserver) miniatürlər.
  - `<ProcessingOverlay onCancel>` və `<ResultPanel files onReset>` (1 fayl → birbaşa yüklə, çox → ZIP).

- [ ] **Step 1:** `sizeWarning` testləri (sərhəd dəyərləri: tam 100 MB → null, +1 bayt → `large`; mobil 151 səhifə → `large`).
- [ ] **Step 2–4:** FAIL → implementasiya → PASS.
- [ ] **Step 5:** Commit `feat: add shared tool shell, dropzone, thumbnails`.

### Task 6: Birləşdir aləti (`/merge`)

**Files:** Create `src/tools/merge/MergeTool.tsx`; Modify `src/tools/registry.ts`, locales.
- Çoxlu PDF, fayl kartlarını sürüşdürüb sıralamaq, silmək, "Fayl əlavə et". Minimum 2 fayl, yoxsa düymə deaktiv. Nəticə adı: `outputName(ilkFayl, 'merged')`.
- [ ] Build + əllə yoxlama (Task 10 skripti). Commit `feat: merge tool`.

### Task 7: Böl aləti (`/split`)

**Files:** Create `src/tools/split/SplitTool.tsx`.
- Rejimlər: "Aralıqlar" (`parseRanges`, xəta mesajı `split.errors.<code>`), "Hər N səhifə" (`everyN`), "Hər səhifə ayrıca" (`everyN(n,1)`). Nəticə adları: `outputName(name, \`${start+1}-${end+1}\`)`; çox fayl → ZIP.
- [ ] Commit `feat: split tool`.

### Task 8: Səhifələri sil (`/remove-pages`) və Səhifələri çıxar (`/extract-pages`)

**Files:** Create `src/tools/pages/PageSelectTool.tsx` (ortaq, `mode: 'remove' | 'extract'` prop), `src/tools/pages/{RemovePagesTool,ExtractPagesTool}.tsx`.
- Miniatürlərə klik ilə seçim + "Aralıq yaz" sahəsi (`parseRanges` ilə sinxron). Sil: hamısı seçilibsə düymə deaktiv + `removePages.allSelected` mesajı. Çıxar: "Hər səhifəni ayrı fayl kimi" seçimi.
- [ ] Commit `feat: remove and extract pages tools`.

### Task 9: Təşkil et (`/organize`)

**Files:** Create `src/tools/organize/OrganizeTool.tsx`.
- `PageOp[]` state; miniatürlərdə sürüşdürmə, hər səhifədə fırlat (90°) / sil düymələri, aralara "Boş səhifə" əlavə. Miniatür CSS `rotate` ilə fırlanma göstərir. Ən azı 1 səhifə qalmalıdır.
- [ ] Commit `feat: organize tool`.

### Task 10: Deploy və brauzerdə tüstü testi

**Files:** Create `.github/workflows/deploy.yml`, `scripts/copy-404.mjs` (build sonrası), `scripts/smoke.mjs` (Playwright: `vite preview`-də ana səhifə, `/merge`-ə birbaşa keçid, iki PDF yüklə → yükləmə hadisəsi; şəbəkə sorğularının hamısı `localhost`-a gedir).
- Workflow: `actions/checkout`, `setup-node@v4` (22), `npm ci`, `npm test`, `npm run build`, `actions/upload-pages-artifact`, `actions/deploy-pages`.
- [ ] `npm run build && node scripts/smoke.mjs` — PASS. README-yə işə salma təlimatı. Commit `ci: deploy to GitHub Pages`.
