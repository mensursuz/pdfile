import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Circle, Eraser, Highlighter, ImagePlus, Minus, MousePointer2, PenLine, RotateCcw, Square, TextCursorInput, Trash2, Type, type LucideIcon } from 'lucide-react'
import './edit-font.css'
import { ToolShell } from '@/components/tool/ToolShell'
import { PagePreview } from '@/components/tool/PagePreview'
import { BoxLayer } from '@/components/tool/BoxLayer'
import { Alert } from '@/components/tool/Alerts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Segmented } from '@/components/ui/segmented'
import { useToolFiles } from '@/hooks/useToolFiles'
import { throwIfAborted, useJob, yieldToUI } from '@/hooks/useJob'
import { newId } from '@/lib/files'
import { pageSize, pageTextBlocks, releaseThumbnails, type PageBlock } from '@/lib/pdfjs'
import { loadFace, loadFont } from '@/lib/fonts'
import * as Comlink from 'comlink'
import { flattenPage } from '@/lib/flatten-page'
import { runInWorker } from '@/lib/worker-client'
import { outputName } from '@/lib/download'
import type { EditItem } from '@/lib/pdf/annotate'
import type { TextEdit } from '@/lib/pdf/text-edit'
import { LINE_HEIGHT } from '@/lib/pdf/constants'
import type { VisualRect } from '@/lib/pdf/geometry'
import type { FlatPage } from '@/lib/pdf/redact'
import { wrapText } from '@/lib/text/wrap'
import { cn } from '@/lib/utils'

type Item = EditItem & { id: string; url?: string }
type Kind = Item['kind']
type Mode = 'select' | 'retext' | Exclude<Kind, 'image'>
/** An edit of existing text: the block as found and its new text. */
type Retext = { page: number; block: PageBlock; text: string }
const FONT = '"Noto Sans PDF", "Noto Sans", sans-serif'

const MODES: { mode: Mode; icon: LucideIcon }[] = [
  { mode: 'select', icon: MousePointer2 }, { mode: 'retext', icon: TextCursorInput }, { mode: 'text', icon: Type }, { mode: 'rect', icon: Square },
  { mode: 'ellipse', icon: Circle }, { mode: 'line', icon: Minus }, { mode: 'highlight', icon: Highlighter }, { mode: 'whiteout', icon: Eraser },
]

let measurer: CanvasRenderingContext2D | null = null
function measureWith(size: number, bold?: boolean) {
  measurer ??= document.createElement('canvas').getContext('2d')
  const ctx = measurer!
  ctx.font = `${bold ? 700 : 400} ${size}px ${FONT}`
  return (s: string) => ctx.measureText(s).width
}
/** Lines of a text item exactly as the PDF will break them. */
function textLines(i: { text: string; size: number; bold?: boolean; wrap?: boolean; w: number }) {
  return i.wrap ? wrapText(i.text, i.w, measureWith(i.size, i.bold)) : i.text.split('\n')
}
/** Box size of a text item, measured with the same font the PDF gets. Wrapped boxes keep their width. */
function textBox(i: { text: string; size: number; bold?: boolean; wrap?: boolean; w: number }) {
  const measure = measureWith(i.size, i.bold)
  const lines = textLines(i)
  const w = i.wrap ? Math.max(i.size, i.w) : Math.max(i.size, ...lines.map(measure)) + 2
  return { w, h: Math.max(1, lines.length) * i.size * LINE_HEIGHT }
}
const MIN_WRAP = 40

function create(kind: Mode, r: VisualRect, page: number, pageW: number): Item | null {
  const id = newId()
  switch (kind) {
    case 'text': {
      // A drawn box sets the wrap width; a click gives a box to the page's right margin (max 250 pt).
      const w = r.w >= MIN_WRAP ? r.w : Math.max(MIN_WRAP, Math.min(250, pageW - r.x - 20))
      const base = { text: 'Mətn', size: 14, wrap: true, w }
      return { id, page, kind, color: '#111111', x: r.x, y: r.y, ...base, ...textBox(base) }
    }
    case 'rect': case 'ellipse': return { id, page, kind, stroke: '#e11d48', width: 2, ...r }
    case 'line': return { id, page, kind, color: '#e11d48', width: 2, dir: r.h < 12 ? 'h' : r.w < 12 ? 'v' : 'down', ...r }
    case 'highlight': return { id, page, kind, color: '#facc15', ...r }
    case 'whiteout': return { id, page, kind, ...r }
    default: return null
  }
}

