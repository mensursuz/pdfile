import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { PageThumb } from './PageThumb'
import type { LoadedPdf } from '@/lib/files'
import { formatBytes } from '@/lib/utils'

export function FileCard({ pdf, onRemove }: { pdf: LoadedPdf; onRemove?: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="group relative flex h-full cursor-grab flex-col items-center gap-2 rounded-xl border bg-card p-3 active:cursor-grabbing">
      <PageThumb pdf={pdf} pageIndex={0} width={130} />
      <p className="w-full truncate text-center text-sm font-medium" title={pdf.file.name}>{pdf.file.name}</p>
      <p className="text-xs text-muted-foreground">
        {t('common.pages', { count: pdf.pageCount })} · {formatBytes(pdf.bytes.byteLength)}
      </p>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label={`${t('common.remove')}: ${pdf.file.name}`}
          className="absolute right-1.5 top-1.5 rounded-full bg-background/90 p-1 text-muted-foreground shadow ring-1 ring-border hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  )
}
