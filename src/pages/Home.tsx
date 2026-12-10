import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ShieldCheck } from 'lucide-react'
import { groups, tools, type ToolDef } from '@/tools/registry'
import { cn } from '@/lib/utils'

function ToolCard({ tool }: { tool: ToolDef }) {
  const { t } = useTranslation()
  const Icon = tool.icon
  const available = !!tool.component
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className={cn('rounded-lg p-2', available ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>
          <Icon className="size-6" aria-hidden />
        </span>
        {!available && (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{t('common.comingSoon')}</span>
        )}
      </div>
      <h3 className="mt-3 font-semibold">{t(`tools.${tool.id}.title`)}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{t(`tools.${tool.id}.desc`)}</p>
    </>
  )
  const base = 'block h-full rounded-xl border bg-card p-4 text-left'
  return available ? (
    <Link
      to={`/${tool.path}`}
      className={cn(base, 'transition hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
    >
      {body}
    </Link>
  ) : (
    <div className={cn(base, 'opacity-70')} aria-disabled="true">{body}</div>
  )
}

export default function Home() {
  const { t } = useTranslation()
  return (
    <div className="mx-auto max-w-6xl px-4">
      <section className="py-10 text-center sm:py-14">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{t('app.tagline')}</h1>
        <p className="mx-auto mt-4 inline-flex max-w-xl items-center gap-2 rounded-full bg-accent px-4 py-2 text-sm">
          <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden />
          {t('app.privacy')}
        </p>
      </section>
      {groups.map((g) => (
        <section key={g} className="mb-10" aria-labelledby={`group-${g}`}>
          <h2 id={`group-${g}`} className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {t(`groups.${g}`)}
          </h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {tools.filter((x) => x.group === g).map((tool) => (
              <li key={tool.id}><ToolCard tool={tool} /></li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
