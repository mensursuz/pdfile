import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileOutput, Trash2 } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { PageTile, pageGridClass } from '@/components/tool/PageTile'
import { Alert } from '@/components/tool/Alerts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { formatRanges, parseRanges, rangesToIndices } from '@/lib/pdf/ranges'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'

export function PageSelectTool({ mode }: { mode: 'remove' | 'extract' }) {
  const { t } = useTranslation()
  const toolId = mode === 'remove' ? 'removePages' : 'extractPages'
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const pageCount = pdf?.pageCount ?? 0

  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [text, setText] = useState('')
  const [textError, setTextError] = useState<string>()
  const [separate, setSeparate] = useState(false)
  const [forPdf, setForPdf] = useState<string>()

  // New file → clear selection.
  if (pdf?.id !== forPdf) {
    setForPdf(pdf?.id)
    setSelected(new Set())
    setText('')
    setTextError(undefined)
  }

  const applySelection = (next: Set<number>) => {
    setSelected(next)
    setText(formatRanges([...next]))
    setTextError(undefined)
  }
  const toggle = (i: number) => {
    const next = new Set(selected)
    if (next.has(i)) next.delete(i)
    else next.add(i)
    applySelection(next)
  }
  const onText = (value: string) => {
    setText(value)
    if (!value.trim()) { setSelected(new Set()); setTextError(undefined); return }
    const r = parseRanges(value, pageCount)
    if (r.ok) { setSelected(new Set(rangesToIndices(r.ranges))); setTextError(undefined) }
    else setTextError(t(`split.errors.${r.error}`, { max: pageCount }))
  }

  const indices = [...selected].sort((a, b) => a - b)
  const allSelected = mode === 'remove' && pageCount > 0 && selected.size >= pageCount
  const canRun = indices.length > 0 && !allSelected && !textError

  const process = () =>
    job.run(outputName(pdf.file.name, 'pages', 'zip'), async (signal) => {
      if (mode === 'remove') {
        const data = await runInWorker((api) => api.removePages(pdf.bytes, indices), signal)
        return [{ name: outputName(pdf.file.name, 'edited'), data }]
      }
      if (separate) {
        const parts = await runInWorker((api) => api.splitPdf(pdf.bytes, indices.map((i) => ({ start: i, end: i }))), signal)
        return parts.map((data, k) => ({ name: outputName(pdf.file.name, `${indices[k] + 1}`), data }))
      }
      const data = await runInWorker((api) => api.extractPages(pdf.bytes, indices), signal)
      return [{ name: outputName(pdf.file.name, 'extracted'), data }]
    })

  return (
    <ToolShell
      toolId={toolId}
      multiple={false}
      files={files}
      job={job}
      workspace={
        pdf && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto text-sm text-muted-foreground">{t(`${toolId}.hint`)}</p>
              <Button variant="ghost" size="sm" onClick={() => applySelection(new Set(Array.from({ length: pageCount }, (_, i) => i)))}>
                {t('common.selectAll')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => applySelection(new Set())}>{t('common.clearSelection')}</Button>
            </div>
            <ul className={pageGridClass}>
              {Array.from({ length: pageCount }, (_, i) => (
                <li key={i}>
                  <PageTile pdf={pdf} pageIndex={i} selected={selected.has(i)} onToggle={() => toggle(i)}
                    dimmed={mode === 'remove' && selected.has(i)} />
                </li>
              ))}
            </ul>
          </>
        )
      }
      options={
        <>
          <p className="truncate text-sm font-medium" title={pdf?.file.name}>{pdf?.file.name}</p>
          <div className="space-y-2">
            <Label htmlFor="sel-ranges">{t('pageSelect.typeRanges')}</Label>
            <Input id="sel-ranges" value={text} onChange={(e) => onText(e.target.value)} placeholder={t('common.rangePlaceholder')}
              aria-invalid={!!textError} aria-describedby={textError ? 'sel-err' : undefined} />
            {textError && <p id="sel-err" className="text-sm text-destructive">{textError}</p>}
          </div>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {selected.size ? t('common.selected', { count: selected.size }) : t('pageSelect.noneSelected')}
          </p>
          {mode === 'extract' && (
            <div className="flex items-center gap-3">
              <Switch id="separate" checked={separate} onCheckedChange={setSeparate} />
              <Label htmlFor="separate" className="leading-snug">{t('extractPages.separate')}</Label>
            </div>
          )}
          {allSelected && <Alert kind="warning">{t('removePages.allSelected')}</Alert>}
          <Button size="lg" className="w-full" disabled={!canRun} onClick={() => void process()}>
            {mode === 'remove' ? <Trash2 /> : <FileOutput />} {t(`${toolId}.action`)}
          </Button>
        </>
      }
    />
  )
}
