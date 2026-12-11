import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FilePlus, LayoutGrid, RotateCcw, RotateCw, Trash2 } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { SortableGrid } from '@/components/tool/SortableGrid'
import { PageTile } from '@/components/tool/PageTile'
import { Alert } from '@/components/tool/Alerts'
import { Button } from '@/components/ui/button'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import type { PageOp, Rotation } from '@/lib/pdf/organize'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'

type Item = PageOp & { key: string }
let keySeq = 0
const nextKey = () => `k${keySeq++}`
const initial = (n: number): Item[] => Array.from({ length: n }, (_, i) => ({ key: nextKey(), source: i, rotation: 0 }))

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className="rounded-md bg-background/95 p-1.5 shadow ring-1 ring-border hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
    >
      {children}
    </button>
  )
}

export default function OrganizeTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [items, setItems] = useState<Item[]>([])
  const [forPdf, setForPdf] = useState<string>()
  const [lastWarning, setLastWarning] = useState(false)

  if (pdf?.id !== forPdf) {
    setForPdf(pdf?.id)
    setItems(pdf ? initial(pdf.pageCount) : [])
  }

  const update = (key: string, f: (it: Item) => Item | null) => {
    setItems((prev) => {
      const next = prev.flatMap((it) => { if (it.key !== key) return [it]; const r = f(it); return r ? [r] : [] })
      if (next.length === 0) { setLastWarning(true); return prev }
      setLastWarning(false)
      return next
    })
  }
  const rotate = (key: string, by: 90 | 270) =>
    update(key, (it) => ({ ...it, rotation: ((it.rotation + by) % 360) as Rotation }))
  const insertBlankAfter = (key: string) =>
    setItems((prev) => {
      const i = prev.findIndex((it) => it.key === key)
      return [...prev.slice(0, i + 1), { key: nextKey(), source: 'blank', rotation: 0 }, ...prev.slice(i + 1)]
    })

  const apply = () =>
    job.run(outputName(pdf.file.name, 'organized', 'zip'), async (signal) => {
      const ops: PageOp[] = items.map(({ source, rotation }) => ({ source, rotation }))
      const data = await runInWorker((api) => api.organizePdf(pdf.bytes, ops), signal)
      return [{ name: outputName(pdf.file.name, 'organized'), data }]
    })

  return (
    <ToolShell
      toolId="organize"
      multiple={false}
      files={files}
      job={job}
      workspace={
        pdf && (
          <>
            <p className="text-sm text-muted-foreground">{t('common.dragHint')}</p>
            <SortableGrid
              items={items}
              getId={(it) => it.key}
              getLabel={(it, i) => (it.source === 'blank' ? `${i + 1}: ${t('organize.blank')}` : t('common.page', { n: i + 1 }))}
              onReorder={setItems}
              className="grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2"
              render={(it, idx) => (
                <div className="group relative cursor-grab active:cursor-grabbing">
                  {it.source === 'blank' ? (
                    <div className="flex w-full flex-col items-center gap-1 rounded-xl border-2 border-transparent bg-card p-2">
                      <div className="flex aspect-square w-[130px] items-center justify-center">
                        <div className="flex h-[92%] w-[65%] items-center justify-center bg-white text-xs text-neutral-400 shadow-sm ring-1 ring-black/10"
                          style={{ transform: it.rotation ? `rotate(${it.rotation}deg)` : undefined }}>
                          {t('organize.blank')}
                        </div>
                      </div>
                      <span className="text-xs text-muted-foreground">{idx + 1}</span>
                    </div>
                  ) : (
                    <PageTile pdf={pdf} pageIndex={it.source} rotation={it.rotation} label={idx + 1} />
                  )}
                  <div className="absolute inset-x-0 top-2 flex justify-center gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                    <IconBtn label={t('organize.rotate')} onClick={() => rotate(it.key, 90)}><RotateCw /></IconBtn>
                    <IconBtn label={t('organize.insertBlank')} onClick={() => insertBlankAfter(it.key)}><FilePlus /></IconBtn>
                    <IconBtn label={t('organize.delete')} onClick={() => update(it.key, () => null)}><Trash2 /></IconBtn>
                  </div>
                </div>
              )}
            />
          </>
        )
      }
      options={
        <>
          <p className="truncate text-sm font-medium" title={pdf?.file.name}>{pdf?.file.name}</p>
          <p className="text-sm text-muted-foreground">{t('common.pages', { count: items.length })}</p>
          {lastWarning && <Alert kind="warning">{t('organize.lastPage')}</Alert>}
          <Button variant="outline" className="w-full" onClick={() => { setItems(initial(pdf.pageCount)); setLastWarning(false) }}>
            <RotateCcw /> {t('organize.reset')}
          </Button>
          <Button size="lg" className="w-full" disabled={items.length === 0} onClick={() => void apply()}>
            <LayoutGrid /> {t('organize.action')}
          </Button>
        </>
      }
    />
  )
}
