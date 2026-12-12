import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { EyeOff, ScanText, Search, Sparkles, Trash2 } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { PagePreview } from '@/components/tool/PagePreview'
import { BoxLayer, type LayerItem } from '@/components/tool/BoxLayer'
import { Alert } from '@/components/tool/Alerts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useToolFiles } from '@/hooks/useToolFiles'
import { throwIfAborted, useJob, yieldToUI } from '@/hooks/useJob'
import { newId } from '@/lib/files'
import { findSensitive, findText, type TextHit } from '@/lib/text/search'
import { PATTERN_KINDS, type PatternKind } from '@/lib/text/patterns'
import { flattenPage } from '@/lib/flatten-page'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'
import type { FlatPage } from '@/lib/pdf/redact'

type Area = LayerItem & { page: number }

export default function RedactTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [areas, setAreas] = useState<Area[]>([])
  const [pageIndex, setPageIndex] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [searchMsg, setSearchMsg] = useState<string | null>(null)
  const [searching, setSearching] = useState(false)
  const [clean, setClean] = useState(true)
  const [kinds, setKinds] = useState<PatternKind[]>(PATTERN_KINDS)
  const [autoMsg, setAutoMsg] = useState<string | null>(null)

  const pages = [...new Set(areas.map((a) => a.page))].sort((a, b) => a - b)

  const mark = (hits: TextHit[]) => {
    setAreas((s) => [...s, ...hits.map((h) => ({ id: newId(), page: h.page, ...h.rect }))])
    if (hits.length) setPageIndex(hits[0].page)
  }

  const search = async () => {
    setSearching(true)
    try {
      const hits = await findText(pdf, query)
      mark(hits)
      setSearchMsg(hits.length ? t('redact.found', { count: hits.length }) : t('redact.notFound'))
    } finally {
      setSearching(false)
    }
  }

  const autoFind = async () => {
    setSearching(true)
    try {
      const hits = await findSensitive(pdf, kinds)
      mark(hits)
      const counts = kinds.map((k) => [k, hits.filter((h) => h.kind === k).length] as const).filter(([, n]) => n)
      setAutoMsg(hits.length ? t('redact.autoFound', { list: counts.map(([k, n]) => `${t(`redact.kind.${k}`)}: ${n}`).join(', ') }) : t('redact.notFound'))
    } finally {
      setSearching(false)
    }
  }

  const redact = () =>
    job.run(outputName(pdf.file.name, 'redacted'), async (signal, progress) => {
      const flats: FlatPage[] = []
      for (let k = 0; k < pages.length; k++) {
        throwIfAborted(signal)
        flats.push(await flattenPage(pdf, pages[k], areas.filter((a) => a.page === pages[k])))
        progress((k + 1) / (pages.length + 1))
        await yieldToUI()
      }
      const bytes = await runInWorker((api) => api.applyRedactions(pdf.bytes, flats, { clean }), signal)
      return {
        results: [{ name: outputName(pdf.file.name, 'redacted'), data: bytes }],
        note: t('redact.done', { count: areas.length, pages: pages.length }),
      }
    })

  // Forget areas when the file changes.
  const [forId, setForId] = useState<string | undefined>()
  if (pdf?.id !== forId) { setForId(pdf?.id); setAreas([]); setPageIndex(0); setSearchMsg(null); setAutoMsg(null) }

  return (
    <ToolShell
      toolId="redact"
      multiple={false}
      files={files}
      job={job}
      resultExtra={
        <div className="pb-6 text-center">
          <Button asChild variant="outline"><Link to="/ocr"><ScanText /> {t('redact.ocrOffer')}</Link></Button>
        </div>
      }
      workspace={pdf && (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">{t('redact.drawHint')}</p>
          <PagePreview
            pdf={pdf}
            maxWidth={900}
            page={pageIndex}
            onPage={(i) => { setPageIndex(i); setSelected(null) }}
            overlay={(size) => (
              <BoxLayer
                items={areas.filter((a) => a.page === pageIndex)}
                scale={size.scale}
                page={size}
                selected={selected}
                onSelect={setSelected}
                onChange={(id, r) => setAreas((s) => s.map((a) => (a.id === id ? { ...a, ...r } : a)))}
                onCreate={(r) => { const id = newId(); setAreas((s) => [...s, { id, page: pageIndex, ...r }]); setSelected(id) }}
                onDelete={(id) => { setAreas((s) => s.filter((a) => a.id !== id)); setSelected(null) }}
                label={(a) => t('redact.area', { n: a.page + 1 })}
                boxClass={() => 'bg-black/80'}
              />
            )}
          />
        </div>
      )}
      options={
        <>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('redact.auto')}</legend>
            <div className="grid grid-cols-2 gap-1 text-sm">
              {PATTERN_KINDS.map((k) => (
                <label key={k} className="flex items-center gap-2">
                  <input type="checkbox" checked={kinds.includes(k)} onChange={(e) => setKinds((s) => (e.target.checked ? [...s, k] : s.filter((x) => x !== k)))} />
                  {t(`redact.kind.${k}`)}
                </label>
              ))}
            </div>
            <Button variant="outline" className="w-full" disabled={!kinds.length || searching} onClick={() => void autoFind()}><Sparkles /> {t('redact.autoAction')}</Button>
            {autoMsg && <p className="text-xs text-muted-foreground" role="status">{autoMsg}</p>}
          </fieldset>
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void search() }}>
            <Label htmlFor="q">{t('redact.search')}</Label>
            <div className="flex gap-2">
              <Input id="q" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('redact.searchPlaceholder')} />
              <Button type="submit" variant="outline" disabled={!query.trim() || searching} aria-label={t('redact.markAll')}><Search /></Button>
            </div>
            {searchMsg && <p className="text-xs text-muted-foreground" role="status">{searchMsg}</p>}
          </form>
          <div className="space-y-2 text-sm">
            <p>{t('redact.areas', { count: areas.length, pages: pages.length })}</p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={!selected} onClick={() => { setAreas((s) => s.filter((a) => a.id !== selected)); setSelected(null) }}>
                <Trash2 /> {t('redact.removeArea')}
              </Button>
              <Button variant="ghost" size="sm" disabled={!areas.length} onClick={() => { setAreas([]); setSelected(null) }}>{t('redact.clearAll')}</Button>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="clean">{t('redact.clean')}</Label>
            <Switch id="clean" checked={clean} onCheckedChange={setClean} />
          </div>
          <Alert kind="warning">{t('redact.rasterNote')}</Alert>
          <Button size="lg" className="w-full" disabled={!areas.length} onClick={() => void redact()}><EyeOff /> {t('redact.action')}</Button>
        </>
      }
    />
  )
}