function Preview({ item, scale }: { item: Item; scale: number }) {
  switch (item.kind) {
    case 'text':
      return <div style={{ fontFamily: FONT, fontSize: item.size * scale, color: item.color, fontWeight: item.bold ? 700 : 400, lineHeight: LINE_HEIGHT, whiteSpace: 'pre' }}>{textLines(item).join('\n')}</div>
    case 'image': return <img src={item.url} alt="" className="h-full w-full" draggable={false} />
    case 'rect': case 'ellipse':
      return <div className={cn('h-full w-full', item.kind === 'ellipse' && 'rounded-[50%]')} style={{ border: `${Math.max(1, item.width * scale)}px solid ${item.stroke}`, background: item.fill }} />
    case 'highlight': return <div className="h-full w-full mix-blend-multiply" style={{ background: item.color, opacity: 0.4 }} />
    case 'whiteout': return <div className="h-full w-full bg-white outline outline-1 outline-dashed outline-slate-300" />
    case 'line': {
      const e = { h: [0, 50, 100, 50], v: [50, 0, 50, 100], down: [0, 0, 100, 100], up: [0, 100, 100, 0] }[item.dir]
      return (
        <svg className="h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
          <line x1={e[0]} y1={e[1]} x2={e[2]} y2={e[3]} stroke={item.color} strokeWidth={Math.max(1, item.width * scale)} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
      )
    }
  }
}

