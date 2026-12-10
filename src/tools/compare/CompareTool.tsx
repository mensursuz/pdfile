import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, GitCompare } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { Alert } from '@/components/tool/Alerts'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { useToolFiles } from '@/hooks/useToolFiles'
import { throwIfAborted, useJob, yieldToUI, type Progress } from '@/hooks/useJob'
import { renderPageCanvas } from '@/lib/render'
import { extractLines } from '@/lib/text/extract'
import { pagesToText } from '@/lib/text/layout'
import { pixelDiff, textDiff, type TextPart } from '@/lib/compare'
import { runInWorker } from '@/lib/worker-client'
import type { LoadedPdf } from '@/lib/files'
import type { PdfImage } from '@/lib/pdf/images-to-pdf'
import { cn } from '@/lib/utils'

const DPI = 100
const MAX_TEXT = 200_000

type PageResult = { a?: string; b?: string; diff?: string; changed: number }
type Report = { pages: PageResult[]; text: { parts: TextPart[]; added: number; removed: number } | null; names: [string, string] }

const toUrl = (c: HTMLCanvasElement) => new Promise<string>((res) => c.toBlob((b) => res(URL.createObjectURL(b!)), 'image/png'))
const toBytes = async (url: string) => new Uint8Array(await (await fetch(url)).arrayBuffer())

