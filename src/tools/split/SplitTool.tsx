import { useEffect, useMemo, useState } from 'react'
import * as Comlink from 'comlink'
import { useTranslation } from 'react-i18next'
import { Scissors } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { PageTile, pageGridClass } from '@/components/tool/PageTile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { everyN, parseRanges, type PageRange } from '@/lib/pdf/ranges'
import { bookmarkRanges, normText, safeFileName, textSplitRanges } from '@/lib/pdf/split-modes'
import { pagesContaining, readBookmarks, type Bookmark } from '@/lib/outline'
import { openDoc } from '@/lib/pdfjs'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'

type Mode = 'ranges' | 'every' | 'single' | 'bookmarks' | 'size' | 'text' | 'half'
const COLORS = ['#e5322d', '#2563eb', '#16a34a', '#d97706', '#9333ea', '#0891b2']
const MB = 1024 * 1024

export default function SplitTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const pageCount = pdf?.pageCount ?? 0

  const [mode, setMode] = useState<Mode>('ranges')
  const [rangesText, setRangesText] = useState('')
  const [n, setN] = useState(1)
  const [level, setLevel] = useState<'1' | '2' | '3'>('1')
  const [bookmarks, setBookmarks] = useState<Bookmark[] | null>(null)
  const [maxMb, setMaxMb] = useState(5)
  const [needle, setNeedle] = useState('')
  const [hits, setHits] = useState<boolean[] | null>(null)
  const [direction, setDirection] = useState<'vertical' | 'horizontal'>('vertical')
  const [rtl, setRtl] = useState(false)

  // Bookmarks: read once per file.
  useEffect(() => {
    setBookmarks(null)
    if (!pdf) return
    let live = true
    void openDoc(pdf.id, pdf.bytes).then((d) => readBookmarks(d, 3)).then((b) => live && setBookmarks(b), () => live && setBookmarks([]))
    return () => { live = false }
  }, [pdf])

  // Text search, debounced.
  useEffect(() => {
    setHits(null)
    const q = normText(needle.trim())
    if (!pdf || mode !== 'text' || !q) return
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      void openDoc(pdf.id, pdf.bytes).then((d) => pagesContaining(d, q, normText, ctrl.signal)).then(setHits, () => {})
    }, 400)
    return () => { clearTimeout(timer); ctrl.abort() }
  }, [pdf, mode, needle])

  const parsed = useMemo((): { ranges: PageRange[]; names?: string[]; error?: string } => {
    switch (mode) {
      case 'single': return { ranges: everyN(pageCount, 1) }
      case 'every': return { ranges: everyN(pageCount, n) }
      case 'bookmarks': {
        const chosen = (bookmarks ?? []).filter((b) => b.level <= Number(level))
        const r = bookmarkRanges(chosen, pageCount)
        return bookmarks && !bookmarks.length ? { ranges: [], error: t('split.noBookmarks') } : r
      }
      case 'text': {
        if (!hits) return { ranges: [] }
        if (!hits.some(Boolean)) return { ranges: [], error: t('split.textNotFound') }
        return { ranges: textSplitRanges(hits) }
      }
      case 'size': case 'half': return { ranges: [] }
      default: {
        if (!rangesText.trim()) return { ranges: [] }
        const r = parseRanges(rangesText, pageCount)
        return r.ok ? { ranges: r.ranges } : { ranges: [], error: t(`split.errors.${r.error}`, { max: pageCount }) }
      }
    }
  }, [mode, rangesText, n, pageCount, t, bookmarks, level, hits])

  // Which output file each page lands in (first match), for the colour stripe.
  const groupOf = useMemo(() => {
    const m = new Map<number, number>()
    parsed.ranges.forEach((r, gi) => { for (let i = r.start; i <= r.end; i++) if (!m.has(i)) m.set(i, gi) })
    return m
  }, [parsed.ranges])

  const label = (r: PageRange) => (r.start === r.end ? `${r.start + 1}` : `${r.start + 1}-${r.end + 1}`)

  const split = () => {
    if (mode === 'half') {
      return job.run('halves.zip', async (signal) => {
        const data = await runInWorker((api) => api.splitHalves(pdf.bytes, { direction, rtl }), signal)
        return [{ name: outputName(pdf.file.name, 'halves'), data }]
      })
    }
    if (mode === 'size') {
      return job.run(outputName(pdf.file.name, 'split', 'zip'), async (signal, progress) => {
        const parts = await runInWorker((api) => api.splitBySize(pdf.bytes, Math.round(maxMb * MB), Comlink.proxy(progress)), signal)
        const big = parts.filter((p) => p.tooBig).map((p) => p.range.start + 1)
        return {
          results: parts.map((p) => ({ name: outputName(pdf.file.name, label(p.range)), data: p.data })),
          note: big.length ? t('split.sizeTooBig', { pages: big.join(', '), size: maxMb }) : t('split.sizeDone', { count: parts.length }),
        }
      })
    }
    return job.run(outputName(pdf.file.name, 'split', 'zip'), async (signal) => {
      const parts = await runInWorker((api) => api.splitPdf(pdf.bytes, parsed.ranges), signal)
      return parts.map((data, i) => {
        const r = parsed.ranges[i]
        const name = parsed.names
          ? `${String(i + 1).padStart(2, '0')} ${safeFileName(parsed.names[i], label(r))}.pdf`
          : outputName(pdf.file.name, label(r))
        return { name, data }
      })
    })
  }

  const ready = mode === 'half' || (mode === 'size' ? maxMb > 0 : parsed.ranges.length > 0)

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
                { value: 'bookmarks', label: t('split.modeBookmarks') },
                { value: 'size', label: t('split.modeSize') },
                { value: 'text', label: t('split.modeText') },
                { value: 'half', label: t('split.modeHalf') },
              ]}
            />
          </div>
          {mode === 'ranges' && (
            <div className="space-y-2">
              <Label htmlFor="ranges">{t('split.rangesLabel')}</Label>
              <Input id="ranges" value={rangesText} onChange={(e) => setRangesText(e.target.value)}
                placeholder={t('common.rangePlaceholder')} aria-invalid={!!parsed.error}
                aria-describedby={parsed.error ? 'ranges-err' : undefined} />
            </div>
          )}
          {mode === 'every' && (
            <div className="space-y-2">
              <Label htmlFor="every">{t('split.everyLabel')}</Label>
              <Input id="every" type="number" min={1} max={Math.max(1, pageCount)} value={n}
                onChange={(e) => setN(Math.max(1, Number(e.target.value) || 1))} />
            </div>
          )}
          {mode === 'bookmarks' && (
            <div className="space-y-2">
              <Label>{t('split.bookmarkLevel')}</Label>
              <Segmented<'1' | '2' | '3'> label={t('split.bookmarkLevel')} value={level} onChange={setLevel}
                options={[{ value: '1', label: '1' }, { value: '2', label: '1–2' }, { value: '3', label: '1–3' }]} />
              <p className="text-xs text-muted-foreground">{t('split.bookmarkHint')}</p>
              {parsed.names && parsed.names.length > 0 && (
                <ol className="max-h-40 list-decimal overflow-auto pl-5 text-sm">
                  {parsed.names.map((nm, i) => <li key={i}>{nm} <span className="text-muted-foreground">({label(parsed.ranges[i])})</span></li>)}
                </ol>
              )}
            </div>
          )}
          {mode === 'size' && (
            <div className="space-y-2">
              <Label htmlFor="maxmb">{t('split.sizeLabel')}</Label>
              <Input id="maxmb" type="number" min={0.1} step={0.1} value={maxMb}
                onChange={(e) => setMaxMb(Math.max(0, Number(e.target.value) || 0))} />
              <p className="text-xs text-muted-foreground">{t('split.sizeHint')}</p>
            </div>
          )}
          {mode === 'text' && (
            <div className="space-y-2">
              <Label htmlFor="needle">{t('split.textLabel')}</Label>
              <Input id="needle" value={needle} onChange={(e) => setNeedle(e.target.value)} placeholder={t('split.textPlaceholder')} />
              <p className="text-xs text-muted-foreground">{t('split.textHint')}</p>
            </div>
          )}
          {mode === 'half' && (
            <div className="space-y-3">
              <Label>{t('split.halfDirection')}</Label>
              <Segmented<'vertical' | 'horizontal'> label={t('split.halfDirection')} value={direction} onChange={setDirection}
                options={[{ value: 'vertical', label: t('split.halfVertical') }, { value: 'horizontal', label: t('split.halfHorizontal') }]} />
              {direction === 'vertical' && (
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="rtl">{t('split.halfRtl')}</Label>
                  <Switch id="rtl" checked={rtl} onCheckedChange={setRtl} />
                </div>
              )}
              <p className="text-xs text-muted-foreground">{t('split.halfHint', { count: pageCount * 2 })}</p>
            </div>
          )}
          {parsed.error && <p id="ranges-err" role={mode === 'ranges' ? undefined : 'status'} className="text-sm text-destructive">{parsed.error}</p>}
          {parsed.ranges.length > 0 && (
            <p className="text-sm text-muted-foreground">{t('split.preview', { count: parsed.ranges.length })}</p>
          )}
          {mode === 'size' && pdf && pdf.bytes.byteLength <= maxMb * MB && <p className="text-sm text-muted-foreground">{t('split.sizeAlreadySmall')}</p>}
          <Button size="lg" className="w-full" disabled={!ready} onClick={() => void split()}>
            <Scissors /> {t('split.action')}
          </Button>
        </>
      }
    />
  )
}