export default function EditTool() {
  const { t } = useTranslation()
  const files = useToolFiles({ multiple: false })
  const job = useJob()
  const pdf = files.files[0]
  const [items, setItems] = useState<Item[]>([])
  const [mode, setMode] = useState<Mode>('select')
  const [pageIndex, setPageIndex] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [trueDelete, setTrueDelete] = useState(false)
  const [retexts, setRetexts] = useState<Record<string, Retext>>({})
  const [selBlock, setSelBlock] = useState<string | null>(null)
  const [blocks, setBlocks] = useState<{ key: string; list: PageBlock[] } | null>(null)

  const [forId, setForId] = useState<string | undefined>()
  if (pdf?.id !== forId) { setForId(pdf?.id); setItems([]); setPageIndex(0); setSelected(null); setRetexts({}); setSelBlock(null); setBlocks(null) }

  // Existing text of the current page, for "edit text" mode.
  const blocksKey = pdf && mode === 'retext' ? `${pdf.id}:${pageIndex}` : null
  useEffect(() => {
    if (!pdf || !blocksKey || blocks?.key === blocksKey) return
    let live = true
    void pageTextBlocks(pdf.id, pdf.bytes, pageIndex).then((list) => { if (live) setBlocks({ key: blocksKey, list }) }, () => live && setBlocks({ key: blocksKey, list: [] }))
    return () => { live = false }
  }, [pdf, pageIndex, blocksKey, blocks?.key])
  const pageBlocks = blocks?.key === blocksKey ? blocks.list : null
  const rkey = (page: number, b: PageBlock) => `${page}:${b.key}`
  const curRetext = selBlock ? retexts[selBlock] : undefined
  const changedRetexts = Object.values(retexts).filter((r) => r.text !== r.block.str)

  // Re-measure text boxes once the real font has loaded (measuring falls back until then).
  useEffect(() => {
    void Promise.all([document.fonts.load(`400 14px ${FONT}`), document.fonts.load(`700 14px ${FONT}`)]).then(() =>
      setItems((s) => s.map((i) => (i.kind === 'text' ? { ...i, ...textBox(i) } : i))))
  }, [])

  const sel = items.find((i) => i.id === selected)
  const update = (id: string, patch: Partial<Item>) => setItems((s) => s.map((i) => {
    if (i.id !== id) return i
    const next = { ...i, ...patch } as Item
    if (next.kind === 'text') Object.assign(next, textBox(next))
    return next
  }))
  const remove = (id: string) => { setItems((s) => s.filter((i) => i.id !== id)); setSelected(null) }

  const addImage = async (file?: File) => {
    if (!file) return
    let bytes = new Uint8Array(await file.arrayBuffer())
    let kind: 'png' | 'jpg' = file.type === 'image/jpeg' ? 'jpg' : 'png'
    const bmp = await createImageBitmap(file)
    if (file.type !== 'image/jpeg' && file.type !== 'image/png') {
      // pdf-lib embeds only PNG/JPEG: convert anything else to PNG.
      const c = document.createElement('canvas')
      c.width = bmp.width; c.height = bmp.height
      c.getContext('2d')!.drawImage(bmp, 0, 0)
      bytes = new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'))).arrayBuffer())
      kind = 'png'
    }
    const size = await pageSize(pdf.id, pdf.bytes, pageIndex)
    const w = Math.min(200, size.width * 0.5, bmp.width), h = (w * bmp.height) / bmp.width
    bmp.close()
    const id = newId()
    setItems((s) => [...s, { id, page: pageIndex, kind: 'image', image: { kind, bytes }, url: URL.createObjectURL(file), x: (size.width - w) / 2, y: (size.height - h) / 2, w, h }])
    setSelected(id)
    setMode('select')
  }

  const save = () =>
    job.run(outputName(pdf.file.name, 'edited'), async (signal, progress) => {
      let bytes = pdf.bytes
      let note: string | undefined
      const fonts = { regular: await loadFont('regular'), bold: await loadFont('bold') }
      if (changedRetexts.length) {
        const tedits: TextEdit[] = changedRetexts.map(({ page, block, text }) => ({ page, origin: block.origin, dir: block.dir, width: block.width, height: block.height, text }))
        const r = await runInWorker((api) => api.editText(bytes, tedits, Comlink.proxy(loadFace)), signal)
        bytes = r.bytes
        if (r.covered) note = t('edit.retextCovered', { count: r.covered })
        if (r.fonts.similar) note = [note, t('edit.retextSimilarFont', { count: r.fonts.similar })].filter(Boolean).join(' ')
        progress(0.3)
      }
      let edits: EditItem[] = items.map(({ id: _id, url: _url, ...rest }) => rest as EditItem)
      const wipes = items.filter((i) => i.kind === 'whiteout')
      if (trueDelete && wipes.length) {
        const pages = [...new Set(wipes.map((w) => w.page))]
        // Flatten what the text edits produced, not the original.
        const src = bytes === pdf.bytes ? pdf : { ...pdf, id: newId(), bytes }
        const flats: FlatPage[] = []
        for (const p of pages) {
          throwIfAborted(signal)
          flats.push(await flattenPage(src, p, wipes.filter((w) => w.page === p), '#fff'))
          await yieldToUI()
        }
        if (src !== pdf) releaseThumbnails(src.id)
        bytes = await runInWorker((api) => api.applyRedactions(bytes, flats, { clean: false }), signal)
        edits = edits.filter((e) => e.kind !== 'whiteout')
        progress(0.5)
      }
      const out = edits.length ? await runInWorker((api) => api.applyEdits(bytes, edits, fonts), signal) : bytes
      return { results: [{ name: outputName(pdf.file.name, 'edited'), data: out }], note }
    })

  const hasWipes = items.some((i) => i.kind === 'whiteout')
  return (
    <ToolShell
      toolId="edit"
      multiple={false}
      files={files}
      job={job}
      workspace={pdf && (
        <div className="space-y-2">
          <div role="toolbar" aria-label={t('edit.tools')} className="flex flex-wrap gap-1 rounded-lg border bg-card p-1">
            {MODES.map(({ mode: m, icon: Icon }) => (
              <Button key={m} variant={mode === m ? 'default' : 'ghost'} size="sm" aria-pressed={mode === m} onClick={() => { setMode(m); setSelected(null); setSelBlock(null) }} title={t(`edit.mode.${m}`)}>
                <Icon /> <span className="hidden sm:inline">{t(`edit.mode.${m}`)}</span>
              </Button>
            ))}
            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md px-3 text-sm font-medium hover:bg-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
              <ImagePlus className="size-4" /> <span className="hidden sm:inline">{t('edit.mode.image')}</span>
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label={t('edit.mode.image')}
                onChange={(e) => { void addImage(e.target.files?.[0]); e.target.value = '' }} />
            </label>
          </div>
          <p className="text-xs text-muted-foreground">{mode === 'select' ? t('edit.selectHint') : mode === 'retext' ? t('edit.retextHint') : t('edit.drawHint')}</p>
          <PagePreview
            pdf={pdf}
            maxWidth={900}
            page={pageIndex}
            onPage={(i) => { setPageIndex(i); setSelected(null); setSelBlock(null) }}
            overlay={(size) => (
              <>
              <BoxLayer
                items={items.filter((i) => i.page === pageIndex)}
                scale={size.scale}
                page={size}
                selected={selected}
                onSelect={setSelected}
                onChange={(id, r) => {
                  const it = items.find((i) => i.id === id)
                  // Text height follows the content; resizing sets the wrap width.
                  update(id, it?.kind === 'text' ? { x: r.x, y: r.y, ...(r.w !== it.w ? { w: Math.max(MIN_WRAP, r.w), wrap: true } : {}) } : r)
                }}
                onCreate={mode === 'select' || mode === 'retext' ? undefined : (r) => {
                  const it = create(mode, r, pageIndex, size.width)
                  if (!it) return
                  setItems((s) => [...s, it])
                  setSelected(it.id)
                  if (mode === 'text') setMode('select')
                }}
                onDelete={remove}
                keepAspect={(i) => i.kind === 'image'}
                label={(i) => `${t(`edit.mode.${i.kind}`)}, ${t('common.page', { n: i.page + 1 })}`}
                render={(i) => <Preview item={i} scale={size.scale} />}
              />
              <RetextLayer
                retexts={Object.values(retexts).filter((r) => r.page === pageIndex)}
                blocks={mode === 'retext' ? pageBlocks : null}
                scale={size.scale}
                selected={selBlock}
                keyOf={(b) => rkey(pageIndex, b)}
                label={(b) => `${t('edit.mode.retext')}: ${retexts[rkey(pageIndex, b)]?.text ?? b.str}`}
                onSelect={(b) => {
                  const k = rkey(pageIndex, b)
                  setRetexts((s) => (s[k] ? s : { ...s, [k]: { page: pageIndex, block: b, text: b.str } }))
                  setSelBlock(k)
                }}
              />
              </>
            )}
          />
        </div>
      )}
      options={
        <>
          {mode === 'retext' && (curRetext ? (
            <div className="space-y-3">
              <p className="text-sm font-medium">{t('edit.mode.retext')}</p>
              <p className="text-xs text-muted-foreground">{t('edit.original')}: <span className="text-foreground">{curRetext.block.str}</span></p>
              <textarea aria-label={t('edit.newText')} value={curRetext.text} autoFocus rows={3}
                onChange={(e) => setRetexts((s) => ({ ...s, [selBlock!]: { ...curRetext, text: e.target.value } }))}
                className="w-full rounded-md border bg-background p-2 text-sm" style={{ fontFamily: FONT }} />
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" disabled={curRetext.text === curRetext.block.str}
                  onClick={() => setRetexts((s) => ({ ...s, [selBlock!]: { ...curRetext, text: curRetext.block.str } }))}><RotateCcw /> {t('edit.revert')}</Button>
                <Button variant="outline" size="sm" onClick={() => setRetexts((s) => ({ ...s, [selBlock!]: { ...curRetext, text: '' } }))}><Trash2 /> {t('edit.deleteText')}</Button>
              </div>
              <p className="text-xs text-muted-foreground">{t('edit.retextFont')}</p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{pageBlocks && !pageBlocks.length ? t('edit.noTextOnPage') : t('edit.retextHint')}</p>
          ))}
          {mode !== 'retext' && (sel ? (
            <div className="space-y-3">
              <p className="text-sm font-medium">{t(`edit.mode.${sel.kind}`)}</p>
              {sel.kind === 'text' && (
                <>
                  <textarea aria-label={t('edit.text')} value={sel.text} autoFocus rows={3}
                    onChange={(e) => update(sel.id, { text: e.target.value })}
                    className="w-full rounded-md border bg-background p-2 text-sm" style={{ fontFamily: FONT }} />
                  <div className="flex items-center gap-2">
                    <Label htmlFor="size" className="shrink-0">{t('edit.size')}</Label>
                    <Input id="size" type="number" min={4} max={200} value={sel.size} onChange={(e) => update(sel.id, { size: Math.max(4, Math.min(200, Number(e.target.value) || 12)) })} />
                    <Button variant={sel.bold ? 'default' : 'outline'} size="sm" aria-pressed={!!sel.bold} onClick={() => update(sel.id, { bold: !sel.bold })}><b>B</b></Button>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor="wrap">{t('edit.wrap')}</Label>
                    <Switch id="wrap" checked={!!sel.wrap} onCheckedChange={(wrap) => update(sel.id, { wrap })} />
                  </div>
                  {sel.wrap && <p className="text-xs text-muted-foreground">{t('edit.wrapHint')}</p>}
                </>
              )}
              {(sel.kind === 'text' || sel.kind === 'line' || sel.kind === 'highlight') && (
                <ColorField label={t('common.color')} value={sel.color} onChange={(color) => update(sel.id, { color })} />
              )}
              {(sel.kind === 'rect' || sel.kind === 'ellipse') && (
                <>
                  <ColorField label={t('edit.stroke')} value={sel.stroke} onChange={(stroke) => update(sel.id, { stroke })} />
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor="fill">{t('edit.fill')}</Label>
                    <div className="flex items-center gap-2">
                      {sel.fill && <input type="color" aria-label={t('edit.fill')} value={sel.fill} onChange={(e) => update(sel.id, { fill: e.target.value })} className="h-8 w-10 cursor-pointer rounded border" />}
                      <Switch id="fill" checked={!!sel.fill} onCheckedChange={(on) => update(sel.id, { fill: on ? '#fde68a' : undefined })} />
                    </div>
                  </div>
                </>
              )}
              {(sel.kind === 'rect' || sel.kind === 'ellipse' || sel.kind === 'line') && (
                <div className="flex items-center gap-2">
                  <Label htmlFor="lw" className="shrink-0">{t('edit.width')}</Label>
                  <Input id="lw" type="number" min={0.5} max={20} step={0.5} value={sel.width} onChange={(e) => update(sel.id, { width: Math.max(0.5, Math.min(20, Number(e.target.value) || 1)) })} />
                </div>
              )}
              {sel.kind === 'line' && (
                <Segmented label={t('edit.direction')} value={sel.dir} onChange={(dir) => update(sel.id, { dir })}
                  options={[{ value: 'h', label: '—' }, { value: 'v', label: '|' }, { value: 'down', label: '╲' }, { value: 'up', label: '╱' }]} />
              )}
              <Button variant="outline" size="sm" onClick={() => remove(sel.id)}><Trash2 /> {t('common.remove')}</Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{items.length + changedRetexts.length ? t('edit.count', { count: items.length + changedRetexts.length }) : t('edit.empty')}</p>
          ))}
          {hasWipes && (
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">{t('edit.whiteoutWarn')}</p>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="true-delete">{t('edit.trueDelete')}</Label>
                <Switch id="true-delete" checked={trueDelete} onCheckedChange={setTrueDelete} />
              </div>
              {trueDelete && <Alert kind="warning">{t('redact.rasterNote')}</Alert>}
            </div>
          )}
          <Button size="lg" className="w-full" disabled={!items.length && !changedRetexts.length} onClick={() => void save()}><PenLine /> {t('edit.action')}</Button>
        </>
      }
    />
  )
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <Label>{label}</Label>
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-8 w-10 cursor-pointer rounded border" />
    </div>
  )
}

