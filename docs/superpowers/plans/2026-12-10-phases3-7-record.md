# pdfile — Mərhələ 3–7: icra qeydi

İstifadəçi "qərar gözləmədən bütün funksiyaları ardıcıl əlavə et" dedi. Buna görə
3–7-ci mərhələlər ayrı-ayrı plan yazılmadan, ardıcıl quruldu. Bu sənəd nəyin necə
edildiyini və nə ilə yoxlandığını qeyd edir. Mərhələ 1 və 2-nin planları bu qovluqdadır.

Hər alətin quruluşu eynidir: saf funksiya `src/lib/pdf/*.ts` (Vitest ilə Node-da
test olunur) → `src/workers/pdf.worker.ts` (Comlink) → `src/tools/<alət>/` UI
(`ToolShell`). Brauzer yoxlaması: `npm run smoke` (`scripts/smoke.mjs`, 55 yoxlama).

## Mərhələ 3 — Sadə redaktə

- **Fırlat, Səhifə nömrəsi, Su nişanı, Kəs** — `src/lib/pdf/stamp.ts`, `geometry.ts`.
- Fırlanmış səhifələr: istifadəçinin gördüyü ("vizual") koordinatlar `toUser` /
  `placeRect` ilə PDF koordinatlarına çevrilir. 0/90/180/270° üçün testlər var.
- Noto Sans fonttools ilə əvvəlcədən kiçildilib (latın, latın genişləndirilmiş, ə,
  kiril, ₼) və `subset: false` ilə daxil edilir: pdf-lib-in öz kiçiltməsi qlif
  konturlarını itirir. Bunun üçün reqressiya testi var.

## Mərhələ 4 — Sıx + OCR

- **Sıx** (`compress.ts`):
  - Şəkillər hədəf DPI-yə (150 / 100) endirilir və worker-də OffscreenCanvas ilə JPEG
    kimi yenidən kodlanır.
  - Sonra qpdf WASM strukturu sıxır (object streams, recompress-flate).
  - Orijinaldan böyük nəticə heç vaxt qaytarılmır.
- **OCR** (`src/lib/ocr.ts`, `ocr-overlay.ts`):
  - tesseract.js-in worker, core (yalnız LSTM) və dil faylları (`aze`, `aze_cyrl`,
    `eng`, `rus`, `best_int`) `scripts/copy-assets.mjs` ilə `public/vendor/tesseract/`
    qovluğuna kopyalanır. CDN istifadə olunmur.
  - Hər səhifə 300 DPI-də tanınır. Tesseract-ın görünməz mətnli PDF səhifəsi orijinal
    səhifənin üstünə qoyulur, fırlanma nəzərə alınır.
  - TXT çıxışı da var.
  - "Offline üçün yüklə" faylları Cache Storage-də (`pdfile-ocr`) saxlayır.

## Mərhələ 5 — Təhlükəsizlik

- **Şifrəni aç / Şifrə qoy** (`security.ts`):
  - qpdf ilə `--decrypt` və `--encrypt … 256` (AES-256) istifadə olunur, icazələr:
    çap, kopyalama, dəyişmə, şərh.
  - qpdf-in stderr-i yaddaşdakı fayla yönləndirilir (`src/lib/qpdf.ts`). Beləliklə
    "invalid password" mesajı konsola düşmür və tanınır.
- **Gizlət** (`redact.ts`, `src/lib/flatten-page.ts`, `src/lib/text/search.ts`):
  - İşarələnmiş səhifə 200 DPI-də rasterləşdirilir, sahələr qara rənglə doldurulur və
    səhifə obyektinin içində yalnız bu şəkil qalır. Səhifə obyekti saxlanılır ki,
    keçidlər və əlfəcinlər işləsin.
  - Həmin səhifənin annotasiyaları silinir. Form sahələrinin dəyərləri AcroForm-dan
    silinir. StructTreeRoot həmişə silinir.
  - Sonra fayl qpdf ilə yenidən yazılır. qpdf yalnız əlçatan obyektləri yazır, köhnə
    məzmun və əvvəlki revizyalar faylda qalmır.
  - Test sıxılmamış baytlarda gizli mətni (literal, hex, UTF-16) axtarır və tapmamalıdır.
  - "Metadata, əlfəcin, şərh, qoşma sil" seçimi standart olaraq açıqdır.
  - Mətn axtarışı ilə tapılan hər nəticə üçün sahə avtomatik yaradılır.
- **İmzala**:
  - İmza çəkilir, yazılır (Caveat və Marck Script, OFL şriftləri, @fontsource ilə
    paketə daxildir) və ya şəkil kimi yüklənir; şəkildə ağ fon şəffaf edilə bilər.
  - Hüquqi e-imza olmadığı qeyd olunur.
- **Müqayisə** (`src/lib/compare.ts`):
  - Hər səhifə üçün piksel fərqi hesablanır: qırmızı = silinib və ya dəyişib, yaşıl =
    əlavə olunub.
  - Mətndə söz səviyyəsində fərq tapılır (`diff`, BSD).
  - Fərq şəkillərindən ibarət hesabat PDF-i yaradılır.

## Mərhələ 6 — Redaktor + formlar

- **Ortaq hissələr:**
  - `BoxLayer` — səhifə önizləməsinin üstündə çəkmək, sürüşdürmək, böyütmək və
    klaviatura ilə idarə.
  - `annotate.ts` / `applyEdits` — mətn, şəkil, düzbucaqlı, ellips, xətt, vurğulama,
    ağ örtük.
- **PDF-i redaktə et:**
  - Önizləmə PDF-ə daxil edilən Noto Sans ilə göstərilir.
  - Ağ örtük üçün "Altdakı mətni həqiqətən sil" seçimi var: Gizlət prosesi ağ rənglə
    işləyir.
