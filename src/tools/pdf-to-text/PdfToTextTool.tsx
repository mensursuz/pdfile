import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Copy, FileText, ScanText } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { extractLines } from '@/lib/text/extract'
import { hasTextLayer, pagesToMarkdown, pagesToText } from '@/lib/text/layout'
import { outputName } from '@/lib/download'

type Fmt = 'txt' | 'md'
const PREVIEW_CHARS = 20_000

export default function PdfToTextTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [format, setFormat] = useState<Fmt>('md')
  const [text, setText] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const extract = () =>
    job.run('text.zip', async (signal, progress) => {
      setText(null)
      const pages = await extractLines(pdf, progress, signal)
      if (!hasTextLayer(pages)) return { results: [], note: t('pdfToText.noText') }
      const out = format === 'md' ? pagesToMarkdown(pages) : pagesToText(pages)
      setText(out)
      return [{ name: outputName(pdf.file.name, 'text', format), data: new TextEncoder().encode(out) }]
    })

  const copy = async () => {
    if (text === null) return
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const noText = job.state.status === 'done' && job.state.results.length === 0
  return (
    <ToolShell
      toolId="pdfToText"
      multiple={false}
      files={files}
      job={job}
      resultExtra={
        noText ? (
          <div className="text-center">
            <Button asChild variant="outline"><Link to="/ocr"><ScanText /> {t('pdfToText.useOcr')}</Link></Button>
          </div>
        ) : text !== null && (
          <div className="mx-auto max-w-3xl space-y-2 pb-6">
            <div className="flex items-center justify-between">
              <Label htmlFor="preview">{t('pdfToText.preview')}</Label>
              <Button variant="ghost" size="sm" onClick={() => void copy()}><Copy /> {copied ? t('common.copied') : t('common.copy')}</Button>
            </div>
            <textarea id="preview" readOnly value={text.slice(0, PREVIEW_CHARS)} className="h-80 w-full rounded-lg border bg-muted/40 p-3 font-mono text-sm" />
          </div>
        )
      }
      workspace={pdf && <div className="max-w-56"><FileCard pdf={pdf} /></div>}
      options={
        <>
          <div className="space-y-2">
            <Label>{t('pdfToText.format')}</Label>
            <Segmented<Fmt> label={t('pdfToText.format')} value={format} onChange={setFormat}
              options={[{ value: 'md', label: t('pdfToText.md') }, { value: 'txt', label: t('pdfToText.txt') }]} />
          </div>
          <Button size="lg" className="w-full" onClick={() => void extract()}><FileText /> {t('pdfToText.action')}</Button>
        </>
      }
    />
  )
}
