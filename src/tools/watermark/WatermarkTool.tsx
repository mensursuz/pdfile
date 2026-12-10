import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ImagePlus, Stamp } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { PagePreview } from '@/components/tool/PagePreview'
import { PageScope, scopeIndices, type Scope } from '@/components/tool/PageScope'
import { Alert } from '@/components/tool/Alerts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { normalizeImage } from '@/lib/image/normalize'
import type { PdfImage } from '@/lib/pdf/images-to-pdf'
import { runInWorker } from '@/lib/worker-client'
import { loadFont } from '@/lib/fonts'
import { outputName } from '@/lib/download'

type Mode = 'text' | 'image'
type Layout = 'center' | 'tile'

export default function WatermarkTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [mode, setMode] = useState<Mode>('text')
  const [text, setText] = useState(() => t('watermark.default'))
  const [fontSize, setFontSize] = useState(60)
  const [color, setColor] = useState('#d32f2f')
  const [opacity, setOpacity] = useState(0.25)
  const [angle, setAngle] = useState(45)
  const [layout, setLayout] = useState<Layout>('center')
  const [image, setImage] = useState<{ img: PdfImage; url: string }>()
  const [imageScale, setImageScale] = useState(0.5)
  const [imageError, setImageError] = useState(false)
  const [scope, setScope] = useState<Scope>({ mode: 'all', text: '' })
  const picker = useRef<HTMLInputElement>(null)
  const { indices, error } = scopeIndices(scope, pdf?.pageCount ?? 0)
  const ready = mode === 'text' ? text.trim().length > 0 : !!image

  const pickImage = async (f?: File) => {
    if (!f) return
    try {
      const img = await normalizeImage(f)
      if (image) URL.revokeObjectURL(image.url)
      setImage({ img, url: URL.createObjectURL(f) })
      setImageError(false)
    } catch { setImageError(true) }
  }

  const apply = () =>
    job.run('watermarked.zip', async (signal) => {
      const font = await loadFont('bold')
      const base = { indices, fontSize, color, opacity, angle, layout }
      const opts = mode === 'text' ? { ...base, text } : { ...base, image: image!.img, imageScale }
      const data = await runInWorker((api) => api.addWatermark(pdf.bytes, opts, font), signal)
      return [{ name: outputName(pdf.file.name, 'watermarked'), data }]
    })

  const mark = (scale: number, w: number) =>
    mode === 'text'
      ? <span className="whitespace-nowrap font-bold leading-none" style={{ fontSize: fontSize * scale, color, opacity }}>{text}</span>
      : image && <img src={image.url} alt="" style={{ width: w * imageScale * scale, opacity }} />

  return (
    <ToolShell
      toolId="watermark"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        <PagePreview pdf={pdf} overlay={({ scale, width, height }) => (
          <div className="absolute inset-0 flex flex-wrap content-around items-center justify-around" style={{ gap: layout === 'tile' ? 40 * scale : 0 }}>
            {(layout === 'center' ? [0] : Array.from({ length: Math.max(4, Math.round((width * height) / 40000)) }, (_, i) => i)).map((i) => (
              <div key={i} style={{ transform: `rotate(${-angle}deg)` }} className={layout === 'center' ? 'absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2' : ''}>
                {mark(scale, width)}
              </div>
            ))}
          </div>
        )} />
      )}
      options={
        <>
          <Segmented<Mode> label={t('watermark.type')} value={mode} onChange={setMode}
            options={[{ value: 'text', label: t('watermark.text') }, { value: 'image', label: t('watermark.image') }]} />
          {mode === 'text' ? (
            <>
              <div className="space-y-2">
                <Label htmlFor="wm-text">{t('watermark.text')}</Label>
                <Input id="wm-text" value={text} onChange={(e) => setText(e.target.value)} />
              </div>
              <div className="flex gap-3">
                <div className="flex-1 space-y-2">
                  <Label htmlFor="wm-size">{t('pageNumbers.fontSize')}</Label>
                  <Input id="wm-size" type="number" min={8} max={300} value={fontSize} onChange={(e) => setFontSize(Math.min(300, Math.max(8, Number(e.target.value) || 60)))} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="wm-color">{t('common.color')}</Label>
                  <input id="wm-color" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-10 w-14 cursor-pointer rounded-md border bg-background" />
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden
                onChange={(e) => { void pickImage(e.target.files?.[0]); e.target.value = '' }} />
              <Button variant="outline" className="w-full" onClick={() => picker.current?.click()}><ImagePlus /> {t('watermark.pickImage')}</Button>
              {image && <img src={image.url} alt="" className="mx-auto max-h-20" />}
              {imageError && <Alert kind="error">{t('errors.image', { name: '' })}</Alert>}
              <Label htmlFor="wm-scale">{t('watermark.imageSize', { pct: Math.round(imageScale * 100) })}</Label>
              <input id="wm-scale" type="range" min={0.1} max={1} step={0.05} value={imageScale} onChange={(e) => setImageScale(Number(e.target.value))} className="w-full accent-primary" />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="wm-op">{t('watermark.opacity', { pct: Math.round(opacity * 100) })}</Label>
            <input id="wm-op" type="range" min={0.05} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} className="w-full accent-primary" />
            <Label htmlFor="wm-angle">{t('watermark.angle', { deg: angle })}</Label>
            <input id="wm-angle" type="range" min={-90} max={90} step={5} value={angle} onChange={(e) => setAngle(Number(e.target.value))} className="w-full accent-primary" />
          </div>
          <Segmented<Layout> label={t('watermark.layout')} value={layout} onChange={setLayout}
            options={[{ value: 'center', label: t('watermark.center') }, { value: 'tile', label: t('watermark.tile') }]} />
          {pdf && <PageScope scope={scope} onChange={setScope} pageCount={pdf.pageCount} />}
          <Button size="lg" className="w-full" disabled={!ready || !indices.length || !!error} onClick={() => void apply()}>
            <Stamp /> {t('watermark.action')}
          </Button>
        </>
      }
    />
  )
}
