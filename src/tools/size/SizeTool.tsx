import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { Progress } from '@/components/ui/progress'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { runInWorker } from '@/lib/worker-client'
import { formatBytes } from '@/lib/utils'
import type { SizeCategory, SizeReport } from '@/lib/pdf/inspect'

const ORDER: SizeCategory[] = ['images', 'fonts', 'content', 'forms', 'attachments', 'metadata', 'other']
const COLOR: Record<SizeCategory, string> = {
  images: '#2563eb', fonts: '#d97706', content: '#16a34a', forms: '#0891b2', attachments: '#9333ea', metadata: '#e5322d', other: '#94a3b8',
}

export default function SizeTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [r, setR] = useState<SizeReport | null>(null)

  useEffect(() => {
    setR(null)
    if (!pdf) return
    const ctrl = new AbortController()
    void runInWorker((api) => api.analyzeSize(pdf.bytes), ctrl.signal).then(setR, () => {})
    return () => ctrl.abort()
  }, [pdf])

  const sum = r ? ORDER.reduce((s, k) => s + r.categories[k], 0) || 1 : 1
  const pct = (k: SizeCategory) => (r ? (100 * r.categories[k]) / sum : 0)
  const top = r ? [...ORDER].sort((a, b) => r.categories[b] - r.categories[a])[0] : undefined
  const tips: { key: string; to?: string }[] = []
  if (r) {
    if (pct('images') > 40) tips.push({ key: 'images', to: '/compress' })
    if (r.images.some((i) => i.filter.includes('Flate') || i.filter === 'none')) tips.push({ key: 'lossless', to: '/compress' })
    if (pct('fonts') > 30) tips.push({ key: 'fonts' })
    if (r.categories.attachments > 0) tips.push({ key: 'attachments', to: '/privacy-check' })
    if (r.revisions > 1) tips.push({ key: 'revisions', to: '/privacy-check' })
    if (pct('metadata') > 5) tips.push({ key: 'metadata', to: '/metadata' })
  }

  return (
    <ToolShell
      toolId="sizeAnalyzer"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        <div className="space-y-5">
          <div className="max-w-xs"><FileCard pdf={pdf} onRemove={files.reset} /></div>
          {!r ? <Progress indeterminate aria-label={t('common.loading')} /> : (
            <>
              <section aria-labelledby="sz-cat" className="space-y-2">
                <h2 id="sz-cat" className="font-semibold">{t('sizeAnalyzer.where', { size: formatBytes(r.total), pages: r.pageCount })}</h2>
                <div className="flex h-5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
                  {ORDER.map((k) => pct(k) > 0 && <div key={k} style={{ width: `${pct(k)}%`, background: COLOR[k] }} />)}
                </div>
                <table className="w-full text-sm">
                  <tbody>
                    {ORDER.filter((k) => r.categories[k] > 0).map((k) => (
                      <tr key={k} className="border-b last:border-0">
                        <td className="py-1.5"><span className="mr-2 inline-block size-3 rounded-sm align-middle" style={{ background: COLOR[k] }} />{t(`sizeAnalyzer.cat.${k}`)}</td>
                        <td className="py-1.5 text-right tabular-nums">{formatBytes(r.categories[k])}</td>
                        <td className="w-16 py-1.5 text-right tabular-nums text-muted-foreground">{pct(k).toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              {r.images.length > 0 && (
                <section aria-labelledby="sz-img" className="space-y-2">
                  <h2 id="sz-img" className="font-semibold">{t('sizeAnalyzer.biggestImages')}</h2>
                  <table className="w-full text-sm">
                    <thead><tr className="border-b text-left text-muted-foreground"><th className="py-1 font-normal">{t('sizeAnalyzer.pages')}</th><th className="font-normal">{t('sizeAnalyzer.pixels')}</th><th className="font-normal">{t('sizeAnalyzer.format')}</th><th className="text-right font-normal">{t('sizeAnalyzer.size')}</th></tr></thead>
                    <tbody>
                      {r.images.slice(0, 10).map((im, i) => (
                        <tr key={i} className="border-b last:border-0">
                          <td className="py-1.5">{im.pages.slice(0, 6).join(', ')}{im.pages.length > 6 ? '…' : ''}</td>
                          <td>{im.width}×{im.height}</td>
                          <td>{im.filter === 'DCTDecode' ? 'JPEG' : im.filter === 'JPXDecode' ? 'JPEG 2000' : im.filter === 'FlateDecode' ? t('sizeAnalyzer.lossless') : im.filter}</td>
                          <td className="text-right tabular-nums">{formatBytes(im.bytes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}
              {r.fonts.length > 0 && (
                <section aria-labelledby="sz-font" className="space-y-2">
                  <h2 id="sz-font" className="font-semibold">{t('sizeAnalyzer.fonts')}</h2>
                  <ul className="text-sm">
                    {r.fonts.slice(0, 10).map((f, i) => <li key={i} className="flex justify-between border-b py-1.5 last:border-0"><span>{f.name}</span><span className="tabular-nums">{formatBytes(f.bytes)}</span></li>)}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      )}
      options={
        <>
          {r && top && <p className="text-sm font-medium">{t('sizeAnalyzer.mostly', { what: t(`sizeAnalyzer.cat.${top}`).toLowerCase(), pct: pct(top).toFixed(0) })}</p>}
          {r && (tips.length ? (
            <ul className="space-y-2 text-sm">
              {tips.map((tip) => (
                <li key={tip.key} className="rounded-lg bg-muted p-2">
                  {t(`sizeAnalyzer.tips.${tip.key}`)}{' '}
                  {tip.to && <Link className="font-medium text-primary underline" to={tip.to}>{t('sizeAnalyzer.open')}</Link>}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">{t('sizeAnalyzer.noTips')}</p>)}
        </>
      }
    />
  )
}
