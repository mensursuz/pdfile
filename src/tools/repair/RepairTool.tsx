import { useTranslation } from 'react-i18next'
import { FileWarning, Wrench } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { Button } from '@/components/ui/button'
import { useFileSet } from '@/hooks/useFileSet'
import { throwIfAborted, useJob, yieldToUI } from '@/hooks/useJob'
import { disposePdf, loadDamagedPdfFiles } from '@/lib/files'
import { isPdfError } from '@/lib/pdf/errors'
import { rasterizePage } from '@/lib/raster'
import type { RasterPage } from '@/lib/pdf/raster-pdf'
import { loadFont } from '@/lib/fonts'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'
import { formatBytes } from '@/lib/utils'

export default function RepairTool() {
  const { t } = useTranslation()
  const files = useFileSet(loadDamagedPdfFiles, disposePdf, false)
  const job = useJob()
  const pdf = files.files[0]

  const repair = () =>
    job.run(outputName(pdf.file.name, 'repaired'), async (signal, progress) => {
      const name = outputName(pdf.file.name, 'repaired')
      try {
        const r = await runInWorker((api) => api.repairPdf(pdf.bytes), signal)
        const note = r.method === 'qpdf'
          ? (r.warnings.length ? t('repair.fixed', { count: r.warnings.length, pages: r.pageCount }) : t('repair.healthy', { pages: r.pageCount }))
          : t('repair.rebuilt', { pages: r.pageCount })
        return { results: [{ name, data: r.bytes }], note }
      } catch (e) {
        // The structure is beyond repair, but if pdf.js can still draw the pages, rebuild from pictures + text.
        if (!pdf.pageCount || (isPdfError(e) && e.code === 'encrypted')) throw e
        const pages: RasterPage[] = []
        for (let i = 0; i < pdf.pageCount; i++) {
          throwIfAborted(signal)
          pages.push(await rasterizePage(pdf, i, 150))
          progress((0.8 * (i + 1)) / pdf.pageCount)
          await yieldToUI()
        }
        const font = await loadFont('regular')
        const data = await runInWorker((api) => api.rasterPdf(pages, font), signal)
        return { results: [{ name, data }], note: t('repair.rendered', { pages: pdf.pageCount }) }
      }
    })

  return (
    <ToolShell
      toolId="repair"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        pdf.pageCount ? <div className="max-w-56"><FileCard pdf={pdf} /></div> : (
          <div className="flex max-w-56 flex-col items-center gap-2 rounded-xl border bg-card p-6 text-center">
            <FileWarning className="size-12 text-muted-foreground" />
            <p className="w-full truncate text-sm font-medium" title={pdf.file.name}>{pdf.file.name}</p>
            <p className="text-xs text-muted-foreground">{t('repair.unreadable')} · {formatBytes(pdf.bytes.byteLength)}</p>
          </div>
        )
      )}
      options={
        <>
          <p className="text-sm text-muted-foreground">{t('repair.about')}</p>
          <Button size="lg" className="w-full" onClick={() => void repair()}><Wrench /> {t('repair.action')}</Button>
        </>
      }
    />
  )
}
