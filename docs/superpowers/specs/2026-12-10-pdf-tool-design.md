# pdfile — Dizayn sənədi

Tarix: 2026-12-10
Status: Layihə (istifadəçinin təsdiqini gözləyir)

## 1. Məqsəd və niyə

iLovePDF və iHatePDF kimi saytlarda olan PDF alətlərinin hamısını bir pulsuz
sayta toplamaq. Fərq: **fayllar heç vaxt istifadəçinin kompüterindən çıxmır**.
Bütün emal brauzerdə gedir, server yoxdur.

Niyə:
- İş sənədləri yad serverlərə yüklənməməlidir.
- Admin icazəsi olmayan iş kompüterində heç nə quraşdırmadan işləməlidir
  (sadəcə brauzerdə açılan sayt).
- GitHub-da güclü React portfolio layihəsi olmalıdır.
- Gələcəkdə "sənədlərimdən soruş" aləti bu layihənin mətn çıxarma və OCR
  hissəsinin üzərində qurulacaq.

## 2. Hədəflər

- iLovePDF-dəki bütün alətlər, brauzerdə etibarlı edilə bilənləri (bax §5).
- Azərbaycan dilində OCR (latın və kiril), həmçinin İngilis və Rus dilləri.
- İnterfeys 3 dildə: **az** (əsas), **en**, **ru**; dil dəyişdirmək mümkün.
- Pulsuz yerləşdirmə (GitHub Pages), qeydiyyat yoxdur, su nişanı yoxdur.
- Sayt bir dəfə açıldıqdan sonra internetsiz də işləyir (PWA).
- Kompüterdə və telefonda rahat işləyir (responsive).

## 3. Hədəf olmayanlar (v1-də yoxdur)

- AI funksiyaları (xülasə, tərcümə və s.) — istifadəçi açıq şəkildə istəmir.
- Server tələb edən alətlər: Word/Excel/PowerPoint/HTML ↔ PDF, PDF bərpası,
  PDF/A. Bunlara v1-dən sonra yenidən baxılacaq.
- İstifadəçi hesabları, bulud yaddaşı, fayl paylaşma.
- PDF daxilində mövcud mətni "həqiqi" redaktə etmək (şrift və axını dəyişmək).
  Redaktə: köhnə mətnin üstünü ağ örtüklə bağlayıb yenisini yazmaq üsuludur.

## 4. Anti-hədəflər (texniki işləsə belə uğursuzluq sayılır)

- Hər hansı fayl, fayl məzmunu və ya fayl adı şəbəkəyə göndərilirsə.
  Analitika olsa belə, fayl haqqında heç bir məlumat göndərməməlidir.
- Ağır əməliyyat zamanı səhifə donursa (UI cavab vermir).
- OCR dil faylları üçüncü tərəf CDN-dən yüklənirsə (məxfilik və offline iş
  üçün öz saytımızdan verilməlidir).
- Layihəyə AGPL və ya digər "yoluxucu" lisenziyalı asılılıq əlavə olunursa
  (Ghostscript, MuPDF). Bütün asılılıqlar MIT/Apache/BSD olmalıdır.
- "Gizlətmə" (redaction) aləti altdakı mətni faylda saxlayırsa.

## 5. Alətlər (v1)

| Qrup | Alət | Qeyd |
|---|---|---|
| Təşkil | Birləşdir (Merge) | bir neçə PDF, sıranı dəyişmək |
| | Böl (Split) | aralıqlara görə, hər N səhifədən, hər səhifə ayrıca |
| | Səhifələri sil | miniatürlərdən seçmək |
| | Səhifələri çıxar | seçilənlərdən yeni PDF |
| | Təşkil et (Organize) | sürüşdürüb sıralamaq, fırlatmaq, silmək, boş səhifə |
| | Skan → PDF | kamera ilə (telefonda), bir neçə şəkil → PDF |
| Optimallaşdırma | Sıx (Compress) | 3 səviyyə; şəkilləri yenidən sıxmaq + qpdf struktur sıxması |
| | OCR | aze, aze_cyrl, eng, rus; nəticə: axtarıla bilən PDF və ya mətn |
| PDF-ə çevir | Şəkil → PDF | JPG, PNG, WebP |
| PDF-dən çevir | PDF → JPG/PNG | səhifələri şəkil kimi, keyfiyyət/DPI seçimi |
| | Şəkilləri çıxar | PDF-in içindəki orijinal şəkillər |
| | PDF → Mətn / Markdown | mətn qatı yoxdursa OCR təklif olunur |
| Redaktə | Fırlat | bütün və ya seçilmiş səhifələr |
| | Səhifə nömrəsi | mövqe, format, başlanğıc nömrəsi |
| | Su nişanı | mətn və ya şəkil, şəffaflıq, bucaq |
| | Kəs (Crop) | bütün və ya seçilmiş səhifələr |
| | PDF-i redaktə et | mətn, şəkil, fiqur, ağ örtük, xətt, vurğulama əlavə etmək |
| | PDF formları | mövcud form sahələrini doldurmaq, istəyə görə "düzləşdirmək" |
| Təhlükəsizlik | Şifrəni aç (Unlock) | şifrə məlum olduqda |
| | Şifrə qoy (Protect) | AES-256, icazələr |
| | İmzala | əllə çəkmək, yazmaq, şəkil yükləmək |
| | Gizlət (Redact) | seçilmiş sahələrin altındakı məzmun həqiqətən silinməlidir |
| | Müqayisə et | iki PDF: mətn fərqi + vizual fərq |

