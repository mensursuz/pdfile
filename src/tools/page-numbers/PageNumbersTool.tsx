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
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { formatPageNumber, type Position } from '@/lib/pdf/constants'
import { runInWorker } from '@/lib/worker-client'
import { loadFont } from '@/lib/fonts'
import { outputName } from '@/lib/download'

export default function PageNumbersTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const templates = ['{n}', '{n} / {total}', `${t('pageNumbers.word')} {n}`, `${t('pageNumbers.word')} {n} / {total}`, '- {n} -']
  const [template, setTemplate] = useState('{n}')
  const [position, setPosition] = useState<Position>('bottom-center')
  const [start, setStart] = useState(1)
  const [fontSize, setFontSize] = useState(11)
  const [margin, setMargin] = useState(28)
  const [color, setColor] = useState('#000000')
  const [scope, setScope] = useState<Scope>({ mode: 'all', text: '' })
  const [preview, setPreview] = useState(0)
  const { indices, error } = scopeIndices(scope, pdf?.pageCount ?? 0)
  const total = start + indices.length - 1
  const k = indices.indexOf(preview)

  const apply = () =>
    job.run('numbered.zip', async (signal) => {
      const font = await loadFont()
      const data = await runInWorker((api) => api.addPageNumbers(pdf.bytes, { indices, position, template, start, fontSize, margin, color }, font), signal)
      return [{ name: outputName(pdf.file.name, 'numbered'), data }]
    })

  const [v, h] = position.split('-')
  return (
    <ToolShell
      toolId="pageNumbers"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        <PagePreview pdf={pdf} page={preview} onPage={setPreview} overlay={({ scale }) => k >= 0 && (
          <span className="absolute whitespace-nowrap leading-none" style={{
            fontSize: fontSize * scale, color,
            [v === 'top' ? 'top' : 'bottom']: margin * scale,
            ...(h === 'left' ? { left: margin * scale } : h === 'right' ? { right: margin * scale } : { left: '50%', transform: 'translateX(-50%)' }),
          }}>{formatPageNumber(template, start + k, total)}</span>
        )} />
      )}
      options={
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
          {pdf && <PageScope scope={scope} onChange={setScope} pageCount={pdf.pageCount} />}
          <Button size="lg" className="w-full" disabled={!indices.length || !!error || !template.includes('{n}')} onClick={() => void apply()}>
            <ListOrdered /> {t('pageNumbers.action')}
          </Button>
        </>
      }
    />
  )
}
