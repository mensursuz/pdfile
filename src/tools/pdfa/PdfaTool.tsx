import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Archive } from 'lucide-react'
import iccUrl from '@/assets/icc/sRGB_IEC61966-2-1.icc?url'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { Alert } from '@/components/tool/Alerts'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { useToolFiles } from '@/hooks/useToolFiles'
import { throwIfAborted, useJob, yieldToUI } from '@/hooks/useJob'
import { rasterizePage } from '@/lib/raster'
import type { RasterPage } from '@/lib/pdf/raster-pdf'
import { loadFont } from '@/lib/fonts'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'

type Quality = '150' | '200' | '300'

export default function PdfaTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [quality, setQuality] = useState<Quality>('200')

  const convert = () =>
    job.run(outputName(pdf.file.name, 'pdfa'), async (signal, progress) => {
      const pages: RasterPage[] = []
      let words = 0
      for (let i = 0; i < pdf.pageCount; i++) {
        throwIfAborted(signal)
        const p = await rasterizePage(pdf, i, Number(quality))
        words += p.words.length
        pages.push(p)
        progress((0.85 * (i + 1)) / pdf.pageCount)
        await yieldToUI()
      }
      const [font, icc] = await Promise.all([loadFont('regular'), fetch(iccUrl).then((r) => r.arrayBuffer()).then((b) => new Uint8Array(b))])
      const title = pdf.file.name.replace(/\.pdf$/i, '')
      const data = await runInWorker((api) => api.rasterPdf(pages, font, { icc, title }), signal)
      return { results: [{ name: outputName(pdf.file.name, 'pdfa'), data }], note: words ? t('pdfa.done') : t('pdfa.noText') }
    })

  return (
    <ToolShell
      toolId="pdfa"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && <div className="max-w-56"><FileCard pdf={pdf} /></div>}
      options={
        <>
          <Segmented label={t('pdfa.quality')} value={quality} onChange={setQuality}
            options={[{ value: '150', label: '150 DPI' }, { value: '200', label: '200 DPI' }, { value: '300', label: '300 DPI' }]} />
          <Alert kind="warning">{t('pdfa.how')}</Alert>
          <Button size="lg" className="w-full" onClick={() => void convert()}><Archive /> {t('pdfa.action')}</Button>
        </>
      }
    />
  )
}
