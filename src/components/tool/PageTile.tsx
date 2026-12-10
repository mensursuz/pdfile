import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Check } from 'lucide-react'
import { PageThumb } from './PageThumb'
import type { LoadedPdf } from '@/lib/files'
import { cn } from '@/lib/utils'

interface Props {
  pdf: LoadedPdf
  pageIndex: number
  rotation?: number
  selected?: boolean
  /** Muted look, e.g. a page that will be removed. */
  dimmed?: boolean
  label?: ReactNode
  accent?: string
  actions?: ReactNode
  onToggle?: () => void
}

export function PageTile({ pdf, pageIndex, rotation, selected, dimmed, label, accent, actions, onToggle }: Props) {
  const { t } = useTranslation()
  const body = (
    <>
      <PageThumb pdf={pdf} pageIndex={pageIndex} rotation={rotation} width={130} className={cn(dimmed && 'opacity-40')} />
      <span className="text-xs text-muted-foreground">{label ?? pageIndex + 1}</span>
      {selected !== undefined && (
        <span
          className={cn(
            'absolute left-1.5 top-1.5 flex size-5 items-center justify-center rounded border',
            selected ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background',
          )}
          aria-hidden
        >
          {selected && <Check className="size-3.5" />}
        </span>
      )}
    </>
  )
  const cls = cn(
    'relative flex w-full flex-col items-center gap-1 rounded-xl border-2 bg-card p-2 transition-colors',
    selected ? 'border-primary bg-primary/5' : 'border-transparent',
  )
  return (
    <div className="relative" style={accent ? { boxShadow: `inset 0 -4px 0 ${accent}`, borderRadius: '0.75rem' } : undefined}>
      {onToggle ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={!!selected}
          aria-label={t('common.page', { n: pageIndex + 1 })}
          onClick={onToggle}
          className={cn(cls, 'cursor-pointer hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
        >
          {body}
        </button>
      ) : (
        <div className={cls}>{body}</div>
      )}
      {actions}
    </div>
  )
}

export const pageGridClass = 'grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2'
