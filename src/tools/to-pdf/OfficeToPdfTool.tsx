import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as Comlink from 'comlink'
import { FileCode, FileSpreadsheet, FileText, Presentation, X } from 'lucide-react'
import { ToolShell } from '@/components/tool/ToolShell'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { useFileSet } from '@/hooks/useFileSet'
import { throwIfAborted, useJob } from '@/hooks/useJob'
import { decodeHtml, disposeDoc, docLoader, type DocKind } from '@/lib/office/load'
import type { Orientation } from '@/lib/office/sheets-flow'
import { A4, A4_LANDSCAPE, type FlowDoc } from '@/lib/flow/types'
import { loadFont } from '@/lib/fonts'
import { runInWorker } from '@/lib/worker-client'
import { formatBytes } from '@/lib/utils'

const TOOL = { docx: 'wordToPdf', xlsx: 'excelToPdf', pptx: 'pptToPdf', html: 'htmlToPdf' } as const
const ICON = { docx: FileText, xlsx: FileSpreadsheet, pptx: Presentation, html: FileCode }
const loaders = { docx: docLoader('docx'), xlsx: docLoader('xlsx'), pptx: docLoader('pptx'), html: docLoader('html') }
const pdfName = (name: string) => name.replace(/\.[^.]+$/, '') + '.pdf'

async function toFlow(kind: Exclude<DocKind, 'pptx'>, bytes: Uint8Array, orientation: Orientation, title: string): Promise<FlowDoc> {
  const { htmlToFlow } = await import('@/lib/flow/html')
  let flow: FlowDoc
  if (kind === 'xlsx') {
    const [{ readXlsx }, { sheetsToFlow }] = await Promise.all([import('@/lib/office/read-xlsx'), import('@/lib/office/sheets-flow')])
    return sheetsToFlow(await readXlsx(bytes, new DOMParser()), orientation, title)
  } else if (kind === 'docx') {
    const mammoth = (await import('mammoth')).default
    const styleMap = ["p[style-name='Title'] => h1.title:fresh", "p[style-name='Subtitle'] => h2:fresh", "p[style-name='Quote'] => blockquote > p:fresh", "p[style-name='Intense Quote'] => blockquote > p:fresh"]
    const r = await mammoth.convertToHtml({ arrayBuffer: bytes.slice().buffer }, { styleMap })
    flow = await htmlToFlow(r.value)
  } else {
    flow = await htmlToFlow(decodeHtml(bytes))
  }
  flow.title ??= title
  flow.page = orientation === 'landscape' ? A4_LANDSCAPE : A4
  return flow
}

export function OfficeToPdfTool({ kind }: { kind: DocKind }) {
  const { t } = useTranslation()
  const files = useFileSet(loaders[kind], disposeDoc, true)
  const job = useJob()
  const [orientation, setOrientation] = useState<Orientation>('auto')
  const list = files.files
  const Icon = ICON[kind]

  const convert = () =>
    job.run('converted.zip', async (signal, progress) => {
      const [regular, bold] = await Promise.all([loadFont('regular'), loadFont('bold')])
      const results = []
      let skipped = 0
      for (const [i, f] of list.entries()) {
        throwIfAborted(signal)
        const title = f.file.name.replace(/\.[^.]+$/, '')
        const step = (p: number) => progress((i + p) / list.length)
        let data: Uint8Array
        if (kind === 'pptx') {
          const [{ readPptx }, { imageFromBytes }] = await Promise.all([import('@/lib/office/read-pptx'), import('@/lib/flow/html')])
          const r = await readPptx(f.bytes, new DOMParser(), imageFromBytes)
          r.deck.title ??= title
          skipped += r.skipped
          step(0.3)
          data = await runInWorker((api) => api.slidesPdf(r.deck, { regular, bold }, Comlink.proxy((p: number) => step(0.3 + 0.7 * p))), signal)
        } else {
          const flow = await toFlow(kind, f.bytes, orientation, title)
          step(0.4)
          data = await runInWorker((api) => api.layoutPdf(flow, { regular, bold }), signal)
        }
        results.push({ name: pdfName(f.file.name), data })
        step(1)
      }
      return { results, note: skipped ? t('officeToPdf.skipped', { count: skipped }) : undefined }
    })

  return (
    <ToolShell
      toolId={TOOL[kind]}
      accept={kind}
      multiple
      files={files}
      job={job}
      workspace={
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((f) => (
            <li key={f.id} className="flex items-center gap-3 rounded-xl border bg-card p-3">
              <span className="rounded-lg bg-primary/10 p-2 text-primary"><Icon className="size-6" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={f.file.name}>{f.file.name}</p>
                <p className="text-xs text-muted-foreground">{formatBytes(f.bytes.byteLength)}</p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => files.remove(f.id)} aria-label={`${t('common.remove')}: ${f.file.name}`}>
                <X />
              </Button>
            </li>
          ))}
        </ul>
      }
      options={
        <>
          {kind !== 'pptx' && (
            <Segmented<Orientation> label={t('imageToPdf.orientation')} value={orientation} onChange={setOrientation}
              options={[{ value: 'auto', label: t('imageToPdf.auto') }, { value: 'portrait', label: t('imageToPdf.portrait') }, { value: 'landscape', label: t('imageToPdf.landscape') }]} />
          )}
          <p className="text-xs text-muted-foreground">{t(`officeToPdf.about.${kind}`)}</p>
          <Button size="lg" className="w-full" disabled={!list.length} onClick={() => void convert()}>
            <Icon /> {t('officeToPdf.action')}
          </Button>
        </>
      }
    />
  )
}
