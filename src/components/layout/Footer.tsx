import { useTranslation } from 'react-i18next'
import { ShieldCheck } from 'lucide-react'

export function Footer() {
  const { t } = useTranslation()
  return (
    <footer className="mt-16 border-t">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-2 px-4 py-8 text-center text-sm text-muted-foreground">
        <p className="inline-flex items-center gap-2"><ShieldCheck className="size-4" aria-hidden />{t('app.privacy')}</p>
        <p>{t('app.footer')}</p>
      </div>
    </footer>
  )
}
