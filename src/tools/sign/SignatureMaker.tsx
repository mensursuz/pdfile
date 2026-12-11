import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Eraser, Upload } from 'lucide-react'
import '@fontsource/caveat/400.css'
import '@fontsource/marck-script/400.css'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { removeWhite, trimToPng } from '@/lib/image/trim'
import { cn } from '@/lib/utils'

export type Signature = { bytes: Uint8Array; width: number; height: number; url: string }
type Mode = 'draw' | 'type' | 'upload'

const COLORS = ['#111827', '#1d4ed8']
const FONTS = ['Caveat', 'Marck Script']
const W = 600, H = 200, DPR = 2

/** Create a signature image: draw it, type it in a handwriting font, or upload a photo. */
export function SignatureMaker({ onDone }: { onDone: (s: Signature) => void }) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<Mode>('draw')
  const [color, setColor] = useState(COLORS[0])
  const [name, setName] = useState('')
  const [font, setFont] = useState(FONTS[0])
  const [whiteBg, setWhiteBg] = useState(true)
  const [upload, setUpload] = useState<HTMLImageElement | null>(null)
  const [empty, setEmpty] = useState(true)
  const canvas = useRef<HTMLCanvasElement>(null)
  const last = useRef<{ x: number; y: number } | null>(null)

  const ctx = () => canvas.current!.getContext('2d')!
  const clear = () => { ctx().clearRect(0, 0, W * DPR, H * DPR); setEmpty(true) }

  // Typed and uploaded signatures are re-rendered whenever their inputs change.
  useEffect(() => {
    if (mode === 'draw' || !canvas.current) return
    const c = ctx()
    c.clearRect(0, 0, W * DPR, H * DPR)
    if (mode === 'type') {
      if (!name.trim()) { setEmpty(true); return }
      void document.fonts.load(`72px "${font}"`, name).then(() => {
        c.clearRect(0, 0, W * DPR, H * DPR)
        let size = 96 * DPR
        c.font = `${size}px "${font}", cursive`
        const tw = c.measureText(name).width
        if (tw > W * DPR * 0.92) { size *= (W * DPR * 0.92) / tw; c.font = `${size}px "${font}", cursive` }
        c.fillStyle = color
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText(name, (W * DPR) / 2, (H * DPR) / 2)
        setEmpty(false)
      })
    } else if (upload) {
      const s = Math.min((W * DPR) / upload.naturalWidth, (H * DPR) / upload.naturalHeight)
      const w = upload.naturalWidth * s, h = upload.naturalHeight * s
      c.drawImage(upload, (W * DPR - w) / 2, (H * DPR - h) / 2, w, h)
      if (whiteBg) removeWhite(canvas.current)
      setEmpty(false)
    } else setEmpty(true)
  }, [mode, name, font, color, upload, whiteBg])

  const pos = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * W * DPR, y: ((e.clientY - r.top) / r.height) * H * DPR }
  }
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    if (mode !== 'draw') return
    e.currentTarget.setPointerCapture(e.pointerId)
    last.current = pos(e)
    const c = ctx()
    c.fillStyle = color
    c.beginPath(); c.arc(last.current.x, last.current.y, 1.6 * DPR, 0, Math.PI * 2); c.fill()
    setEmpty(false)
  }
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!last.current) return
    const p = pos(e)
    const c = ctx()
    c.strokeStyle = color
    c.lineWidth = 3.2 * DPR
    c.lineCap = c.lineJoin = 'round'
    const mid = { x: (last.current.x + p.x) / 2, y: (last.current.y + p.y) / 2 }
    c.beginPath(); c.moveTo(last.current.x, last.current.y); c.quadraticCurveTo(last.current.x, last.current.y, mid.x, mid.y); c.lineTo(p.x, p.y); c.stroke()
    last.current = p
  }

  const pick = (file?: File) => {
    if (!file) return
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { setUpload(img); URL.revokeObjectURL(url) }
    img.onerror = () => URL.revokeObjectURL(url)
    img.src = url
  }

  const done = async () => {
    const s = await trimToPng(canvas.current!)
    if (s) onDone(s)
  }

  return (
    <div className="space-y-3">
      <Segmented<Mode> label={t('sign.create')} value={mode} onChange={(m) => { setMode(m); if (m === 'draw') clear() }}
        options={[{ value: 'draw', label: t('sign.draw') }, { value: 'type', label: t('sign.type') }, { value: 'upload', label: t('sign.upload') }]} />
      <canvas
        ref={canvas}
        width={W * DPR}
        height={H * DPR}
        aria-label={t('sign.pad')}
        className={cn('aspect-[3/1] w-full rounded-lg border bg-white', mode === 'draw' && 'cursor-crosshair touch-none')}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={() => { last.current = null }}
        onPointerCancel={() => { last.current = null }}
      />
      {mode === 'type' && (
        <div className="space-y-2">
          <Label htmlFor="sig-name">{t('sign.name')}</Label>
          <Input id="sig-name" value={name} onChange={(e) => setName(e.target.value)} />
          <div className="flex gap-2">
            {FONTS.map((f) => (
              <button key={f} type="button" onClick={() => setFont(f)} style={{ fontFamily: `"${f}", cursive` }}
                className={cn('flex-1 rounded-md border px-2 py-1 text-xl', font === f && 'border-primary bg-primary/5')} aria-pressed={font === f}>
                {name.trim() || t('sign.sample')}
              </button>
            ))}
          </div>
        </div>
      )}
      {mode === 'upload' && (
        <div className="space-y-2">
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed p-2 text-sm hover:bg-muted">
            <Upload className="size-4" /> {t('sign.chooseImage')}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
          </label>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="white">{t('sign.removeWhite')}</Label>
            <Switch id="white" checked={whiteBg} onCheckedChange={setWhiteBg} />
          </div>
        </div>
      )}
      <div className="flex items-center gap-2">
        {mode !== 'upload' && COLORS.map((c) => (
          <button key={c} type="button" onClick={() => setColor(c)} aria-label={t('common.color') + ' ' + c} aria-pressed={color === c}
            className={cn('size-7 rounded-full ring-offset-2', color === c && 'ring-2 ring-primary')} style={{ background: c }} />
        ))}
        {mode === 'draw' && <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={clear}><Eraser /> {t('sign.clear')}</Button>}
      </div>
      <Button type="button" className="w-full" disabled={empty} onClick={() => void done()}>{t('sign.use')}</Button>
    </div>
  )
}
