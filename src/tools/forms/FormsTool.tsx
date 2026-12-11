import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FormInput, PenLine } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { Alert } from '@/components/tool/Alerts'
import { PageThumb } from '@/components/tool/PageThumb'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Progress } from '@/components/ui/progress'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { loadFont } from '@/lib/fonts'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'
import type { FieldInfo, FieldValue } from '@/lib/pdf/forms'

export default function FormsTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [fields, setFields] = useState<FieldInfo[] | null>(null)
  const [values, setValues] = useState<Record<string, FieldValue>>({})
  const [flatten, setFlatten] = useState(false)

  useEffect(() => {
    setFields(null)
    setValues({})
    if (!pdf) return
    const ctrl = new AbortController()
    void runInWorker((api) => api.readFields(pdf.bytes), ctrl.signal).then((f) => {
      setFields(f)
      setValues(Object.fromEntries(f.map((x) => [x.name, x.value])))
    }, () => !ctrl.signal.aborted && setFields([]))
    return () => ctrl.abort()
  }, [pdf])

  const set = (name: string, v: FieldValue) => setValues((s) => ({ ...s, [name]: v }))

  const save = () =>
    job.run(outputName(pdf.file.name, 'filled'), async (signal) => {
      const font = await loadFont('regular')
      const bytes = await runInWorker((api) => api.fillForm(pdf.bytes, values, { flatten }, font), signal)
      return [{ name: outputName(pdf.file.name, flatten ? 'flattened' : 'filled'), data: bytes }]
    })

  const byPage = new Map<number, FieldInfo[]>()
  fields?.forEach((f) => byPage.set(f.page, [...(byPage.get(f.page) ?? []), f]))

  const input = (f: FieldInfo) => {
    const id = `field-${f.name}`
    const v = values[f.name]
    switch (f.type) {
      case 'text':
        return f.multiline
          ? <textarea id={id} rows={3} maxLength={f.maxLength} disabled={f.readOnly} value={v as string} onChange={(e) => set(f.name, e.target.value)} className="w-full rounded-md border bg-background p-2 text-sm" />
          : <Input id={id} maxLength={f.maxLength} disabled={f.readOnly} value={v as string} onChange={(e) => set(f.name, e.target.value)} />
      case 'checkbox':
        return <Switch id={id} disabled={f.readOnly} checked={v as boolean} onCheckedChange={(c) => set(f.name, c)} />
      case 'dropdown': case 'radio':
        return (
          <select id={id} disabled={f.readOnly} value={v as string} onChange={(e) => set(f.name, e.target.value)} className="h-10 w-full rounded-md border bg-background px-2 text-sm">
            <option value="">—</option>
            {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        )
      case 'list':
        return (
          <select id={id} multiple disabled={f.readOnly} value={v as string[]} className="w-full rounded-md border bg-background p-1 text-sm"
            onChange={(e) => set(f.name, Array.from(e.target.selectedOptions, (o) => o.value))}>
            {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        )
      default: return null
    }
  }

  return (
    <ToolShell
      toolId="forms"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        fields === null ? <Progress indeterminate aria-label={t('common.loading')} /> :
        fields.length === 0 ? (
          <div className="space-y-3">
            <Alert kind="warning">{t('forms.none')}</Alert>
            <Button asChild variant="outline"><Link to="/edit"><PenLine /> {t('forms.useEdit')}</Link></Button>
          </div>
        ) : (
          <div className="space-y-6">
            {[...byPage].map(([page, list]) => (
              <section key={page} className="flex gap-4">
                {page >= 0 && <div className="hidden w-28 shrink-0 sm:block"><PageThumb pdf={pdf} pageIndex={page} width={112} /></div>}
                <div className="min-w-0 flex-1 space-y-3">
                  <h3 className="text-sm font-semibold">{page >= 0 ? t('common.page', { n: page + 1 }) : t('forms.other')}</h3>
                  {list.map((f) => (
                    <div key={f.name} className={f.type === 'checkbox' ? 'flex items-center justify-between gap-3' : 'space-y-1'}>
                      <Label htmlFor={`field-${f.name}`} className="break-all">{f.name}{f.readOnly && ` (${t('forms.readOnly')})`}</Label>
                      {input(f)}
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )
      )}
      options={
        <>
          {fields && fields.length > 0 && <p className="text-sm">{t('forms.count', { count: fields.length })}</p>}
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="flatten">{t('forms.flatten')}</Label>
            <Switch id="flatten" checked={flatten} onCheckedChange={setFlatten} />
          </div>
          <p className="text-xs text-muted-foreground">{t('forms.flattenHint')}</p>
          <Button size="lg" className="w-full" disabled={!fields?.length} onClick={() => void save()}><FormInput /> {t('forms.action')}</Button>
        </>
      }
    />
  )
}
