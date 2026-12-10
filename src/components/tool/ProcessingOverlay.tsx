import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'

export function ProcessingOverlay({ onCancel }: { onCancel: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm" role="dialog" aria-modal="true" aria-live="polite">
      <div className="w-72 space-y-4 rounded-xl border bg-card p-6 text-center shadow-lg">
        <p className="font-medium">{t('common.processing')}</p>
        <Progress indeterminate aria-label={t('common.processing')} />
        <Button variant="outline" onClick={onCancel} autoFocus>{t('common.cancel')}</Button>
      </div>
    </div>
  )
}
