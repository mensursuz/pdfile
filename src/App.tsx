import { Suspense } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Header } from '@/components/layout/Header'
import { Footer } from '@/components/layout/Footer'
import Home from '@/pages/Home'
import NotFound from '@/pages/NotFound'
import { tools } from '@/tools/registry'

function Loading() {
  const { t } = useTranslation()
  return <p className="py-24 text-center text-muted-foreground">{t('common.loading')}</p>
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <div className="flex min-h-dvh flex-col">
        <Header />
        <main className="flex-1">
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/" element={<Home />} />
              {tools.filter((t) => t.component).map(({ id, path, component: C }) => (
                <Route key={id} path={`/${path}`} element={C ? <C /> : null} />
              ))}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </main>
        <Footer />
      </div>
    </BrowserRouter>
  )
}