Hər alət eyni axınla işləyir: **faylı seç → parametrlər → emal → yüklə**.

## 6. Yanaşmalar (seçim)

Nəzərdən keçirilənlər:

1. **React + TypeScript + Vite, tam brauzerdə** — **seçildi.** Komponent
   strukturu 25+ alət üçün idarə ediləndir, PDF kitabxanaları yaxşı
   dəstəklənir, GitHub Pages-də pulsuz yerləşir, portfolio dəyəri yüksəkdir.
2. **Sadə HTML + JavaScript** — yüngül, amma 25+ alətdə kod tez qarışır.
   Rədd edildi.
3. **Brauzer + server (LibreOffice)** — Office çevirmələrini verir, amma
   xərc, məxfilik və mürəkkəblik gətirir. v1-dən sonraya saxlanıldı.

Görünüş üçün iki variant müzakirə olundu: iLovePDF tipli (ana səhifədə alət
kartları, hər alətin öz səhifəsi) və "Studio" (bir faylda ardıcıl
əməliyyatlar). **v1: iLovePDF tipli.** Studio rejimi sonra əlavə oluna bilər.

## 7. Texnologiyalar (istifadəçi ilə razılaşdırılıb)

- **Vite + React + TypeScript**
- **Tailwind CSS + shadcn/ui** (istifadəçinin seçimi), ikonlar: lucide-react
- **React Router** — hər alətin öz URL-i (məs. `/merge`, `/ocr`)
- **react-i18next** — az / en / ru
- **pdf-lib** — PDF yaratmaq və dəyişmək
- **pdfjs-dist (pdf.js)** — göstərmək, miniatürlər, mətn çıxarmaq, rasterləşdirmə
- **tesseract.js** — OCR; dil faylları (`aze`, `aze_cyrl`, `eng`, `rus`) saytın
  öz `public/` qovluğundan, lazım olanda yüklənir
- **qpdf (WebAssembly)** — şifrələmə/şifrə açma, struktur sıxması
- **dnd-kit** — səhifələri sürüşdürmək; **react-dropzone** — fayl yükləmək
- **signature_pad** — imza; **JSZip** — çoxlu nəticəni ZIP-də yükləmək
- **Comlink + Web Worker** — ağır işlər arxa planda
- **vite-plugin-pwa** — offline iş
- **Vitest** (unit), **Playwright** (brauzerdə ssenari testləri)
- **GitHub Actions → GitHub Pages** — hər push-da avtomatik yerləşdirmə

Qəsdən istifadə olunmayanlar: Ghostscript, MuPDF (AGPL).

İstisna (istifadəçi təsdiqi, 2026-12-12): **libheif-js** (LGPL-3.0) HEIC/HEIF
fotolarını açmaq üçün. Kodla birlikdə yığılmır: ayrıca fayl kimi
`public/vendor/libheif/` qovluğunda durur (lisenziya mətni yanında) və yalnız
brauzer HEIC-i özü aça bilməyəndə Web Worker-də yüklənir. Fayl əvəz oluna bilir,
bu da LGPL tələbini ödəyir.

## 8. Məhdudiyyətlər

- Server yoxdur; bütün kod statik fayllardır.
- Şəbəkə sorğusu yalnız saytın öz statik faylları üçün (kod, şriftlər, OCR
  dil faylları). Content-Security-Policy ilə xarici sorğular bağlanmalıdır.
