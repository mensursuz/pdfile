import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'

export function ProcessingOverlay({ onCancel, progress, label }: { onCancel: () => void; progress?: number; label?: string }) {
  const { t } = useTranslation()
  const pct = progress === undefined ? undefined : Math.round(progress * 100)
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="w-72 space-y-4 rounded-xl border bg-card p-6 text-center shadow-lg">
        <p className="font-medium" aria-live="polite">
          {label ?? t('common.processing')}{pct !== undefined && ` ${pct}%`}
        </p>
        <Progress indeterminate={pct === undefined} value={pct} aria-label={t('common.processing')} />
        <Button variant="outline" onClick={onCancel} autoFocus>{t('common.cancel')}</Button>
      </div>
    </div>
  )
}
