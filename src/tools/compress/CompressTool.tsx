import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as Comlink from 'comlink'
import { Minimize2 } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { Button } from '@/components/ui/button'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import type { CompressLevel } from '@/lib/pdf/compress'
import { runInWorker } from '@/lib/worker-client'
import { outputName, type OutputFile } from '@/lib/download'
import { cn, formatBytes } from '@/lib/utils'

const LEVELS: CompressLevel[] = ['low', 'medium', 'high']

export default function CompressTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: true })
  const job = useJob()
  const [level, setLevel] = useState<CompressLevel>('medium')
  const list = files.files

  const run = () =>
    job.run('compressed.zip', async (signal, progress) => {
      const out: OutputFile[] = []
      let before = 0, after = 0
      for (let i = 0; i < list.length; i++) {
        const f = list[i]
        const r = await runInWorker((api) => api.compressPdf(f.bytes, level, Comlink.proxy((p: number) => progress((i + p) / list.length))), signal)
        before += r.before
        after += r.after
        out.push({ name: outputName(f.file.name, 'compressed'), data: r.bytes })
      }
      const saved = before ? Math.round((1 - after / before) * 100) : 0
      return {
        results: out,
        note: saved > 0
          ? t('compress.result', { before: formatBytes(before), after: formatBytes(after), pct: saved })
          : t('compress.already'),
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
          <Button size="lg" className="w-full" disabled={!list.length} onClick={() => void run()}>
            <Minimize2 /> {t('compress.action')}
          </Button>
        </>
      }
    />
  )
}
