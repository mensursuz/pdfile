# pdfile

Brauzerdə işləyən pulsuz PDF alətləri (iLovePDF kimi), serversiz: fayllar
istifadəçinin kompüterindən çıxmır.

- Dizayn sənədi: `docs/superpowers/specs/2026-12-10-pdf-tool-design.md`.
  İşə başlamazdan əvvəl onu oxu, qərarlar orada qeyd olunub.
- İstifadəçi ilə Azərbaycan dilində danış.
- Stack: Vite + React + TypeScript, Tailwind + shadcn/ui, pdf-lib, pdfjs-dist,
  tesseract.js, qpdf (WASM), react-i18next (az/en/ru), GitHub Pages.
- Qaydalar: fayl məzmunu heç vaxt şəbəkəyə getmir; AGPL asılılıqlar yoxdur;
  ağır işlər Web Worker-də; OCR dil faylları saytın öz `public/` qovluğundan.
- Vəziyyət: 7 mərhələnin hamısı qurulub (23 alət, PWA), üstəlik 9 əlavə alət
  (bərpa, PDF/A, PDF ↔ Word/Excel/PowerPoint (köhnə .doc/.xls/.ppt da), HTML → PDF) və mövcud mətnin redaktəsi. İcra qeydi:
  `docs/superpowers/plans/2026-12-10-phases3-7-record.md`. Növbəti addım:
  istifadəçinin test rəyini tətbiq etmək. Yoxlama: `npm test`, `npm run build`,
  `npm run smoke`.
