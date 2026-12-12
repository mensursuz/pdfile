import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ListOrdered } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { PagePreview } from '@/components/tool/PagePreview'
import { PageScope, scopeIndices, type Scope } from '@/components/tool/PageScope'
import { PositionPicker } from '@/components/tool/PositionPicker'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { batesLabel, formatPageNumber, formatTemplate, type Position } from '@/lib/pdf/constants'
import type { StampText } from '@/lib/pdf/stamp'
import type { LoadedPdf } from '@/lib/files'
import { runInWorker } from '@/lib/worker-client'
import { loadFont } from '@/lib/fonts'
import { outputName } from '@/lib/download'

type Mode = 'numbers' | 'headerFooter' | 'bates'
const POSITIONS: Position[] = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right']
const baseName = (f: File) => f.name.replace(/\.[^.]+$/, '')

export default function PageNumbersTool() {
  const { t, i18n } = useTranslation()
  const files = useToolFiles({ multiple: true })
  const job = useJob()
  const list = files.files
  const [fileIdx, setFileIdx] = useState(0)
  const pdf: LoadedPdf | undefined = list[Math.min(fileIdx, list.length - 1)]
  const [mode, setMode] = useState<Mode>('numbers')
  const templates = ['{n}', '{n} / {total}', `${t('pageNumbers.word')} {n}`, `${t('pageNumbers.word')} {n} / {total}`, '- {n} -']
  const [template, setTemplate] = useState('{n}')
  const [position, setPosition] = useState<Position>('bottom-center')
  const [start, setStart] = useState(1)
  const [fontSize, setFontSize] = useState(11)
  const [margin, setMargin] = useState(28)
  const [color, setColor] = useState('#000000')
  const [scope, setScope] = useState<Scope>({ mode: 'all', text: '' })
  const [preview, setPreview] = useState(0)
  const [slots, setSlots] = useState<Partial<Record<Position, string>>>({ 'top-left': '{file}', 'top-right': '{date}', 'bottom-center': '{page} / {total}' })
  const [prefix, setPrefix] = useState('ABC-')
  const [suffix, setSuffix] = useState('')
  const [digits, setDigits] = useState(6)
  const [batesPos, setBatesPos] = useState<Position>('bottom-right')
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const date = i18n.language === 'en' ? now.toLocaleDateString('en-GB') : `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}`

  /** Texts to draw on one file; `first` = first Bates number of this file. */
  const itemsFor = (f: LoadedPdf, first: number): StampText[] => {
    if (mode === 'bates') return Array.from({ length: f.pageCount }, (_, i) => ({ page: i, position: batesPos, text: batesLabel(prefix, first + i, digits, suffix) }))
    const { indices } = scopeIndices(scope, f.pageCount)
    const sorted = [...indices].sort((a, b) => a - b)
    const total = start + sorted.length - 1
    if (mode === 'numbers') return sorted.map((pi, k) => ({ page: pi, position, text: formatPageNumber(template, start + k, total) }))
    return sorted.flatMap((pi, k) => POSITIONS.filter((p) => slots[p]?.trim()).map((p) => ({
      page: pi, position: p, text: formatTemplate(slots[p]!, { page: start + k, total, date, file: baseName(f.file) }),
    })))
  }

  // Bates numbering continues from one file to the next.
  const firstNumbers = list.reduce<number[]>((acc, _f, i) => [...acc, i === 0 ? start : acc[i - 1] + list[i - 1].pageCount], [])
  const previewItems = pdf ? itemsFor(pdf, firstNumbers[list.indexOf(pdf)] ?? start).filter((it) => it.page === preview) : []
  const { indices, error } = scopeIndices(scope, pdf?.pageCount ?? 0)
  const suffixName = mode === 'bates' ? 'bates' : mode === 'headerFooter' ? 'header-footer' : 'numbered'

  const apply = () =>
    job.run(`${suffixName}.zip`, async (signal) => {
      const font = await loadFont()
      const out = []
      for (let i = 0; i < list.length; i++) {
        const f = list[i]
        const items = itemsFor(f, firstNumbers[i])
        const data = await runInWorker((api) => api.addStampTexts(f.bytes, items, { fontSize, margin, color }, font), signal)
        out.push({ name: outputName(f.file.name, suffixName), data })
      }
      const note = mode === 'bates' && list.length
        ? t('pageNumbers.batesRange', { from: batesLabel(prefix, start, digits, suffix), to: batesLabel(prefix, firstNumbers[list.length - 1] + list[list.length - 1].pageCount - 1, digits, suffix) })
        : undefined
      return { results: out, note }
    })

  const valid = mode === 'bates' ? true
    : mode === 'numbers' ? indices.length > 0 && !error && template.includes('{n}')
      : indices.length > 0 && !error && POSITIONS.some((p) => slots[p]?.trim())

  return (
    <ToolShell
      toolId="pageNumbers"
      multiple
      files={files}
      job={job}
      workspace={pdf && (
        <div className="space-y-2">
          {list.length > 1 && (
            <select aria-label={t('pageNumbers.previewFile')} value={list.indexOf(pdf)} onChange={(e) => { setFileIdx(Number(e.target.value)); setPreview(0) }}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
              {list.map((f, i) => <option key={f.id} value={i}>{f.file.name}</option>)}
            </select>
          )}
          <PagePreview pdf={pdf} page={Math.min(preview, pdf.pageCount - 1)} onPage={setPreview} overlay={({ scale }) => previewItems.map((it) => {
            const [v, h] = it.position.split('-')
            return (
              <span key={it.position} className="absolute whitespace-nowrap leading-none" style={{
                fontSize: fontSize * scale, color,
                [v === 'top' ? 'top' : 'bottom']: margin * scale,
                ...(h === 'left' ? { left: margin * scale } : h === 'right' ? { right: margin * scale } : { left: '50%', transform: 'translateX(-50%)' }),
              }}>{it.text}</span>
            )
          })} />
        </div>
      )}
      options={
        <>
          <div className="space-y-2">
            <Label>{t('pageNumbers.mode')}</Label>
            <Segmented<Mode> label={t('pageNumbers.mode')} value={mode} onChange={setMode} options={[
              { value: 'numbers', label: t('pageNumbers.modeNumbers') },
              { value: 'headerFooter', label: t('pageNumbers.modeHeaderFooter') },
              { value: 'bates', label: t('pageNumbers.modeBates') },
            ]} />
          </div>

          {mode === 'numbers' && (
            <>
              <div className="flex gap-4">
                <div className="space-y-2"><Label>{t('pageNumbers.position')}</Label><PositionPicker value={position} onChange={setPosition} /></div>
                <div className="flex-1 space-y-2">
                  <Label htmlFor="start">{t('pageNumbers.start')}</Label>
                  <Input id="start" type="number" min={0} value={start} onChange={(e) => setStart(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
                  <Label htmlFor="size">{t('pageNumbers.fontSize')}</Label>
                  <Input id="size" type="number" min={6} max={72} value={fontSize} onChange={(e) => setFontSize(Math.min(72, Math.max(6, Number(e.target.value) || 11)))} />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="tpl">{t('pageNumbers.format')}</Label>
                <select id="tpl" value={templates.includes(template) ? template : ''} onChange={(e) => e.target.value && setTemplate(e.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  {templates.map((tp) => <option key={tp} value={tp}>{formatPageNumber(tp, 1, 12)}</option>)}
                  <option value="">{t('pageNumbers.custom')}</option>
                </select>
                <Input aria-label={t('pageNumbers.custom')} value={template} onChange={(e) => setTemplate(e.target.value)} />
                <p className="text-xs text-muted-foreground">{t('pageNumbers.templateHint')}</p>
              </div>
            </>
          )}

          {mode === 'headerFooter' && (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-1.5">
                {POSITIONS.map((p) => (
                  <Input key={p} aria-label={t(`positions.${p}`)} title={t(`positions.${p}`)} placeholder={t(`positions.${p}`)} value={slots[p] ?? ''}
                    className={p.startsWith('bottom') ? 'mt-6' : undefined}
                    onChange={(e) => setSlots((s) => ({ ...s, [p]: e.target.value }))} />
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{t('pageNumbers.headerHint')}</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="start">{t('pageNumbers.start')}</Label>
                  <Input id="start" type="number" min={0} value={start} onChange={(e) => setStart(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="size">{t('pageNumbers.fontSize')}</Label>
                  <Input id="size" type="number" min={6} max={72} value={fontSize} onChange={(e) => setFontSize(Math.min(72, Math.max(6, Number(e.target.value) || 11)))} />
                </div>
              </div>
            </div>
          )}

          {mode === 'bates' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="prefix">{t('pageNumbers.prefix')}</Label>
                  <Input id="prefix" value={prefix} onChange={(e) => setPrefix(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="suffix">{t('pageNumbers.suffix')}</Label>
                  <Input id="suffix" value={suffix} onChange={(e) => setSuffix(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="start">{t('pageNumbers.start')}</Label>
                  <Input id="start" type="number" min={0} value={start} onChange={(e) => setStart(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="digits">{t('pageNumbers.digits')}</Label>
                  <Input id="digits" type="number" min={1} max={12} value={digits} onChange={(e) => setDigits(Math.min(12, Math.max(1, Number(e.target.value) || 1)))} />
                </div>
              </div>
              <div className="flex gap-4">
                <div className="space-y-2"><Label>{t('pageNumbers.position')}</Label><PositionPicker value={batesPos} onChange={setBatesPos} /></div>
                <div className="flex-1 space-y-2">
                  <Label htmlFor="size">{t('pageNumbers.fontSize')}</Label>
                  <Input id="size" type="number" min={6} max={72} value={fontSize} onChange={(e) => setFontSize(Math.min(72, Math.max(6, Number(e.target.value) || 11)))} />
                  <p className="text-xs text-muted-foreground">{t('pageNumbers.batesExample', { example: batesLabel(prefix, start, digits, suffix) })}</p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">{t('pageNumbers.batesHint')}</p>
            </>
          )}

          <div className="flex gap-3">
            <div className="flex-1 space-y-2">
              <Label htmlFor="margin">{t('pageNumbers.margin')}</Label>
              <Input id="margin" type="number" min={0} max={200} value={margin} onChange={(e) => setMargin(Math.max(0, Number(e.target.value) || 0))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="color">{t('common.color')}</Label>
              <input id="color" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-10 w-14 cursor-pointer rounded-md border bg-background" />
            </div>
          </div>
          {pdf && mode !== 'bates' && <PageScope scope={scope} onChange={setScope} pageCount={pdf.pageCount} />}
          <Button size="lg" className="w-full" disabled={!valid} onClick={() => void apply()}>
            <ListOrdered /> {t(mode === 'numbers' ? 'pageNumbers.action' : mode === 'bates' ? 'pageNumbers.actionBates' : 'pageNumbers.actionHeader')}
          </Button>
        </>
      }
    />
  )
}
