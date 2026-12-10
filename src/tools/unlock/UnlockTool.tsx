import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Lock, Unlock } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { PasswordInput } from '@/components/tool/PasswordInput'
import { Alert } from '@/components/tool/Alerts'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { useFileSet } from '@/hooks/useFileSet'
import { useJob } from '@/hooks/useJob'
import { disposePdf, loadLockedPdfFiles } from '@/lib/files'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'
import { formatBytes } from '@/lib/utils'

export default function UnlockTool() {
  const { t } = useTranslation()
  const files = useFileSet(loadLockedPdfFiles, disposePdf, false)
  const job = useJob()
  const pdf = files.files[0]
  const [password, setPassword] = useState('')

  const unlock = () =>
    job.run(outputName(pdf.file.name, 'unlocked'), async (signal) => {
      const bytes = await runInWorker((api) => api.unlockPdf(pdf.bytes, pdf.needsPassword ? password : ''), signal)
      return [{ name: outputName(pdf.file.name, 'unlocked'), data: bytes }]
    })

  return (
    <ToolShell
      toolId="unlock"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        pdf.needsPassword ? (
          <div className="flex max-w-56 flex-col items-center gap-2 rounded-xl border bg-card p-6 text-center">
            <Lock className="size-12 text-muted-foreground" />
            <p className="w-full truncate text-sm font-medium" title={pdf.file.name}>{pdf.file.name}</p>
            <p className="text-xs text-muted-foreground">{t('unlock.locked')} · {formatBytes(pdf.bytes.byteLength)}</p>
          </div>
        ) : <div className="max-w-56"><FileCard pdf={pdf} /></div>
      )}
      options={
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void unlock() }}>
          {pdf?.needsPassword ? (
            <div className="space-y-2">
              <Label htmlFor="pw">{t('unlock.password')}</Label>
              <PasswordInput id="pw" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
            </div>
          ) : (
            <Alert kind="warning">{t('unlock.restricted')}</Alert>
          )}
          <p className="text-xs text-muted-foreground">{t('unlock.note')}</p>
          <Button type="submit" size="lg" className="w-full" disabled={pdf?.needsPassword && !password}>
            <Unlock /> {t('unlock.action')}
          </Button>
        </form>
      }
    />
  )
}
