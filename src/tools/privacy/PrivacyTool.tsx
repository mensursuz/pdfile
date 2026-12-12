import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, AlertTriangle, ShieldCheck } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'
import { formatBytes } from '@/lib/utils'
import type { CleanOpts, PrivacyReport } from '@/lib/pdf/inspect'

type Key = keyof CleanOpts | 'revisions' | 'forms'

export default function PrivacyTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [report, setReport] = useState<PrivacyReport | null>(null)
  const [opts, setOpts] = useState<CleanOpts>({ metadata: true, javascript: true, attachments: true, comments: true, links: false, layers: false, thumbnails: true })

  useEffect(() => {
    setReport(null)
    if (!pdf) return
    const ctrl = new AbortController()
    void runInWorker((api) => api.scanPrivacy(pdf.bytes), ctrl.signal).then(setReport, () => {})
    return () => ctrl.abort()
  }, [pdf])

  const clean = () =>
    job.run('clean.zip', async (signal) => {
      const data = await runInWorker((api) => api.cleanPrivacy(pdf.bytes, opts), signal)
      return [{ name: outputName(pdf.file.name, 'clean'), data }]
    })

  const rows: { key: Key; found: boolean; detail?: string; cleanable?: keyof CleanOpts }[] = report ? [
    { key: 'metadata', found: report.metadata.length > 0 || report.xmp, cleanable: 'metadata',
      detail: [...report.metadata.map((m) => `${m.key}: ${m.value}`), ...(report.xmp ? ['XMP'] : [])].join(' · ') },
    { key: 'javascript', found: report.javascript > 0, cleanable: 'javascript', detail: report.javascript ? t('privacy.count', { count: report.javascript }) : undefined },
    { key: 'attachments', found: report.attachments.length > 0, cleanable: 'attachments', detail: report.attachments.map((a) => `${a.name} (${formatBytes(a.size)})`).join(', ') },
    { key: 'revisions', found: report.revisions > 1, detail: report.revisions > 1 ? t('privacy.revisionsDetail', { count: report.revisions }) : undefined },
    { key: 'comments', found: report.comments > 0, cleanable: 'comments', detail: report.comments ? t('privacy.count', { count: report.comments }) : undefined },
    { key: 'links', found: report.externalLinks.length > 0, cleanable: 'links', detail: report.externalLinks.slice(0, 5).join(', ') },
    { key: 'layers', found: report.hiddenLayers, cleanable: 'layers' },
    { key: 'thumbnails', found: report.thumbnails > 0, cleanable: 'thumbnails' },
    { key: 'forms', found: report.formFields > 0, detail: report.formFields ? t('privacy.count', { count: report.formFields }) : undefined },
  ] : []
  const issues = rows.filter((r) => r.found).length

  return (
    <ToolShell
      toolId="privacy"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        <div className="space-y-4">
          <div className="max-w-xs"><FileCard pdf={pdf} onRemove={files.reset} /></div>
          {!report ? <Progress indeterminate aria-label={t('common.loading')} /> : (
            <ul className="divide-y rounded-xl border bg-card" aria-label={t('privacy.findings')}>
              {rows.map((r) => (
                <li key={r.key} className="flex gap-3 p-3">
                  {r.found
                    ? <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
                    : <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-green-600" aria-hidden />}
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{t(`privacy.items.${r.key}`)}: <span className="font-normal">{r.found ? t('privacy.found') : t('privacy.none')}</span></p>
                    {r.found && r.detail && <p className="break-words text-sm text-muted-foreground">{r.detail}</p>}
                    {r.found && <p className="text-xs text-muted-foreground">{t(`privacy.why.${r.key}`)}</p>}
                  </div>
                  {r.found && r.cleanable && (
                    <label className="flex shrink-0 items-center gap-2 text-sm">
                      <input type="checkbox" checked={opts[r.cleanable]} onChange={(e) => setOpts({ ...opts, [r.cleanable!]: e.target.checked })} />
                      {t('privacy.remove')}
                    </label>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      options={
        <>
          {report && (
            <p className="flex items-center gap-2 text-sm font-medium">
              <ShieldCheck className="size-4 text-primary" aria-hidden />
              {issues ? t('privacy.summary', { count: issues }) : t('privacy.clean')}
            </p>
          )}
          <p className="text-xs text-muted-foreground">{t('privacy.versionsNote')}</p>
          <Button size="lg" className="w-full" disabled={!report} onClick={() => void clean()}>{t('privacy.action')}</Button>
        </>
      }
    />
  )
}
