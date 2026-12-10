import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Scissors } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { PageTile, pageGridClass } from '@/components/tool/PageTile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { everyN, parseRanges, type PageRange } from '@/lib/pdf/ranges'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'

type Mode = 'ranges' | 'every' | 'single'
const COLORS = ['#e5322d', '#2563eb', '#16a34a', '#d97706', '#9333ea', '#0891b2']

export default function SplitTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const pageCount = pdf?.pageCount ?? 0

  const [mode, setMode] = useState<Mode>('ranges')
  const [rangesText, setRangesText] = useState('')
  const [n, setN] = useState(1)

  const parsed = useMemo((): { ranges: PageRange[]; error?: string } => {
    if (mode === 'single') return { ranges: everyN(pageCount, 1) }
    if (mode === 'every') return { ranges: everyN(pageCount, n) }
    if (!rangesText.trim()) return { ranges: [] }
    const r = parseRanges(rangesText, pageCount)
    return r.ok ? { ranges: r.ranges } : { ranges: [], error: t(`split.errors.${r.error}`, { max: pageCount }) }
  }, [mode, rangesText, n, pageCount, t])

  // Which output file each page lands in (first match), for the colour stripe.
  const groupOf = useMemo(() => {
    const m = new Map<number, number>()
    parsed.ranges.forEach((r, gi) => { for (let i = r.start; i <= r.end; i++) if (!m.has(i)) m.set(i, gi) })
    return m
  }, [parsed.ranges])

  const split = () =>
    job.run(outputName(pdf.file.name, 'split', 'zip'), async (signal) => {
      const parts = await runInWorker((api) => api.splitPdf(pdf.bytes, parsed.ranges), signal)
      return parts.map((data, i) => {
        const r = parsed.ranges[i]
        const label = r.start === r.end ? `${r.start + 1}` : `${r.start + 1}-${r.end + 1}`
        return { name: outputName(pdf.file.name, label), data }
      })
    })

  return (
    <ToolShell
      toolId="split"
      multiple={false}
      files={files}
      job={job}
      workspace={
        pdf && (
          <ul className={pageGridClass}>
            {Array.from({ length: pageCount }, (_, i) => {
              const g = groupOf.get(i)
              return (
                <li key={i}>
                  <PageTile pdf={pdf} pageIndex={i} dimmed={g === undefined && parsed.ranges.length > 0}
                    accent={g === undefined ? undefined : COLORS[g % COLORS.length]} />
                </li>
              )
            })}
          </ul>
        )
      }
      options={
        <>
          <p className="truncate text-sm font-medium" title={pdf?.file.name}>{pdf?.file.name}</p>
          <div className="space-y-2">
            <Label>{t('split.mode')}</Label>
            <Segmented<Mode>
              label={t('split.mode')}
              value={mode}
              onChange={setMode}
              options={[
                { value: 'ranges', label: t('split.modeRanges') },
                { value: 'every', label: t('split.modeEvery') },
                { value: 'single', label: t('split.modeSingle') },
              ]}
            />
          </div>
          {mode === 'ranges' && (
            <div className="space-y-2">
              <Label htmlFor="ranges">{t('split.rangesLabel')}</Label>
              <Input id="ranges" value={rangesText} onChange={(e) => setRangesText(e.target.value)}
                placeholder={t('common.rangePlaceholder')} aria-invalid={!!parsed.error}
                aria-describedby={parsed.error ? 'ranges-err' : undefined} />
              {parsed.error && <p id="ranges-err" className="text-sm text-destructive">{parsed.error}</p>}
            </div>
          )}
          {mode === 'every' && (
            <div className="space-y-2">
              <Label htmlFor="every">{t('split.everyLabel')}</Label>
              <Input id="every" type="number" min={1} max={Math.max(1, pageCount)} value={n}
                onChange={(e) => setN(Math.max(1, Number(e.target.value) || 1))} />
            </div>
          )}
          {parsed.ranges.length > 0 && (
            <p className="text-sm text-muted-foreground">{t('split.preview', { count: parsed.ranges.length })}</p>
          )}
          <Button size="lg" className="w-full" disabled={parsed.ranges.length === 0} onClick={() => void split()}>
            <Scissors /> {t('split.action')}
          </Button>
        </>
      }
    />
  )
}
