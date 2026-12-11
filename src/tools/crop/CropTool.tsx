import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Crop } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { PagePreview } from '@/components/tool/PagePreview'
import { PageScope, scopeIndices, type Scope } from '@/components/tool/PageScope'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToolFiles } from '@/hooks/useToolFiles'
import { useJob } from '@/hooks/useJob'
import type { Margins } from '@/lib/pdf/geometry'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'

const MM = 72 / 25.4
const SIDES = ['top', 'right', 'bottom', 'left'] as const

export default function CropTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [mm, setMm] = useState<Margins>({ top: 10, right: 10, bottom: 10, left: 10 })
  const [scope, setScope] = useState<Scope>({ mode: 'all', text: '' })
  const { indices, error } = scopeIndices(scope, pdf?.pageCount ?? 0)
  const pt: Margins = { top: mm.top * MM, right: mm.right * MM, bottom: mm.bottom * MM, left: mm.left * MM }

  const apply = () =>
    job.run('cropped.zip', async (signal) => {
      const data = await runInWorker((api) => api.cropPages(pdf.bytes, indices, pt), signal)
      return [{ name: outputName(pdf.file.name, 'cropped'), data }]
    })

  return (
    <ToolShell
      toolId="crop"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        <PagePreview pdf={pdf} overlay={({ scale }) => (
          <div className="absolute border-2 border-dashed border-primary" style={{
            top: pt.top * scale, right: pt.right * scale, bottom: pt.bottom * scale, left: pt.left * scale,
            boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.45)',
          }} />
        )} />
      )}
      options={
        <>
          <p className="text-sm text-muted-foreground">{t('crop.hint')}</p>
          <div className="grid grid-cols-2 gap-3">
            {SIDES.map((s) => (
              <div key={s} className="space-y-1">
                <Label htmlFor={`crop-${s}`}>{t(`crop.${s}`)} (mm)</Label>
                <Input id={`crop-${s}`} type="number" min={0} step={1} value={mm[s]}
                  onChange={(e) => setMm({ ...mm, [s]: Math.max(0, Number(e.target.value) || 0) })} />
              </div>
            ))}
          </div>
          {pdf && <PageScope scope={scope} onChange={setScope} pageCount={pdf.pageCount} />}
          <Button size="lg" className="w-full" disabled={!indices.length || !!error || SIDES.every((s) => !mm[s])} onClick={() => void apply()}>
            <Crop /> {t('crop.action')}
          </Button>
        </>
      }
    />
  )
}
