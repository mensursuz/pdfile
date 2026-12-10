import { useTranslation } from 'react-i18next'
import type { Position } from '@/lib/pdf/stamp'
import { cn } from '@/lib/utils'

const POSITIONS: Position[] = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right']

/** 3×2 grid of radio buttons drawn like a page. */
export function PositionPicker({ value, onChange }: { value: Position; onChange: (p: Position) => void }) {
  const { t } = useTranslation()
  return (
    <div role="radiogroup" aria-label={t('pageNumbers.position')} className="grid h-28 w-20 grid-rows-[auto_1fr_auto] rounded border bg-background p-1">
      {[0, 1].map((row) => (
        <div key={row} className={cn('grid grid-cols-3 gap-1', row === 1 && 'row-start-3')}>
          {POSITIONS.slice(row * 3, row * 3 + 3).map((p) => (
            <label key={p} title={t(`positions.${p}`)} className={cn('h-4 cursor-pointer rounded-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring', value === p ? 'bg-primary' : 'bg-muted hover:bg-primary/40')}>
              <input type="radio" className="sr-only" checked={value === p} onChange={() => onChange(p)} aria-label={t(`positions.${p}`)} />
            </label>
          ))}
        </div>
      ))}
    </div>
  )
}
