import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Shuffle } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { SortableGrid } from '@/components/tool/SortableGrid'
import { FileCard } from '@/components/tool/FileCard'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'

export default function AlternateTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: true })
  const job = useJob()
  const list = files.files
  const [reverse, setReverse] = useState(false)
  const ok = list.length === 2

  const mix = () =>
    job.run('mixed.zip', async (signal) => {
      const data = await runInWorker((api) => api.alternatePdfs(list[0].bytes, list[1].bytes, reverse), signal)
      return [{ name: outputName(list[0].file.name, 'mixed'), data }]
    })

  return (
    <ToolShell
      toolId="alternate"
      multiple
      files={files}
      job={job}
      workspace={
        <>
          <p className="text-sm text-muted-foreground">{t('alternate.orderHint')}</p>
          <SortableGrid
            items={list}
            getId={(f) => f.id}
            getLabel={(f) => f.file.name}
            onReorder={files.setFiles}
            render={(f) => <FileCard pdf={f} onRemove={() => files.remove(f.id)} />}
          />
        </>
      }
      options={
        <>
          {list.length < 2 && <p className="text-sm text-muted-foreground">{t('alternate.needTwo')}</p>}
          {list.length > 2 && <p role="status" className="text-sm text-destructive">{t('alternate.onlyTwo')}</p>}
          {ok && (
            <p className="text-sm text-muted-foreground">
              {t('alternate.preview', {
                first: list[0].file.name, second: list[1].file.name,
                order: reverse ? `${list[1].pageCount}, ${Math.max(1, list[1].pageCount - 1)}…` : '1, 2…',
              })}
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="rev">{t('alternate.reverse')}</Label>
            <Switch id="rev" checked={reverse} onCheckedChange={setReverse} />
          </div>
          <p className="text-xs text-muted-foreground">{t('alternate.reverseHint')}</p>
          <Button size="lg" className="w-full" disabled={!ok} onClick={() => void mix()}>
            <Shuffle /> {t('alternate.action')}
          </Button>
        </>
      }
    />
  )
}
