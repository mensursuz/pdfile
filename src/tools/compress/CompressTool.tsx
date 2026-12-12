import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as Comlink from 'comlink'
import { Minimize2 } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import type { CompressLevel } from '@/lib/pdf/compress'
import { runInWorker } from '@/lib/worker-client'
import { outputName, type OutputFile } from '@/lib/download'
import { cn, formatBytes } from '@/lib/utils'

type Choice = CompressLevel | 'target'
const LEVELS: Choice[] = ['low', 'medium', 'high', 'target']
const PRESETS = [100, 200, 500, 1024, 2048] // KB

export default function CompressTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: true })
  const job = useJob()
  const [level, setLevel] = useState<Choice>('medium')
  const [targetKb, setTargetKb] = useState(1024)
  const kbLabel = (kb: number) => (kb >= 1024 ? `${+(kb / 1024).toFixed(2)} MB` : `${kb} KB`)
  const list = files.files

  const run = () =>
    job.run('compressed.zip', async (signal, progress) => {
      const out: OutputFile[] = []
      let before = 0, after = 0
      const missed: string[] = []
      for (let i = 0; i < list.length; i++) {
        const f = list[i]
        const step = Comlink.proxy((p: number) => progress((i + p) / list.length))
        const r = level === 'target'
          ? await runInWorker((api) => api.compressToTarget(f.bytes, targetKb * 1024, step), signal)
          : await runInWorker((api) => api.compressPdf(f.bytes, level, step), signal)
        before += r.before
        after += r.after
        if ('reached' in r && !r.reached) missed.push(t('compress.targetMissed', { name: f.file.name, size: formatBytes(r.after), target: kbLabel(targetKb) }))
        out.push({ name: outputName(f.file.name, 'compressed'), data: r.bytes })
      }
      const saved = before ? Math.round((1 - after / before) * 100) : 0
      const summary = saved > 0
        ? t('compress.result', { before: formatBytes(before), after: formatBytes(after), pct: saved })
        : t('compress.already')
      return {
        results: out,
        note: missed.length ? `${missed.join(' ')} ${summary}` : level === 'target' ? `${t('compress.targetReached', { target: kbLabel(targetKb) })} ${summary}` : summary,
      }
    })

  return (
    <ToolShell
      toolId="compress"
      multiple
      files={files}
      job={job}
      workspace={
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
          {list.map((f) => <li key={f.id}><FileCard pdf={f} onRemove={() => files.remove(f.id)} /></li>)}
        </ul>
      }
      options={
        <>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">{t('compress.level')}</legend>
            {LEVELS.map((l) => (
              <label key={l} className={cn('flex cursor-pointer gap-3 rounded-lg border p-3 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring', level === l && 'border-primary bg-primary/5')}>
                <input type="radio" name="level" className="mt-1 accent-primary" checked={level === l} onChange={() => setLevel(l)} />
                <span>
                  <span className="block text-sm font-medium">{t(`compress.${l}`)}</span>
                  <span className="block text-xs text-muted-foreground">{t(`compress.${l}Desc`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {level === 'target' && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('compress.targetSize')}>
                {PRESETS.map((kb) => (
                  <Button key={kb} type="button" size="sm" variant={targetKb === kb ? 'default' : 'outline'} aria-pressed={targetKb === kb} onClick={() => setTargetKb(kb)}>{kbLabel(kb)}</Button>
                ))}
              </div>
              <Label htmlFor="target-kb">{t('compress.targetCustom')}</Label>
              <Input id="target-kb" type="number" min={10} value={targetKb} onChange={(e) => setTargetKb(Math.max(10, Math.round(Number(e.target.value) || 0)))} />
            </div>
          )}
          <Button size="lg" className="w-full" disabled={!list.length} onClick={() => void run()}>
            <Minimize2 /> {t('compress.action')}
          </Button>
        </>
      }
    />
  )
}
