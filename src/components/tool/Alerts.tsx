import { useTranslation } from 'react-i18next'
import { AlertTriangle, XCircle } from 'lucide-react'
import type { FileError } from '@/lib/files'
import { isPdfError } from '@/lib/pdf/errors'
import { cn } from '@/lib/utils'

export function Alert({ kind, children }: { kind: 'error' | 'warning'; children: React.ReactNode }) {
  const Icon = kind === 'error' ? XCircle : AlertTriangle
  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex gap-2 rounded-lg border px-3 py-2 text-sm',
        kind === 'error' ? 'border-destructive/40 bg-destructive/10' : 'border-warning/60 bg-warning/15',
      )}
    >
      <Icon className={cn('mt-0.5 size-4 shrink-0', kind === 'error' ? 'text-destructive' : 'text-warning')} aria-hidden />
      <div>{children}</div>
    </div>
  )
}

export function FileErrors({ errors }: { errors: FileError[] }) {
  const { t } = useTranslation()
  if (!errors.length) return null
  return (
    <div className="space-y-2">
      {errors.map((e, i) => (
        <Alert key={i} kind="error">{t(`errors.${e.code}`, { name: e.fileName })}</Alert>
      ))}
    </div>
  )
}

export function JobError({ error, fileName }: { error: unknown; fileName?: string }) {
  const { t } = useTranslation()
  const text = isPdfError(error)
    ? t(`errors.${error.code}`, { name: fileName ?? '' })
    : t('errors.generic', { message: error instanceof Error ? error.message : String(error) })
  return <Alert kind="error">{text}</Alert>
}
