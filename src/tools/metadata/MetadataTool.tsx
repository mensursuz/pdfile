import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Save, Eraser } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'
import type { Metadata, MetadataInfo } from '@/lib/pdf/inspect'

const TEXT_FIELDS = ['title', 'author', 'subject', 'keywords', 'creator', 'producer'] as const
/** ISO → value for <input type="datetime-local"> in local time, and back. */
const toLocal = (iso: string) => {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : '')

export default function MetadataTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [info, setInfo] = useState<MetadataInfo | null>(null)
  const [m, setM] = useState<Metadata | null>(null)

  useEffect(() => {
    setInfo(null); setM(null)
    if (!pdf) return
    const ctrl = new AbortController()
    void runInWorker((api) => api.readMetadata(pdf.bytes), ctrl.signal).then((r) => { setInfo(r); setM(r) }, () => {})
    return () => ctrl.abort()
  }, [pdf])

  const run = (removeAll: boolean) =>
    job.run('metadata.zip', async (signal) => {
      const data = await runInWorker((api) => api.writeMetadata(pdf.bytes, m!, { removeAll }), signal)
      return { results: [{ name: outputName(pdf.file.name, removeAll ? 'no-metadata' : 'metadata'), data }], note: removeAll ? t('metadata.removedNote') : undefined }
    })

  return (
    <ToolShell
      toolId="metadata"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        <div className="space-y-4">
          <div className="max-w-xs"><FileCard pdf={pdf} onRemove={files.reset} /></div>
          {!m ? <Progress indeterminate aria-label={t('common.loading')} /> : (
            <div className="grid gap-3 sm:grid-cols-2">
              {TEXT_FIELDS.map((k) => (
                <div key={k} className="space-y-1.5">
                  <Label htmlFor={`m-${k}`}>{t(`metadata.${k}`)}</Label>
                  <Input id={`m-${k}`} value={m[k]} onChange={(e) => setM({ ...m, [k]: e.target.value })} />
                </div>
              ))}
              {(['created', 'modified'] as const).map((k) => (
                <div key={k} className="space-y-1.5">
                  <Label htmlFor={`m-${k}`}>{t(`metadata.${k}`)}</Label>
                  <Input id={`m-${k}`} type="datetime-local" value={toLocal(m[k])} onChange={(e) => setM({ ...m, [k]: fromLocal(e.target.value) })} />
                </div>
              ))}
            </div>
          )}
          {info && info.custom.length > 0 && <p className="text-sm text-muted-foreground">{t('metadata.custom', { keys: info.custom.join(', ') })}</p>}
        </div>
      )}
      options={
        <>
          <p className="text-sm text-muted-foreground">{t('metadata.hint')}</p>
          {info && <p className="text-sm">{info.hasXmp ? t('metadata.hasXmp') : t('metadata.noXmp')}</p>}
          <Button size="lg" className="w-full" disabled={!m} onClick={() => void run(false)}><Save /> {t('metadata.save')}</Button>
          <Button size="lg" variant="outline" className="w-full" disabled={!m} onClick={() => void run(true)}><Eraser /> {t('metadata.removeAll')}</Button>
          <p className="text-xs text-muted-foreground">{t('metadata.removeAllHint')}</p>
        </>
      }
    />
  )
}
