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
import { loadFaces } from '@/lib/fonts'
import { facesUsed } from '@/lib/flow/faces'
import { runInWorker } from '@/lib/worker-client'
import { formatBytes } from '@/lib/utils'

const TOOL = { docx: 'wordToPdf', xlsx: 'excelToPdf', pptx: 'pptToPdf', html: 'htmlToPdf' } as const
const ICON = { docx: FileText, xlsx: FileSpreadsheet, pptx: Presentation, html: FileCode }
const loaders = { docx: docLoader('docx'), xlsx: docLoader('xlsx'), pptx: docLoader('pptx'), html: docLoader('html') }
const pdfName = (name: string) => name.replace(/\.[^.]+$/, '') + '.pdf'

/** "Auto" keeps the document's own page; otherwise turn it to the chosen orientation. */
function withOrientation(flow: FlowDoc, orientation: Orientation): FlowDoc {
  const pg = flow.page
  if (pg && orientation !== 'auto' && (orientation === 'landscape') !== (pg.width > pg.height)) flow.page = { ...pg, width: pg.height, height: pg.width }
  return flow
}

async function toFlow(kind: Exclude<DocKind, 'pptx'>, bytes: Uint8Array, orientation: Orientation, title: string, old?: boolean): Promise<{ flow: FlowDoc; skipped: number }> {
  if (kind === 'xlsx' && old) {
    const [{ readXls }, { sheetsToFlow }] = await Promise.all([import('@/lib/office/read-xls'), import('@/lib/office/sheets-flow')])
    const r = readXls(bytes)
    return { flow: sheetsToFlow(r.sheets, orientation, title), skipped: r.skipped }
  }
  if (kind === 'docx' && old) {
    const { readDoc } = await import('@/lib/office/read-doc')
    const r = readDoc(bytes)
    r.flow.title ??= title
    return { flow: withOrientation(r.flow, orientation), skipped: r.skipped }
  }
  if (kind === 'xlsx') {
    const [{ readXlsx }, { sheetsToFlow }, { imageFromBytes }] = await Promise.all([import('@/lib/office/read-xlsx'), import('@/lib/office/sheets-flow'), import('@/lib/flow/html')])
    return { flow: sheetsToFlow(await readXlsx(bytes, new DOMParser(), imageFromBytes), orientation, title), skipped: 0 }
  }
  if (kind === 'docx') {
    const [{ readDocx }, { imageFromBytes }] = await Promise.all([import('@/lib/office/read-docx'), import('@/lib/flow/html')])
    const r = await readDocx(bytes, new DOMParser(), imageFromBytes)
    r.flow.title ??= title
    return { flow: withOrientation(r.flow, orientation), skipped: r.skipped }
  }
  const { htmlToFlow } = await import('@/lib/flow/html')
  const flow = await htmlToFlow(decodeHtml(bytes))
  flow.title ??= title
  flow.page = orientation === 'landscape' ? A4_LANDSCAPE : A4
  return { flow, skipped: 0 }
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
      const results = []
      let skipped = 0
      for (const [i, f] of list.entries()) {
        throwIfAborted(signal)
        const title = f.file.name.replace(/\.[^.]+$/, '')
        const step = (p: number) => progress((i + p) / list.length)
        let data: Uint8Array
        if (kind === 'pptx') {
          const { imageFromBytes } = await import('@/lib/flow/html')
          const r = f.old
            ? await (await import('@/lib/office/read-ppt')).readPpt(f.bytes, imageFromBytes)
            : await (await import('@/lib/office/read-pptx')).readPptx(f.bytes, new DOMParser(), imageFromBytes)
          r.deck.title ??= title
          skipped += r.skipped
          step(0.3)
          const { deckFaces } = await import('@/lib/flow/slides-faces')
          const faces = await loadFaces(deckFaces(r.deck))
          data = await runInWorker((api) => api.slidesPdf(r.deck, faces, Comlink.proxy((p: number) => step(0.3 + 0.7 * p))), signal)
        } else {
          const { flow, skipped: n } = await toFlow(kind, f.bytes, orientation, title, f.old)
          skipped += n
          step(0.4)
          const faces = await loadFaces(facesUsed(flow))
          data = await runInWorker((api) => api.layoutPdf(flow, faces), signal)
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
