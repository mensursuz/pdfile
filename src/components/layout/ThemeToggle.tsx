import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function ThemeToggle() {
  const { t } = useTranslation()
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const toggle = () => {
    const next = !dark
    document.documentElement.classList.toggle('dark', next)
    try { localStorage.setItem('theme', next ? 'dark' : 'light') } catch { /* private mode */ }
    setDark(next)
  }
  return (
    <Button variant="ghost" size="icon" onClick={toggle} aria-label={t('app.toggleTheme')} title={t('app.toggleTheme')}>
      {dark ? <Sun /> : <Moon />}
    </Button>
  )
}
