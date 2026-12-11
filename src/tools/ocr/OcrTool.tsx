import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ScanText } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Segmented } from '@/components/ui/segmented'
import { useToolFiles } from '@/hooks/useToolFiles'
import { throwIfAborted, useJob } from '@/hooks/useJob'
import { renderPageCanvas } from '@/lib/render'
import { extractLines } from '@/lib/text/extract'
import { hasTextLayer } from '@/lib/text/layout'
import { createOcr, type OcrLang } from '@/lib/ocr'
import { LanguagePicker } from './LanguagePicker'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'
import type { TextLayer } from '@/lib/pdf/ocr-overlay'

type Out = 'pdf' | 'txt'
const DPI = 300

export default function OcrTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [langs, setLangs] = useState<OcrLang[]>(['aze', 'eng'])
  const [out, setOut] = useState<Out>('pdf')
  const [skipText, setSkipText] = useState(true)
  const recognize = () =>
    job.run(outputName(pdf.file.name, 'ocr', out), async (signal, progress) => {
      // Pages that already have real text are skipped (OCR would only duplicate it).
      let todo = Array.from({ length: pdf.pageCount }, (_, i) => i)
      if (skipText) {
        const lines = await extractLines(pdf, (f) => progress(f * 0.05), signal)
        todo = todo.filter((i) => !hasTextLayer([lines[i]]))
        if (!todo.length) return { results: [], note: t('ocr.nothing') }
      }
      let step = 0
      const report = (status: string, p: number) => {
        if (status === 'recognizing text') progress(0.05 + (0.9 * (step + p)) / todo.length)
      }
      const worker = await createOcr(langs, DPI, report)
      const stop = () => void worker.terminate()
      signal.addEventListener('abort', stop)
      try {
        const layers: TextLayer[] = []
        const texts: string[] = []
        for (step = 0; step < todo.length; step++) {
          throwIfAborted(signal)
          const { canvas } = await renderPageCanvas(pdf, todo[step], DPI)
          const r = await worker.recognize(canvas, { pdfTextOnly: true }, { text: true, pdf: out === 'pdf' })
          canvas.width = canvas.height = 0
          if (r.data.pdf) layers.push({ index: todo[step], pdf: new Uint8Array(r.data.pdf) })
          texts.push(`--- ${t('common.page', { n: todo[step] + 1 })} ---\n\n${r.data.text.trim()}\n`)
        }
        throwIfAborted(signal)
        const note = t('ocr.done', { count: todo.length })
        if (out === 'txt') return { results: [{ name: outputName(pdf.file.name, 'ocr', 'txt'), data: new TextEncoder().encode(texts.join('\n')) }], note }
        const bytes = await runInWorker((api) => api.overlayTextLayers(pdf.bytes, layers), signal)
        progress(1)
        return { results: [{ name: outputName(pdf.file.name, 'ocr'), data: bytes }], note }
      } finally {
        signal.removeEventListener('abort', stop)
        void worker.terminate().catch(() => {})
      }
    })

  return (
    <ToolShell
      toolId="ocr"
      multiple={false}
      files={files}
      job={job}
      intro={<div className="rounded-xl border bg-card p-4"><LanguagePicker langs={langs} onChange={setLangs} /></div>}
      workspace={pdf && <div className="max-w-56"><FileCard pdf={pdf} /></div>}
      options={
        <>
          <LanguagePicker langs={langs} onChange={setLangs} />
          <div className="space-y-2">
            <Label>{t('ocr.output')}</Label>
            <Segmented<Out> label={t('ocr.output')} value={out} onChange={setOut}
              options={[{ value: 'pdf', label: t('ocr.outPdf') }, { value: 'txt', label: t('ocr.outTxt') }]} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="skip-text">{t('ocr.skipText')}</Label>
            <Switch id="skip-text" checked={skipText} onCheckedChange={setSkipText} />
          </div>
          <p className="text-xs text-muted-foreground">{t('ocr.hint')}</p>
          <Button size="lg" className="w-full" disabled={!langs.length} onClick={() => void recognize()}>
            <ScanText /> {t('ocr.action')}
          </Button>
        </>
      }
    />
  )
}
