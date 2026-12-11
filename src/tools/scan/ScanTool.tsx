import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, FileImage, ImagePlus } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { SortableGrid } from '@/components/tool/SortableGrid'
import { ImageCard } from '@/components/tool/ImageCard'
import { Alert } from '@/components/tool/Alerts'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { useImageFiles } from '@/hooks/useImageFiles'
import { throwIfAborted, useJob } from '@/hooks/useJob'
import type { ScanFilter } from '@/lib/image/filters'
import type { PdfImage } from '@/lib/pdf/images-to-pdf'
import { filterCss, filterImage } from '@/lib/image/filter-image'
import { runInWorker } from '@/lib/worker-client'
import { CameraCapture as CameraLazy } from './CameraCapture'

export default function ScanTool() {
  const { t } = useTranslation()
  const files = useImageFiles()
  const job = useJob()
  const [camera, setCamera] = useState(false)
  const [noCamera, setNoCamera] = useState(() => !navigator.mediaDevices?.getUserMedia)
  const [filter, setFilter] = useState<ScanFilter>('original')
  const picker = useRef<HTMLInputElement>(null)
  const list = files.files

  const onUnavailable = useCallback(() => { setNoCamera(true); setCamera(false) }, [])
  const addFiles = (fl: FileList | null) => { if (fl?.length) void files.add([...fl]) }

  const create = () =>
    job.run('scan.zip', async (signal, progress) => {
      const images: PdfImage[] = []
      for (let i = 0; i < list.length; i++) {
        throwIfAborted(signal)
        images.push(await filterImage(list[i].image, filter))
        progress((i + 1) / (list.length + 1))
      }
      const data = await runInWorker((api) => api.imagesToPdf(images, { size: 'a4', orientation: 'auto', margin: 'small' }), signal)
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
      return [{ name: `scan-${stamp}.pdf`, data }]
    })

  const hiddenPicker = (
    <input ref={picker} type="file" accept="image/*" capture="environment" multiple className="sr-only" tabIndex={-1}
      aria-hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
  )
  const sources = (
    <div className="space-y-3">
      {camera ? (
        <CameraLazy onCapture={(f) => void files.add([f])} onClose={() => setCamera(false)} onUnavailable={onUnavailable} />
      ) : (
        <div className="flex flex-wrap justify-center gap-3">
          {!noCamera && <Button size="lg" onClick={() => setCamera(true)}><Camera /> {t('scan.openCamera')}</Button>}
          <Button size="lg" variant={noCamera ? 'default' : 'outline'} onClick={() => picker.current?.click()}>
            <ImagePlus /> {t('scan.pickPhotos')}
          </Button>
        </div>
      )}
      {noCamera && <Alert kind="warning">{t('scan.noCamera')}</Alert>}
      {hiddenPicker}
    </div>
  )

  return (
    <ToolShell
      toolId="scan"
      accept="image"
      multiple
      files={files}
      job={job}
      emptyState={
        <div className="space-y-4 rounded-2xl border-2 border-dashed px-6 py-10 text-center">
          <p className="text-sm text-muted-foreground">{t('scan.hint')}</p>
          {sources}
        </div>
      }
      workspace={
        <>
          {sources}
          <p className="text-sm text-muted-foreground">{t('scan.shots', { count: list.length })} · {t('common.dragHint')}</p>
          <SortableGrid items={list} getId={(f) => f.id} getLabel={(f) => f.file.name} onReorder={files.setFiles}
            render={(f) => (
              <div style={{ filter: filterCss[filter] }}>
                <ImageCard url={f.url} name={f.file.name} onRemove={() => files.remove(f.id)} />
              </div>
            )} />
        </>
      }
      options={
        <>
          <div className="space-y-2">
            <Label>{t('scan.filter')}</Label>
            <Segmented<ScanFilter> label={t('scan.filter')} value={filter} onChange={setFilter}
              options={[{ value: 'original', label: t('scan.filterOriginal') }, { value: 'gray', label: t('scan.filterGray') }, { value: 'bw', label: t('scan.filterBw') }]} />
          </div>
          <Button size="lg" className="w-full" disabled={!list.length} onClick={() => void create()}>
            <FileImage /> {t('scan.action')}
          </Button>
        </>
      }
    />
  )
}

