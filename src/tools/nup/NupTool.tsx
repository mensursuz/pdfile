import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Grid2x2 } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { PageTile, pageGridClass } from '@/components/tool/PageTile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'
import type { NupOpts, PaperSize } from '@/lib/pdf/nup'

const MM = 72 / 25.4
const selectClass = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm'

export default function NupTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [perSheet, setPerSheet] = useState<NupOpts['perSheet']>(2)
  const [paper, setPaper] = useState<PaperSize>('A4')
  const [orientation, setOrientation] = useState<NupOpts['orientation']>('auto')
  const [marginMm, setMarginMm] = useState(10)
  const [gapMm, setGapMm] = useState(5)
  const [border, setBorder] = useState(false)
  const [order, setOrder] = useState<NupOpts['order']>('rows')

  const apply = () =>
    job.run('nup.zip', async (signal) => {
      const o: NupOpts = { perSheet, paper, orientation, margin: marginMm * MM, gap: gapMm * MM, border, order }
      const data = await runInWorker((api) => api.nupPdf(pdf.bytes, o), signal)
      return [{ name: outputName(pdf.file.name, `${perSheet}-up`), data }]
    })

  const sheets = pdf ? Math.ceil(pdf.pageCount / perSheet) : 0
  return (
    <ToolShell
      toolId="nup"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        <ul className={pageGridClass}>
          {Array.from({ length: pdf.pageCount }, (_, i) => (
            <li key={i}><PageTile pdf={pdf} pageIndex={i} accent={['#e5322d', '#2563eb'][Math.floor(i / perSheet) % 2]} /></li>
          ))}
        </ul>
      )}
      options={
        <>
          <div className="space-y-2">
            <Label>{t('nup.perSheet')}</Label>
            <Segmented<string> label={t('nup.perSheet')} value={String(perSheet)} onChange={(v) => setPerSheet(Number(v) as NupOpts['perSheet'])}
              options={['2', '4', '6', '9', '16'].map((v) => ({ value: v, label: v }))} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="paper">{t('nup.paper')}</Label>
              <select id="paper" className={selectClass} value={paper} onChange={(e) => setPaper(e.target.value as PaperSize)}>
                {(['A4', 'A3', 'A5', 'Letter', 'Legal'] as const).map((p) => <option key={p} value={p}>{p}</option>)}
                <option value="source">{t('nup.paperSource')}</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="orient">{t('nup.orientation')}</Label>
              <select id="orient" className={selectClass} value={orientation} onChange={(e) => setOrientation(e.target.value as NupOpts['orientation'])}>
                <option value="auto">{t('nup.auto')}</option>
                <option value="portrait">{t('nup.portrait')}</option>
                <option value="landscape">{t('nup.landscape')}</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="margin">{t('nup.margin')}</Label>
              <Input id="margin" type="number" min={0} max={50} value={marginMm} onChange={(e) => setMarginMm(Math.max(0, Number(e.target.value) || 0))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="gap">{t('nup.gap')}</Label>
              <Input id="gap" type="number" min={0} max={50} value={gapMm} onChange={(e) => setGapMm(Math.max(0, Number(e.target.value) || 0))} />
            </div>
          </div>
          <div className="space-y-2">
            <Label>{t('nup.order')}</Label>
            <Segmented<NupOpts['order']> label={t('nup.order')} value={order} onChange={setOrder}
              options={[{ value: 'rows', label: t('nup.orderRows') }, { value: 'columns', label: t('nup.orderColumns') }]} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="border">{t('nup.border')}</Label>
            <Switch id="border" checked={border} onCheckedChange={setBorder} />
          </div>
          {pdf && <p className="text-sm text-muted-foreground">{t('nup.preview', { count: sheets })}</p>}
          <Button size="lg" className="w-full" disabled={!pdf} onClick={() => void apply()}>
            <Grid2x2 /> {t('nup.action')}
          </Button>
        </>
      }
    />
  )
}
