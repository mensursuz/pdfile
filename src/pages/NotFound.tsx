import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'

export default function NotFound() {
  const { t } = useTranslation()
  return (
    <div className="mx-auto max-w-md px-4 py-24 text-center">
      <h1 className="text-2xl font-bold">{t('app.notFound')}</h1>
      <Button asChild className="mt-6"><Link to="/">{t('app.home')}</Link></Button>
    </div>
  )
}
