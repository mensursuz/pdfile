import { useTranslation } from 'react-i18next'
import { Images } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { Button } from '@/components/ui/button'
import { useToolFiles } from '@/hooks/useToolFiles'
import { throwIfAborted, useJob, yieldToUI } from '@/hooks/useJob'
import { runInWorker } from '@/lib/worker-client'
import { pixelsToPng } from '@/lib/image/raw-to-png'
import { outputName, type OutputFile } from '@/lib/download'

export default function ExtractImagesTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]

  const extract = () =>
    job.run(outputName(pdf.file.name, 'images', 'zip'), async (signal, progress) => {
      const { images, skipped } = await runInWorker((api) => api.extractPdfImages(pdf.bytes), signal)
      const out: OutputFile[] = []
      for (let i = 0; i < images.length; i++) {
        throwIfAborted(signal)
        const img = images[i]
        const name = (ext: string) => outputName(pdf.file.name, `image-${String(i + 1).padStart(3, '0')}`, ext)
        if (img.kind === 'pixels') out.push({ name: name('png'), data: await pixelsToPng(img.width, img.height, img.rgba) })
        else out.push({ name: name(img.kind), data: img.bytes })
        progress((i + 1) / images.length)
        await yieldToUI()
      }
      const notes = [out.length ? t('extractImages.found', { count: out.length }) : t('extractImages.none')]
      if (skipped) notes.push(t('extractImages.skipped', { count: skipped }))
      return { results: out, note: notes.join(' ') }
    })

  return (
    <ToolShell
      toolId="extractImages"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && <div className="max-w-56"><FileCard pdf={pdf} /></div>}
      options={
        <>
          <p className="text-sm text-muted-foreground">{t('extractImages.info')}</p>
          <Button size="lg" className="w-full" onClick={() => void extract()}><Images /> {t('extractImages.action')}</Button>
        </>
      }
    />
  )
}
