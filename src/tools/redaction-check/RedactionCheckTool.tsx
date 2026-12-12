import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, CheckCircle2, EyeOff } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { Alert } from '@/components/tool/Alerts'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { useToolFiles } from '@/hooks/useToolFiles'
import { throwIfAborted, useJob, yieldToUI } from '@/hooks/useJob'
import { findCoveredText, type CoveredText } from '@/lib/covered'
import { flattenPage } from '@/lib/flatten-page'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'
import type { FlatPage } from '@/lib/pdf/redact'

export default function RedactionCheckTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [hits, setHits] = useState<CoveredText[] | null>(null)
  const [scanned, setScanned] = useState(0)

  useEffect(() => {
    setHits(null)
    setScanned(0)
    if (!pdf) return
    const ctrl = new AbortController()
    void findCoveredText(pdf, setScanned, ctrl.signal).then(setHits, () => {})
    return () => ctrl.abort()
  }, [pdf])

  const pages = hits ? [...new Set(hits.map((h) => h.page))].sort((a, b) => a - b) : []

  const fix = () =>
    job.run(outputName(pdf.file.name, 'redacted'), async (signal, progress) => {
      const flats: FlatPage[] = []
      for (let k = 0; k < pages.length; k++) {
        throwIfAborted(signal)
        // The page already looks right; drawing it as an image drops the hidden text.
        flats.push(await flattenPage(pdf, pages[k], []))
        progress((k + 1) / (pages.length + 1))
        await yieldToUI()
      }
      const bytes = await runInWorker((api) => api.applyRedactions(pdf.bytes, flats, { clean: true }), signal)
      return { results: [{ name: outputName(pdf.file.name, 'redacted'), data: bytes }], note: t('redactionCheck.fixed', { count: pages.length }) }
    })

  return (
    <ToolShell
      toolId="redactionCheck"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        <div className="space-y-4">
          <div className="max-w-xs"><FileCard pdf={pdf} onRemove={files.reset} /></div>
          {!hits ? <Progress value={scanned * 100} aria-label={t('redactionCheck.scanning')} /> : !hits.length ? (
            <p className="flex items-center gap-2 font-medium"><CheckCircle2 className="size-5 text-green-600" aria-hidden /> {t('redactionCheck.clean')}</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card" aria-label={t('redactionCheck.findings')}>
              {pages.map((p) => (
                <li key={p} className="flex gap-3 p-3">
                  <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
                  <div className="min-w-0">
                    <p className="font-medium">{t('redactionCheck.page', { n: p + 1 })}</p>
                    {hits.filter((h) => h.page === p).map((h, i) => (
                      <p key={i} className="break-words text-sm">
                        <span className="text-muted-foreground">{t(`redactionCheck.cover.${h.cover}`)}:</span> «{h.text}»
                      </p>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      options={
        <>
          {hits && (
            <p className="text-sm font-medium">
              {hits.length ? t('redactionCheck.summary', { count: hits.length, pages: pages.length }) : t('redactionCheck.clean')}
            </p>
          )}
          <p className="text-xs text-muted-foreground">{t('redactionCheck.how')}</p>
          {hits && hits.length > 0 && <Alert kind="warning">{t('redactionCheck.fixNote')}</Alert>}
          <Button size="lg" className="w-full" disabled={!hits?.length} onClick={() => void fix()}><EyeOff /> {t('redactionCheck.action')}</Button>
        </>
      }
    />
  )
}
