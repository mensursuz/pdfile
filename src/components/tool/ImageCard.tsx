import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

export function ImageCard({ url, name, onRemove, className }: { url: string; name: string; onRemove?: () => void; className?: string }) {
  const { t } = useTranslation()
  return (
    <div className="relative flex h-full cursor-grab flex-col items-center gap-2 rounded-xl border bg-card p-3 active:cursor-grabbing">
      <div className="flex aspect-square w-full items-center justify-center overflow-hidden">
        <img src={url} alt="" draggable={false} className={cn('max-h-full max-w-full shadow-sm ring-1 ring-black/10', className)} />
      </div>
      <p className="w-full truncate text-center text-xs" title={name}>{name}</p>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label={`${t('common.remove')}: ${name}`}
          className="absolute right-1.5 top-1.5 rounded-full bg-background/90 p-1 text-muted-foreground shadow ring-1 ring-border hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  )
}
