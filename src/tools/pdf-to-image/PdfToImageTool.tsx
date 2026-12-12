import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileImage } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { PageTile, pageGridClass } from '@/components/tool/PageTile'
import { PageScope, scopeIndices, type Scope } from '@/components/tool/PageScope'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { useToolFiles } from '@/hooks/useToolFiles'
import { throwIfAborted, useJob, yieldToUI } from '@/hooks/useJob'
import { renderPage, renderPageCanvas } from '@/lib/render'
import { outputName, type OutputFile } from '@/lib/download'

type Fmt = 'jpg' | 'png' | 'tiff'
type Dpi = '72' | '150' | '300'

export default function PdfToImageTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [format, setFormat] = useState<Fmt>('jpg')
  const [dpi, setDpi] = useState<Dpi>('150')
  const [quality, setQuality] = useState(0.9)
  const [tiffColor, setTiffColor] = useState<'color' | 'grey'>('color')
  const [scope, setScope] = useState<Scope>({ mode: 'all', text: '' })
  const { indices, error } = scopeIndices(scope, pdf?.pageCount ?? 0)

  const toTiff = () =>
    job.run(outputName(pdf.file.name, 'tiff', 'zip'), async (signal, progress) => {
      const { flattenRgba, prepareTiffPage, assembleTiff } = await import('@/lib/image/tiff')
      const pages = []
      let reduced = false
      for (let k = 0; k < indices.length; k++) {
        throwIfAborted(signal)
        const r = await renderPageCanvas(pdf, indices[k], Number(dpi))
        reduced ||= r.reduced
        const { width, height } = r.canvas
        const rgba = r.canvas.getContext('2d')!.getImageData(0, 0, width, height).data
        r.canvas.width = r.canvas.height = 0
        const grey = tiffColor === 'grey'
        pages.push(await prepareTiffPage({ width, height, data: flattenRgba(rgba, grey), channels: grey ? 1 : 3, dpi: Number(dpi) }))
        progress((k + 1) / indices.length)
        await yieldToUI()
      }
      return { results: [{ name: outputName(pdf.file.name, 'pages', 'tif').replace('-pages.tif', '.tif'), data: assembleTiff(pages) }], note: reduced ? t('pdfToImage.reduced') : undefined }
    })

  const convert = () =>
    format === 'tiff' ? toTiff() : job.run(outputName(pdf.file.name, 'images', 'zip'), async (signal, progress) => {
      const out: OutputFile[] = []
      let reduced = false
      for (let k = 0; k < indices.length; k++) {
        throwIfAborted(signal)
        const r = await renderPage(pdf, indices[k], { format: format as 'jpg' | 'png', dpi: Number(dpi), quality })
        reduced ||= r.reduced
        out.push({ name: outputName(pdf.file.name, String(indices[k] + 1), format), data: r.bytes })
        progress((k + 1) / indices.length)
        await yieldToUI()
      }
      return { results: out, note: reduced ? t('pdfToImage.reduced') : undefined }
    })

  return (
    <ToolShell
      toolId="pdfToImage"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        <ul className={pageGridClass}>
          {Array.from({ length: pdf.pageCount }, (_, i) => (
            <li key={i}><PageTile pdf={pdf} pageIndex={i} dimmed={!indices.includes(i)} /></li>
          ))}
        </ul>
      )}
      options={
        <>
          <p className="truncate text-sm font-medium" title={pdf?.file.name}>{pdf?.file.name}</p>
          <div className="space-y-2">
            <Label>{t('pdfToImage.format')}</Label>
            <Segmented<Fmt> label={t('pdfToImage.format')} value={format} onChange={setFormat}
              options={[{ value: 'jpg', label: 'JPG' }, { value: 'png', label: 'PNG' }, { value: 'tiff', label: 'TIFF' }]} />
          </div>
          {format === 'tiff' && (
            <div className="space-y-2">
              <Segmented<'color' | 'grey'> label={t('pdfToImage.tiffColor')} value={tiffColor} onChange={setTiffColor}
                options={[{ value: 'color', label: t('pdfToImage.tiffRgb') }, { value: 'grey', label: t('pdfToImage.tiffGrey') }]} />
              <p className="text-xs text-muted-foreground">{t('pdfToImage.tiffHint')}</p>
            </div>
          )}
          <div className="space-y-2">
            <Label>{t('pdfToImage.dpi')}</Label>
            <Segmented<Dpi> label={t('pdfToImage.dpi')} value={dpi} onChange={setDpi}
              options={[{ value: '72', label: t('pdfToImage.dpiLow') }, { value: '150', label: t('pdfToImage.dpiMid') }, { value: '300', label: t('pdfToImage.dpiHigh') }]} />
          </div>
          {format === 'jpg' && (
            <div className="space-y-2">
              <Label htmlFor="q">{t('pdfToImage.quality', { q: Math.round(quality * 100) })}</Label>
              <input id="q" type="range" min={0.6} max={1} step={0.05} value={quality} onChange={(e) => setQuality(Number(e.target.value))} className="w-full accent-primary" />
            </div>
          )}
          {pdf && <PageScope scope={scope} onChange={setScope} pageCount={pdf.pageCount} />}
          <Button size="lg" className="w-full" disabled={!indices.length || !!error} onClick={() => void convert()}>
            <FileImage /> {t('pdfToImage.action')}
          </Button>
        </>
      }
    />
  )
}
