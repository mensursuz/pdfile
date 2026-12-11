import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, Download } from 'lucide-react'
import { Alert } from '@/components/tool/Alerts'
import { Button } from '@/components/ui/button'
import { downloadForOffline, LANG_MB, MAIN_LANGS, MORE_LANGS, offlineStatus, type OcrLang } from '@/lib/ocr'

/** Language checkboxes with offline status and an "available offline" download button. */
export function LanguagePicker({ langs, onChange }: { langs: OcrLang[]; onChange: (l: OcrLang[]) => void }) {
  const { t } = useTranslation()
  const [offline, setOffline] = useState<Record<OcrLang, boolean> | null>(null)
  const [saving, setSaving] = useState<number | null>(null)
  const [saveError, setSaveError] = useState(false)

  useEffect(() => { void offlineStatus().then(setOffline, () => setOffline(null)) }, [])

  const toggle = (l: OcrLang) => onChange(langs.includes(l) ? langs.filter((x) => x !== l) : [...langs, l])
  const save = async () => {
    setSaveError(false)
    setSaving(0)
    try {
      await downloadForOffline(langs, setSaving)
      setOffline(await offlineStatus())
    } catch {
      setSaveError(true)
    } finally {
      setSaving(null)
    }
  }

  const row = (l: OcrLang) => (
    <label key={l} className="flex cursor-pointer items-center gap-3 text-sm">
      <input type="checkbox" className="size-4 accent-primary" checked={langs.includes(l)} onChange={() => toggle(l)} />
      <span className="flex-1">{t(`ocr.${l}`)}</span>
      {offline?.[l]
        ? <span className="flex items-center gap-1 text-xs text-green-700 dark:text-green-400"><CheckCircle2 className="size-3.5" /> {t('ocr.offline')}</span>
        : <span className="text-xs text-muted-foreground">{LANG_MB[l]} MB</span>}
    </label>
  )
  const moreSelected = MORE_LANGS.filter((l) => langs.includes(l)).length
  const allOffline = offline && langs.every((l) => offline[l])

  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm font-medium">{t('ocr.languages')}</legend>
      {MAIN_LANGS.map(row)}
      <details className="group rounded-md border px-3 py-2" open={moreSelected > 0 || undefined}>
        <summary className="cursor-pointer text-sm font-medium">
          {t('ocr.moreLangs')}{moreSelected > 0 && ` (${moreSelected})`}
        </summary>
        <div className="mt-2 space-y-2">{MORE_LANGS.map(row)}</div>
      </details>
      {offline && !allOffline && langs.length > 0 && (
        <Button variant="outline" size="sm" className="w-full" disabled={saving !== null} onClick={() => void save()}>
          <Download /> {saving !== null ? `${t('ocr.downloading')} ${Math.round(saving * 100)}%` : t('ocr.download')}
        </Button>
      )}
      {saveError && <Alert kind="error">{t('ocr.saveFailed')}</Alert>}
      {!langs.length && <Alert kind="warning">{t('ocr.noLang')}</Alert>}
    </fieldset>
  )
}
