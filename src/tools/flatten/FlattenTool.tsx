import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Layers } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { runInWorker } from '@/lib/worker-client'
import { loadFont } from '@/lib/fonts'
import { outputName, type OutputFile } from '@/lib/download'
import type { FlattenOpts } from '@/lib/pdf/flatten'

export default function FlattenTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: true })
  const job = useJob()
  const list = files.files
  const [o, setO] = useState<FlattenOpts>({ forms: true, annotations: true, javascript: true })

  const run = () =>
    job.run('flattened.zip', async (signal) => {
      const font = await loadFont()
      const out: OutputFile[] = []
      let fields = 0, annots = 0
      for (const f of list) {
        const r = await runInWorker((api) => api.flattenPdf(f.bytes, o, font), signal)
        fields += r.fields
        annots += r.annotations
        out.push({ name: outputName(f.file.name, 'flattened'), data: r.bytes })
      }
      return { results: out, note: t('flatten.result', { fields, annots }) }
    })

  return (
    <ToolShell
      toolId="flatten"
      multiple
      files={files}
      job={job}
      workspace={
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
          {list.map((f) => <li key={f.id}><FileCard pdf={f} onRemove={() => files.remove(f.id)} /></li>)}
        </ul>
      }
      options={
        <>
          {(['forms', 'annotations', 'javascript'] as const).map((k) => (
            <div key={k} className="space-y-1">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor={`fl-${k}`}>{t(`flatten.${k}`)}</Label>
                <Switch id={`fl-${k}`} checked={o[k]} onCheckedChange={(v) => setO({ ...o, [k]: v })} />
              </div>
              <p className="text-xs text-muted-foreground">{t(`flatten.${k}Hint`)}</p>
            </div>
          ))}
          <Button size="lg" className="w-full" disabled={!list.length || !(o.forms || o.annotations || o.javascript)} onClick={() => void run()}>
            <Layers /> {t('flatten.action')}
          </Button>
        </>
      }
    />
  )
}