/** Existing text: outlines to click (in "edit text" mode) and previews of edited text. */
function RetextLayer({ retexts, blocks, scale, selected, keyOf, label, onSelect }: {
  retexts: Retext[]
  blocks: PageBlock[] | null
  scale: number
  selected: string | null
  keyOf: (b: PageBlock) => string
  label: (b: PageBlock) => string
  onSelect: (b: PageBlock) => void
}) {
  const box = (r: PageBlock['rect']) => ({ left: r.x * scale, top: r.y * scale, width: r.w * scale, height: r.h * scale })
  return (
    <div className="pointer-events-none absolute inset-0">
      {retexts.filter((r) => r.text !== r.block.str).map((r) => {
        const horizontal = Math.abs(r.block.dir[1]) < 0.01 && r.block.dir[0] > 0
        return (
          <div key={keyOf(r.block)} aria-hidden className="pointer-events-none absolute bg-white"
            style={{ ...box(r.block.rect), fontFamily: r.block.font ?? FONT, color: '#111', whiteSpace: 'pre', fontSize: r.block.height * scale,
              lineHeight: `${r.block.rect.h * scale}px`, minWidth: r.block.rect.w * scale, width: horizontal ? 'auto' : undefined }}>
            {horizontal ? r.text : ''}
          </div>
        )
      })}
      {blocks?.map((b) => {
        const k = keyOf(b)
        return (
          <button key={k} type="button" aria-label={label(b)} aria-pressed={selected === k}
            onClick={() => onSelect(b)}
            className={cn('pointer-events-auto absolute rounded-sm outline-1 outline-dashed outline-sky-500/60 hover:bg-sky-400/15 focus-visible:outline-2 focus-visible:outline-sky-600',
              selected === k && 'bg-sky-400/20 outline-2 outline-solid outline-sky-600')}
            style={box(b.rect)} />
        )
      })}
    </div>
  )
}
