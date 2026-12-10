import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RotateCcw, RotateCw } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { PageTile, pageGridClass } from '@/components/tool/PageTile'
import { Button } from '@/components/ui/button'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'

export default function RotateTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [deltas, setDeltas] = useState<number[]>([])
  const [forPdf, setForPdf] = useState<string>()
  if (pdf?.id !== forPdf) { setForPdf(pdf?.id); setDeltas(pdf ? new Array(pdf.pageCount).fill(0) : []) }

  const turn = (i: number | 'all', by: number) =>
    setDeltas((d) => d.map((v, k) => (i === 'all' || i === k ? (v + by + 360) % 360 : v)))
  const changed = deltas.some(Boolean)

  const apply = () =>
    job.run('rotated.zip', async (signal) => {
      const data = await runInWorker((api) => api.rotateEach(pdf.bytes, deltas), signal)
      return [{ name: outputName(pdf.file.name, 'rotated'), data }]
    })

  return (
    <ToolShell
      toolId="rotate"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        <>
          <p className="text-sm text-muted-foreground">{t('rotate.hint')}</p>
          <ul className={pageGridClass}>
            {deltas.map((d, i) => (
              <li key={i} className="group relative">
                <PageTile pdf={pdf} pageIndex={i} rotation={d} selected={undefined} />
                <div className="absolute inset-x-0 top-2 flex justify-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                  <Button size="icon" variant="outline" className="size-8 bg-background/95" aria-label={`${t('rotate.left')} — ${t('common.page', { n: i + 1 })}`} onClick={() => turn(i, 270)}><RotateCcw /></Button>
                  <Button size="icon" variant="outline" className="size-8 bg-background/95" aria-label={`${t('rotate.right')} — ${t('common.page', { n: i + 1 })}`} onClick={() => turn(i, 90)}><RotateCw /></Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      options={
        <>
          <p className="truncate text-sm font-medium" title={pdf?.file.name}>{pdf?.file.name}</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => turn('all', 270)}><RotateCcw /> {t('rotate.allLeft')}</Button>
            <Button variant="outline" onClick={() => turn('all', 90)}><RotateCw /> {t('rotate.allRight')}</Button>
          </div>
          <Button size="lg" className="w-full" disabled={!changed} onClick={() => void apply()}>
            <RotateCw /> {t('rotate.action')}
          </Button>
        </>
      }
    />
  )
}
