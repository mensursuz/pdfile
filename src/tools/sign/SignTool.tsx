import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Signature as SignatureIcon, Trash2 } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { PagePreview } from '@/components/tool/PagePreview'
import { BoxLayer, type LayerItem } from '@/components/tool/BoxLayer'
import { Alert } from '@/components/tool/Alerts'
import { Button } from '@/components/ui/button'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import { newId } from '@/lib/files'
import { pageSize } from '@/lib/pdfjs'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'
import type { EditItem } from '@/lib/pdf/annotate'
import { SignatureMaker, type Signature } from './SignatureMaker'

type Placed = LayerItem & { page: number; sig: Signature }

export default function SignTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [sig, setSig] = useState<Signature | null>(null)
  const [placed, setPlaced] = useState<Placed[]>([])
  const [pageIndex, setPageIndex] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)

  const [forId, setForId] = useState<string | undefined>()
  if (pdf?.id !== forId) { setForId(pdf?.id); setPlaced([]); setPageIndex(0) }

  const place = async (s: Signature) => {
    const size = await pageSize(pdf.id, pdf.bytes, pageIndex)
    const w = Math.min(160, size.width * 0.4)
    const h = (w * s.height) / s.width
    const id = newId()
    // Default spot: lower right, where signatures usually go.
    setPlaced((p) => [...p, { id, page: pageIndex, sig: s, w, h, x: size.width - w - 48, y: size.height - h - 72 }])
    setSelected(id)
  }

  const sign = () =>
    job.run(outputName(pdf.file.name, 'signed'), async (signal) => {
      const items: EditItem[] = placed.map(({ page, x, y, w, h, sig: s }) => ({ page, x, y, w, h, kind: 'image', image: { kind: 'png', bytes: s.bytes } }))
      const bytes = await runInWorker((api) => api.applyEdits(pdf.bytes, items), signal)
      return [{ name: outputName(pdf.file.name, 'signed'), data: bytes }]
    })

  return (
    <ToolShell
      toolId="sign"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        <div className="overflow-x-auto">
          <PagePreview
            pdf={pdf}
            width={620}
            page={pageIndex}
            onPage={(i) => { setPageIndex(i); setSelected(null) }}
            overlay={(size) => (
              <BoxLayer
                items={placed.filter((p) => p.page === pageIndex)}
                scale={size.scale}
                page={size}
                selected={selected}
                onSelect={setSelected}
                onChange={(id, r) => setPlaced((s) => s.map((p) => (p.id === id ? { ...p, ...r } : p)))}
                onDelete={(id) => { setPlaced((s) => s.filter((p) => p.id !== id)); setSelected(null) }}
                keepAspect={() => true}
                label={(p) => t('sign.placed', { n: p.page + 1 })}
                render={(p) => <img src={p.sig.url} alt="" className="h-full w-full" draggable={false} />}
              />
            )}
          />
        </div>
      )}
      options={
        <>
          {sig ? (
            <div className="space-y-2">
              <div className="flex items-center justify-center rounded-lg border bg-white p-2"><img src={sig.url} alt={t('sign.yours')} className="max-h-20" /></div>
              <div className="flex gap-2">
                <Button className="flex-1" onClick={() => void place(sig)}><Plus /> {t('sign.addToPage', { n: pageIndex + 1 })}</Button>
                <Button variant="ghost" onClick={() => setSig(null)}>{t('sign.new')}</Button>
              </div>
            </div>
          ) : (
            <SignatureMaker onDone={(s) => { setSig(s); void place(s) }} />
          )}
          {placed.length > 0 && (
            <div className="flex items-center justify-between text-sm">
              <span>{t('sign.count', { count: placed.length })}</span>
              <Button variant="outline" size="sm" disabled={!selected} onClick={() => { setPlaced((s) => s.filter((p) => p.id !== selected)); setSelected(null) }}>
                <Trash2 /> {t('common.remove')}
              </Button>
            </div>
          )}
          <Alert kind="warning">{t('sign.legal')}</Alert>
          <Button size="lg" className="w-full" disabled={!placed.length} onClick={() => void sign()}><SignatureIcon /> {t('sign.action')}</Button>
        </>
      }
    />
  )
}