- **PDF formları** (`forms.ts`):
  - Mətn, checkbox, radio, dropdown və list sahələri doldurulur.
  - Görünüşlər Noto Sans ilə yaradılır (ə, ş, kiril).
  - İstəyə görə forma "düzləşdirilir".

## Mərhələ 7 — Cilalama

- **PWA** (`vite-plugin-pwa`, MIT):
  - Tətbiq, pdf.js faylları və qpdf ilk açılışda keşlənir.
  - Tesseract faylları `CacheFirst` ilə `pdfile-ocr` keşinə ilk istifadədə yazılır.
  - Smoke testi şəbəkəni söndürüb Birləşdir və OCR-in işlədiyini yoxlayır.
- Səhifə önizləməsi telefonda ekranın eninə sığır.
- CSP dəyişmədi: `script-src 'self' 'wasm-unsafe-eval'`, xarici sorğu yoxdur.
  Smoke testi xarici sorğuları və konsol xətalarını sayır, ikisi də 0 olmalıdır.

## Bilinən məhdudiyyətlər

- Gizlətmə və "həqiqətən sil" seçimindən sonra həmin səhifələr şəkildir. Mətni
  seçmək üçün OCR təklif olunur.
- Mətn axtarışı mətn qatı olmayan (skan) səhifələrdə işləmir.
- Telefonda böyük PDF-lərdə (yaddaş) OCR və müqayisə yavaş ola bilər.

## İstifadəçi rəyindən sonra (2026-12-11)

- **OCR:** dillərin siyahısı və "offline hazırdır" statusu fayl seçilməzdən əvvəl görünür.
  Dünyanın ən çox işlənən 10 dili əlavə olunub (zh, hi, es, fr, ar, bn, pt, ur, id, de, ja).
- **Redaktor:**
  - Mətn qutusu sətirləri avtomatik keçirir.
  - "Mətni düzəlt" rejimi PDF-dəki mövcud mətni dəyişir (`text-edit.ts`). Mətn
    tapılmasa, sahə ağ ilə örtülür və yeni mətn üstə yazılır.
- **Müqayisə:** səhifələr məzmuna görə uyğunlaşdırılır (Needleman–Wunsch). Ortaya
  əlavə olunan və ya silinən səhifə qalanlarını "dəyişib" göstərmir.
- **Önizləmə:** mobil və desktopda daha böyükdür.
- **Sürət:** pdf.js və JSZip lazy yüklənir. Lighthouse mobil nəticələri:
  - edit: 77 → 93
  - merge: 86 → 94
  - a11y, best practices və SEO: 100
- **PDF bərpası:**
  - Əvvəl qpdf, alınmasa pdf-lib ilə obyektlər yenidən qurulur.
  - Bu da alınmasa, pdf.js səhifələri çəkə bilirsə, PDF şəkil və gizli mətn qatından yenidən yığılır.
- **PDF/A-2b:** səhifələr JPEG şəklə və görünməz mətn qatına çevrilir, XMP, sRGB
  OutputIntent və ID əlavə olunur. veraPDF yoxlamasından keçir.
- **PDF → Word/Excel/PowerPoint:**
  - DOCX əl ilə yazılır: başlıqlar, siyahılar; skan səhifələr şəkil kimi.
  - XLSX: mətn sütunlara bölünür, rəqəmlər ədəd kimi yazılır.
  - PPTX (pptxgenjs): hər səhifə slayd şəkli olur, mətni qeydlərdə saxlanır.
- **Word/Excel/PowerPoint/HTML → PDF:**
  - `src/lib/flow/layout.ts`: başlıqlar, abzaslar, siyahılar, cədvəllər (başlıq sətri
    yeni səhifədə təkrarlanır), şəkillər, keçidlər.
  - Word: öz DOCX oxuyucumuz (`read-docx.ts`): üslublar və irsi, nömrələmə, tablar,
    kolontitullar (ilk səhifə ayrıca), PAGE/NUMPAGES sahələri, bölmələr və sütunlar,
    mətn qutuları (wps/VML), cədvəl xətləri və birləşmələri, səhifə ölçüsü, haşiyələr.
  - Excel: öz XLSX oxuyucumuz (tarix, faiz, ədəd formatları, birləşmiş xanalar, gizli
    vərəqlər buraxılır), xana rəngləri, şriftlər, xətlər, sütun enləri, şəkillər və
    diaqramlar (`read-chart.ts` → `flow/chart.ts`, vektor).
  - PowerPoint: öz PPTX oxuyucumuz (placeholder-lərin layout/master-dən irsi, tema
    rəngləri, qruplar, cədvəllər, şəkillər, fonlar), fırlanma və əks etdirmə, ~60 hazır
    fiqur + custGeom (`flow/geometry.ts`), kölgə, şəffaflıq, oxlar, diaqramlar, SmartArt
    (hazır çəkilmiş `dsp` forması). Qradiyent orta rəngdir.
  - Köhnə Office 97–2003: `cfb.ts` (OLE konteyneri), `read-doc.ts` (piece table,
    FKP, sprm, üslublar, siyahılar, cədvəllər, bölmələr, kolontitullar), `read-xls.ts`
    (BIFF8: SST, XF, rənglər, birləşmələr, sütun enləri), `read-ppt.ts` (persist
    directory, slayd mətnləri, OfficeArt fiqurları, şəkillər). .doc-da şəkil/mətn
    qutusu, .xls-də diaqram/şəkil, .ppt-də diaqram/OLE buraxılır və sayı bildirilir.
    Word 95 və daha köhnə, RTF və OpenDocument üçün aydın mesaj var; parollu fayl üçün də.
  - Şriftlər Noto-dur (sans/serif/mono, sənədin şriftinin növünə görə).