async function renderPair(a: LoadedPdf, b: LoadedPdf, i: number): Promise<PageResult & { diffCanvas?: HTMLCanvasElement }> {
  const ca = i < a.pageCount ? (await renderPageCanvas(a, i, DPI)).canvas : undefined
  const cb = i < b.pageCount ? (await renderPageCanvas(b, i, DPI)).canvas : undefined
  const res: PageResult & { diffCanvas?: HTMLCanvasElement } = { changed: 1 }
  if (ca) res.a = await toUrl(ca)
  if (cb) res.b = await toUrl(cb)
  if (ca && cb) {
    const w = Math.max(ca.width, cb.width), h = Math.max(ca.height, cb.height)
    const pixels = (c: HTMLCanvasElement) => {
      const t = document.createElement('canvas')
      t.width = w; t.height = h
      const x = t.getContext('2d')!
      x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(c, 0, 0)
      return x.getImageData(0, 0, w, h)
    }
    const d = pixelDiff(pixels(ca), pixels(cb))
    const out = document.createElement('canvas')
    out.width = w; out.height = h
    out.getContext('2d')!.putImageData(new ImageData(d.image.data as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0)
    res.diff = await toUrl(out)
    res.changed = d.changed
    res.diffCanvas = out
  }
  for (const c of [ca, cb]) if (c) c.width = c.height = 0
  return res
}

export default function CompareTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: true })
  const job = useJob()
  const [a, b] = files.files
  const [report, setReport] = useState<Report | null>(null)
  const [page, setPage] = useState(0)
  const [view, setView] = useState<'diff' | 'side'>('diff')

  const compare = () =>
    job.run('compare.pdf', async (signal, progress: Progress) => {
      setReport(null)
      const [la, lb] = [await extractLines(a, (f) => progress(f * 0.1), signal), await extractLines(b, (f) => progress(0.1 + f * 0.1), signal)]
      const [ta, tb] = [pagesToText(la), pagesToText(lb)]
      const text = ta.trim() || tb.trim() ? textDiff(ta.slice(0, MAX_TEXT), tb.slice(0, MAX_TEXT)) : null
      const n = Math.max(a.pageCount, b.pageCount)
      const pages: PageResult[] = []
      const images: PdfImage[] = []
      for (let i = 0; i < n; i++) {
        throwIfAborted(signal)
        const { diffCanvas, ...r } = await renderPair(a, b, i)
        pages.push(r)
        if (diffCanvas && r.diff) images.push({ bytes: await toBytes(r.diff), kind: 'png', width: (diffCanvas.width * 72) / DPI, height: (diffCanvas.height * 72) / DPI })
        if (diffCanvas) diffCanvas.width = diffCanvas.height = 0
        progress(0.2 + (0.7 * (i + 1)) / n)
        await yieldToUI()
      }
      setReport({ pages, text, names: [a.file.name, b.file.name] })
      setPage(Math.max(0, pages.findIndex((p) => p.changed > 0)))
      const changedPages = pages.filter((p) => p.changed > 0).length
      const note = changedPages || (text && (text.added || text.removed))
        ? t('compare.summary', { pages: changedPages, total: n, added: text?.added ?? 0, removed: text?.removed ?? 0 })
        : t('compare.same')
      const results = images.length
        ? [{ name: 'compare-report.pdf', data: await runInWorker((api) => api.imagesToPdf(images, { size: 'fit', orientation: 'auto', margin: 'none' }), signal) }]
        : []
      return { results, note }
    })

  const cur = report?.pages[page]
  const pct = (f: number) => (f > 0 && f < 0.001 ? '<0.1' : (f * 100).toFixed(1))
  return (
    <ToolShell
      toolId="compare"
      multiple
      files={files}
      job={job}
      resultExtra={report && (
        <div className="space-y-6 pb-10">
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm">
                <Button variant="ghost" size="icon" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="‹"><ChevronLeft /></Button>
                <span>{t('common.page', { n: page + 1 })} / {report.pages.length}</span>
                <Button variant="ghost" size="icon" disabled={page >= report.pages.length - 1} onClick={() => setPage(page + 1)} aria-label="›"><ChevronRight /></Button>
                {cur && <span className={cn('rounded px-2 py-0.5 text-xs', cur.changed > 0 ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200' : 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200')}>
                  {!cur.a ? t('compare.onlyB') : !cur.b ? t('compare.onlyA') : cur.changed > 0 ? t('compare.changed', { pct: pct(cur.changed) }) : t('compare.noChange')}
                </span>}
              </div>
              <Segmented label={t('compare.view')} value={view} onChange={setView}
                options={[{ value: 'diff', label: t('compare.overlay') }, { value: 'side', label: t('compare.side') }]} />
            </div>
            {cur && (view === 'diff' && cur.diff ? (
              <figure className="space-y-2 text-center">
                <img src={cur.diff} alt={t('compare.overlay')} className="mx-auto max-h-[80vh] border shadow" />
                <figcaption className="text-xs text-muted-foreground">
                  <span className="text-red-600">■</span> {t('compare.legendRemoved')} · <span className="text-green-600">■</span> {t('compare.legendAdded')}
                </figcaption>
              </figure>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {[cur.a, cur.b].map((src, k) => (
                  <figure key={k} className="space-y-1 text-center">
                    <figcaption className="truncate text-xs font-medium">{report.names[k]}</figcaption>
                    {src ? <img src={src} alt={report.names[k]} className="mx-auto border shadow" /> : <p className="py-20 text-sm text-muted-foreground">{t('compare.noPage')}</p>}
                  </figure>
                ))}
              </div>
            ))}
            <ul className="flex flex-wrap gap-1" aria-label={t('compare.pages')}>
              {report.pages.map((p, i) => (
                <li key={i}>
                  <button type="button" onClick={() => setPage(i)} aria-current={i === page}
                    className={cn('size-8 rounded text-xs', p.changed > 0 ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200' : 'bg-muted', i === page && 'ring-2 ring-primary')}>
                    {i + 1}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section className="space-y-2">
            <h3 className="font-semibold">{t('compare.textDiff')}</h3>
            {report.text ? (
              <>
                <p className="text-sm text-muted-foreground">{t('compare.words', { added: report.text.added, removed: report.text.removed })}</p>
                <div className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-lg border bg-muted/30 p-3 font-mono text-sm" data-testid="text-diff">
                  {report.text.parts.map((p, i) => p.added
                    ? <ins key={i} className="bg-green-200 text-green-900 no-underline dark:bg-green-900/60 dark:text-green-100">{p.value}</ins>
                    : p.removed
                      ? <del key={i} className="bg-red-200 text-red-900 dark:bg-red-900/60 dark:text-red-100">{p.value}</del>
                      : <span key={i}>{p.value}</span>)}
                </div>
              </>
            ) : <p className="text-sm text-muted-foreground">{t('compare.noText')}</p>}
          </section>
        </div>
      )}
      workspace={
        <ul className="grid grid-cols-2 gap-3 sm:max-w-md">
          {files.files.slice(0, 2).map((f, i) => (
            <li key={f.id} className="space-y-1">
              <p className="text-center text-xs font-medium text-muted-foreground">{i === 0 ? t('compare.original') : t('compare.changedDoc')}</p>
              <FileCard pdf={f} onRemove={() => files.remove(f.id)} />
            </li>
          ))}
        </ul>
      }
      options={
        <>
          {files.files.length < 2 && <Alert kind="warning">{t('compare.needTwo')}</Alert>}
          {files.files.length > 2 && <Alert kind="warning">{t('compare.onlyTwo')}</Alert>}
          <Button size="lg" className="w-full" disabled={files.files.length < 2} onClick={() => void compare()}><GitCompare /> {t('compare.action')}</Button>
        </>
      }
    />
  )
}