- Hədəf brauzerlər: Chrome, Edge, Firefox, Safari-nin son 2 versiyası.
- Hədəf ölçü: 100 MB-a qədər fayl və ya 500 səhifəyə qədər PDF rahat
  işləməlidir. Daha böyük fayllarda istifadəçiyə xəbərdarlıq göstərilir.
- Uzun əməliyyatlarda irəliləyiş göstəricisi və "Ləğv et" düyməsi olmalıdır.
- Lisenziya: layihə MIT.
- Səhifə nömrəsi, su nişanı, redaktə kimi mətn əlavə edən alətlər
  Azərbaycan hərflərini (ə, ğ, ı, ö, ü, ç, ş) və kirili düzgün göstərməlidir.
  Bunun üçün standart PDF şriftləri yetmir, açıq lisenziyalı Unicode şrift
  (məs. Noto Sans) PDF-ə daxil edilməlidir.

## 9. Gizlətmə (Redact) haqqında qeyd

Həqiqi gizlətmə üçün seçilmiş sahə olan səhifə rasterləşdirilir (şəkilə
çevrilir), sahə qara rənglə doldurulur və səhifə şəkil kimi geri yazılır.
Bu, həmin səhifədəki mətnin seçilə bilməsini itirir; istifadəçiyə bu barədə
xəbər verilir və istəyə görə həmin səhifəyə OCR tətbiq edilə bilər.

## 10. Qurucunun öz qərarına qalanlar

- Qovluq strukturu, komponentlərin bölünməsi, state idarəsi.
- Sıxma səviyyələrinin dəqiq parametrləri (DPI, JPEG keyfiyyəti).
- Müqayisə alətində fərqlərin vizual göstərilmə üsulu.
- Alətlərin hazırlanma sırası. Tövsiyə: əvvəl ortaq hissələr (fayl yükləmə,
  miniatürlər, worker, i18n, layout), sonra Təşkil qrupu, sonra qalanları.
- Rəng sxemi və loqo (shadcn/ui çərçivəsində, açıq və tünd tema).

## 11. Yoxlamadan sonra verilən qərarlar (Claude-un qərarları, istifadəçi dəyişə bilər)

1. **İmza** — v1-də yalnız imzanın şəkli (çəkmək, yazmaq, şəkil yükləmək).
   Kriptoqrafik elektron imza (ASAN İmza, PAdES sertifikatları) v1-də yoxdur.
   İnterfeysdə bunun hüquqi elektron imza olmadığı qısaca qeyd olunur.
2. **PDF-i redaktə et → ağ örtük** — standart olaraq yalnız üstünü örtür, amma
   istifadəçiyə xəbərdarlıq edilir və "Altdakı mətni həqiqətən sil" seçimi
   verilir. Bu seçim Gizlət alətinin prosesindən istifadə edir (§9).
3. **Offline** — tətbiqin özü, pdf.js və qpdf WASM faylları ilk açılışda
   keşlənir. OCR dil faylları və şriftlər ilk istifadədə yüklənir və keşlənir.
   İnterfeysdə hansı OCR dillərinin offline mövcud olduğu göstərilir və
   "offline üçün yüklə" düyməsi olur.
4. **Analitika** — heç bir analitika yoxdur. §4-dəki "analitika olsa belə"
   ifadəsi yalnız gələcək üçün qoruyucu qaydadır.
5. **Telefon limitləri** — telefonda hədəf 30 MB / 150 səhifə. Bundan böyük
   fayllarda xəbərdarlıq göstərilir. Emal mümkün qədər səhifə-səhifə aparılır.
6. **Gizlətmə əhatəsi** — iki üsul: sahə çəkmək və mətn axtarışı (tapılan
   hər nəticə üçün sahə avtomatik yaradılır). Əlavə olaraq "metadatanı,
   əlfəcinləri, annotasiyaları və əlavələri təmizlə" seçimi (standart: açıq).
7. **Şifrəni aç** — yalnız şifrə məlum olduqda. Şifrəsiz məhdudiyyət
   götürmə v1-də yoxdur.

## 12. Sonraya saxlananlar (v2+)

- Word/Excel/PowerPoint/HTML ↔ PDF, PDF bərpası, PDF/A (server lazımdır).
- "Studio" rejimi: bir faylda ardıcıl əməliyyatlar.
- "Sənədlərimdən soruş" aləti (OCR və mətn çıxarma üzərində).
- Kriptoqrafik elektron imza.
