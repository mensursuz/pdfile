import { useTranslation } from 'react-i18next'
import { Combine } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { SortableGrid } from '@/components/tool/SortableGrid'
import { FileCard } from '@/components/tool/FileCard'
import { Button } from '@/components/ui/button'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'

export default function MergeTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: true })
  const job = useJob()
  const list = files.files
  const enough = list.length >= 2

  const merge = () =>
    job.run(outputName(list[0].file.name, 'merged', 'zip'), async (signal) => {
      const data = await runInWorker((api) => api.mergePdfs(list.map((f) => f.bytes)), signal)
      return [{ name: outputName(list[0].file.name, 'merged'), data }]
    })

  return (
    <ToolShell
      toolId="merge"
      multiple
      files={files}
      job={job}
      workspace={
        <>
          <p className="text-sm text-muted-foreground">{t('common.dragHint')}</p>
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
          {!enough && <p className="text-sm text-muted-foreground">{t('merge.minFiles')}</p>}
          <Button size="lg" className="w-full" disabled={!enough} onClick={() => void merge()}>
            <Combine /> {t('merge.action')}
          </Button>
        </>
      }
    />
  )
}
