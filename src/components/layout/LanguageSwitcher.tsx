import { useTranslation } from 'react-i18next'
import { Languages } from 'lucide-react'
import { languages } from '@/i18n'

export function LanguageSwitcher() {
  const { i18n, t } = useTranslation()
  return (
    <label className="relative inline-flex items-center gap-1 text-sm">
      <Languages className="size-4 text-muted-foreground" aria-hidden />
      <span className="sr-only">{t('app.language')}</span>
      <select
        value={i18n.resolvedLanguage}
        onChange={(e) => void i18n.changeLanguage(e.target.value)}
        className="h-9 cursor-pointer rounded-md border-0 bg-transparent pr-1 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {languages.map((l) => (
          <option key={l.code} value={l.code}>{l.label}</option>
        ))}
      </select>
    </label>
  )
}
