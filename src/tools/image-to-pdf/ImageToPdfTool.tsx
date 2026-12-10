import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileImage } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { SortableGrid } from '@/components/tool/SortableGrid'
import { ImageCard } from '@/components/tool/ImageCard'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { useImageFiles } from '@/hooks/useImageFiles'
import { useJob } from '@/hooks/useJob'
import type { MarginOpt, OrientationOpt, PageSizeOpt } from '@/lib/image/layout'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'

export function PageOptions(props: {
  size: PageSizeOpt; setSize: (v: PageSizeOpt) => void
  orientation: OrientationOpt; setOrientation: (v: OrientationOpt) => void
  margin: MarginOpt; setMargin: (v: MarginOpt) => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <div className="space-y-2">
        <Label>{t('imageToPdf.pageSize')}</Label>
        <Segmented<PageSizeOpt> label={t('imageToPdf.pageSize')} value={props.size} onChange={props.setSize}
          options={[{ value: 'fit', label: t('imageToPdf.fit') }, { value: 'a4', label: 'A4' }, { value: 'letter', label: 'Letter' }]} />
      </div>
      {props.size !== 'fit' && (
        <div className="space-y-2">
          <Label>{t('imageToPdf.orientation')}</Label>
          <Segmented<OrientationOpt> label={t('imageToPdf.orientation')} value={props.orientation} onChange={props.setOrientation}
            options={[{ value: 'auto', label: t('imageToPdf.auto') }, { value: 'portrait', label: t('imageToPdf.portrait') }, { value: 'landscape', label: t('imageToPdf.landscape') }]} />
        </div>
      )}
      <div className="space-y-2">
        <Label>{t('imageToPdf.margin')}</Label>
        <Segmented<MarginOpt> label={t('imageToPdf.margin')} value={props.margin} onChange={props.setMargin}
          options={[{ value: 'none', label: t('imageToPdf.marginNone') }, { value: 'small', label: t('imageToPdf.marginSmall') }, { value: 'large', label: t('imageToPdf.marginLarge') }]} />
      </div>
    </>
  )
}

export default function ImageToPdfTool() {
  const { t } = useTranslation()
  const files = useImageFiles()
  const job = useJob()
  const [size, setSize] = useState<PageSizeOpt>('a4')
  const [orientation, setOrientation] = useState<OrientationOpt>('auto')
  const [margin, setMargin] = useState<MarginOpt>('small')
  const list = files.files

  const convert = () =>
    job.run('images.zip', async (signal) => {
      const data = await runInWorker((api) => api.imagesToPdf(list.map((f) => f.image), { size, orientation, margin }), signal)
      return [{ name: outputName(list[0].file.name, 'pdf'), data }]
    })

  return (
    <ToolShell
      toolId="imageToPdf"
      accept="image"
      multiple
      files={files}
      job={job}
      workspace={
        <>
          <p className="text-sm text-muted-foreground">{t('common.dragHint')}</p>
          <SortableGrid items={list} getId={(f) => f.id} getLabel={(f) => f.file.name} onReorder={files.setFiles}
            render={(f) => <ImageCard url={f.url} name={f.file.name} onRemove={() => files.remove(f.id)} />} />
        </>
      }
      options={
        <>
          <PageOptions size={size} setSize={setSize} orientation={orientation} setOrientation={setOrientation} margin={margin} setMargin={setMargin} />
          <Button size="lg" className="w-full" disabled={!list.length} onClick={() => void convert()}>
            <FileImage /> {t('imageToPdf.action')}
          </Button>
        </>
      }
    />
  )
}
