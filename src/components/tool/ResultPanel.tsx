import { useTranslation } from 'react-i18next'
import { CheckCircle2, Download, FileDown, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { downloadBlob, zipFiles, type OutputFile } from '@/lib/download'
import { formatBytes } from '@/lib/utils'

export function ResultPanel({ results, zipName, note, onReset }: { results: OutputFile[]; zipName: string; note?: string; onReset: () => void }) {
  const { t } = useTranslation()
  const single = results.length === 1
  const downloadAll = async () => {
    if (single) downloadBlob(results[0].data, results[0].name)
    else downloadBlob(await zipFiles(results), zipName)
  }
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-5 py-10 text-center">
      <CheckCircle2 className="size-14 text-primary" aria-hidden />
      <h2 className="text-2xl font-bold">{t('common.done')}</h2>
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      {results.length > 0 && <Button size="lg" onClick={() => void downloadAll()} autoFocus>
        <Download /> {single ? t('common.download') : t('common.downloadZip')}
      </Button>}
      {results.length > 1 && (
        <div className="w-full">
          <p className="mb-2 text-sm text-muted-foreground">{t('common.resultFiles', { count: results.length })}</p>
          <ul className="max-h-72 divide-y overflow-auto rounded-lg border text-left text-sm">
            {results.map((r, i) => (
              <li key={i} className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="truncate">{r.name}</span>
                <Button variant="ghost" size="sm" onClick={() => downloadBlob(r.data, r.name)} aria-label={`${t('common.download')}: ${r.name}`}>
                  <FileDown /> {formatBytes(r.data.byteLength)}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Button variant="ghost" onClick={onReset}><RotateCcw /> {t('common.startOver')}</Button>
    </div>
  )
}
