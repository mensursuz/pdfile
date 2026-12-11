import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileSpreadsheet, FileText, Presentation } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Segmented } from '@/components/ui/segmented'
import { useToolFiles } from '@/hooks/useToolFiles'
import { throwIfAborted, useJob, yieldToUI } from '@/hooks/useJob'
import { extractItems } from '@/lib/text/extract'
import { itemsToLines, pagesToBlocks, type Line } from '@/lib/text/layout'
import { itemsToGrid } from '@/lib/text/table'
import { rasterizePage } from '@/lib/raster'
import { outputName } from '@/lib/download'

export type OfficeFormat = 'docx' | 'xlsx' | 'pptx'
const TOOL = { docx: 'pdfToWord', xlsx: 'pdfToExcel', pptx: 'pdfToPpt' } as const
const ICON = { docx: FileText, xlsx: FileSpreadsheet, pptx: Presentation }
const hasText = (lines: Line[]) => lines.some((l) => /[\p{L}\p{N}]/u.test(l.text))

export function PdfToOfficeTool({ format }: { format: OfficeFormat }) {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [pictures, setPictures] = useState(false)
  const [sheets, setSheets] = useState<'page' | 'one'>('page')
  const Icon = ICON[format]

  const convert = () =>
    job.run(outputName(pdf.file.name, 'converted', format), async (signal, progress) => {
      const items = await extractItems(pdf, (f) => progress(f * 0.3), signal)
      const lines = items.map(itemsToLines)
      const textPages = lines.filter(hasText).length
      const title = pdf.file.name.replace(/\.pdf$/i, '')
      const name = pdf.file.name.replace(/\.pdf$/i, '') + '.' + format
      let data: Uint8Array
      let note: string | undefined
      if (format === 'docx') {
        const { writeDocx } = await import('@/lib/office/docx')
        const blocks = pagesToBlocks(lines)
        const pages = []
        for (let i = 0; i < pdf.pageCount; i++) {
          throwIfAborted(signal)
          // Pages without text (scans) always come as pictures, so nothing is lost.
          const image = pictures || !hasText(lines[i]) ? await rasterizePage(pdf, i, 150, 0.8) : undefined
          pages.push({ blocks: blocks[i], image })
          progress(0.3 + (0.6 * (i + 1)) / pdf.pageCount)
          await yieldToUI()
        }
        data = await writeDocx(pages, title)
        if (textPages < pdf.pageCount) note = t('pdfToOffice.scanPages', { count: pdf.pageCount - textPages })
      } else if (format === 'xlsx') {
        const { writeXlsx } = await import('@/lib/office/xlsx')
        const grids = items.map(itemsToGrid)
        const list = sheets === 'one'
          ? [{ name: title, rows: grids.flatMap((g, i) => (i && g.length ? [[], ...g] : g)) }]
          : grids.map((rows, i) => ({ name: t('common.page', { n: i + 1 }), rows }))
        data = await writeXlsx(list)
        if (!textPages) note = t('pdfToOffice.noText')
      } else {
        const { writePptx } = await import('@/lib/office/pptx')
        const slides = []
        for (let i = 0; i < pdf.pageCount; i++) {
          throwIfAborted(signal)
          const p = await rasterizePage(pdf, i, 150, 0.85)
          slides.push({ jpg: p.jpg, width: p.width, height: p.height, notes: lines[i].map((l) => l.text).join('\n') })
          progress(0.3 + (0.6 * (i + 1)) / pdf.pageCount)
          await yieldToUI()
        }
        data = await writePptx(slides, title)
      }
      return { results: [{ name, data }], note }
    })

  return (
    <ToolShell
      toolId={TOOL[format]}
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && <div className="max-w-56"><FileCard pdf={pdf} /></div>}
      options={
        <>
          {format === 'docx' && (
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="pics">{t('pdfToOffice.pictures')}</Label>
              <Switch id="pics" checked={pictures} onCheckedChange={setPictures} />
            </div>
          )}
          {format === 'xlsx' && (
            <Segmented label={t('pdfToOffice.sheets')} value={sheets} onChange={setSheets}
              options={[{ value: 'page', label: t('pdfToOffice.sheetPerPage') }, { value: 'one', label: t('pdfToOffice.oneSheet') }]} />
          )}
          <p className="text-xs text-muted-foreground">{t(`pdfToOffice.about.${format}`)}</p>
          <Button size="lg" className="w-full" onClick={() => void convert()}><Icon /> {t(`pdfToOffice.action.${format}`)}</Button>
        </>
      }
    />
  )
}
