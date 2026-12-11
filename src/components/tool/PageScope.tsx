import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { parseRanges, rangesToIndices } from '@/lib/pdf/ranges'

export type Scope = { mode: 'all' | 'some'; text: string }

/** Resolve a scope to 0-based indices, or an error message key. */
export function scopeIndices(scope: Scope, pageCount: number): { indices: number[]; error?: string } {
  const all = Array.from({ length: pageCount }, (_, i) => i)
  if (scope.mode === 'all') return { indices: all }
  const r = parseRanges(scope.text, pageCount)
  return r.ok ? { indices: rangesToIndices(r.ranges) } : { indices: [], error: r.error }
}

/** "All pages / these pages: 1-3, 5" selector used by many tools. */
export function PageScope({ scope, onChange, pageCount }: { scope: Scope; onChange: (s: Scope) => void; pageCount: number }) {
  const { t } = useTranslation()
  const { error } = scopeIndices(scope, pageCount)
  return (
    <div className="space-y-2">
      <Label>{t('common.pagesToProcess')}</Label>
      <Segmented<Scope['mode']> label={t('common.pagesToProcess')} value={scope.mode} onChange={(mode) => onChange({ ...scope, mode })}
        options={[{ value: 'all', label: t('common.allPages') }, { value: 'some', label: t('common.somePages') }]} />
      {scope.mode === 'some' && (
        <>
          <Input aria-label={t('common.somePages')} value={scope.text} onChange={(e) => onChange({ ...scope, text: e.target.value })}
            placeholder={t('common.rangePlaceholder')} aria-invalid={!!(error && scope.text)} />
          {error && scope.text && <p className="text-sm text-destructive">{t(`split.errors.${error}`, { max: pageCount })}</p>}
        </>
      )}
    </div>
  )
}
