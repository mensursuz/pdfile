import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Lock } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { FileCard } from '@/components/tool/FileCard'
import { PasswordInput } from '@/components/tool/PasswordInput'
import { Alert } from '@/components/tool/Alerts'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { ALL_PERMISSIONS, type Permissions } from '@/lib/pdf/constants'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'

const PERMS = Object.keys(ALL_PERMISSIONS) as (keyof Permissions)[]

export default function ProtectTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [perms, setPerms] = useState<Permissions>(ALL_PERMISSIONS)
  const mismatch = confirm.length > 0 && confirm !== password
  const ready = password.length > 0 && password === confirm

  const protect = () =>
    job.run(outputName(pdf.file.name, 'protected'), async (signal) => {
      const permissions = PERMS.every((k) => perms[k]) ? ALL_PERMISSIONS : perms
      const bytes = await runInWorker((api) => api.protectPdf(pdf.bytes, { userPassword: password, permissions }), signal)
      return [{ name: outputName(pdf.file.name, 'protected'), data: bytes }]
    })

  return (
    <ToolShell
      toolId="protect"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && <div className="max-w-56"><FileCard pdf={pdf} /></div>}
      options={
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready) void protect() }}>
          <div className="space-y-2">
            <Label htmlFor="pw">{t('protect.password')}</Label>
            <PasswordInput id="pw" value={password} onChange={(e) => setPassword(e.target.value)} />
            {password.length > 0 && password.length < 8 && <p className="text-xs text-amber-700 dark:text-amber-400">{t('protect.weak')}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="pw2">{t('protect.confirm')}</Label>
            <PasswordInput id="pw2" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-invalid={mismatch} />
            {mismatch && <p className="text-xs text-destructive" role="alert">{t('protect.mismatch')}</p>}
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">{t('protect.permissions')}</legend>
            {PERMS.map((k) => (
              <label key={k} className="flex cursor-pointer items-center gap-3 text-sm">
                <input type="checkbox" className="size-4 accent-primary" checked={perms[k]} onChange={(e) => setPerms((p) => ({ ...p, [k]: e.target.checked }))} />
                {t(`protect.${k}`)}
              </label>
            ))}
            <p className="text-xs text-muted-foreground">{t('protect.permHint')}</p>
          </fieldset>
          <Alert kind="warning">{t('protect.warning')}</Alert>
          <Button type="submit" size="lg" className="w-full" disabled={!ready}><Lock /> {t('protect.action')}</Button>
        </form>
      }
    />
  )
}
