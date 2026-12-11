import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { pageSize, renderThumbnail } from '@/lib/pdfjs'
import type { LoadedPdf } from '@/lib/files'

/**
 * Large preview of one page with an overlay positioned in page points:
 * `overlay(size)` gets the visual page size and renders inside an absolutely
 * positioned box whose CSS pixels map 1:1 to `scale` × points.
 * The page's width fills the available space, up to `maxWidth` CSS px.
 */
export function PagePreview({ pdf, overlay, maxWidth = 760, page, onPage }: {
  pdf: LoadedPdf
  overlay?: (size: { width: number; height: number; scale: number }) => ReactNode
  maxWidth?: number
  page?: number
  onPage?: (i: number) => void
}) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const current = page ?? index
  const setCurrent = onPage ?? setIndex

  // Measure the container so the page uses all the room it has (phones and desktops).
  const box = useRef<HTMLDivElement>(null)
  const [avail, setAvail] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setAvail(Math.floor(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const [size, setSize] = useState<{ width: number; height: number }>()
  useEffect(() => {
    let alive = true
    void pageSize(pdf.id, pdf.bytes, current).then((s) => alive && setSize(s))
    return () => { alive = false }
  }, [pdf, current])

  // Display width in 20 px steps so window resizing doesn't re-render on every pixel.
  const displayW = Math.max(240, Math.min(maxWidth, Math.floor((avail || maxWidth) / 20) * 20))
  const scale = size ? displayW / size.width : 1
  const longSide = size ? Math.round(Math.max(size.width, size.height) * scale) : 0

  const [src, setSrc] = useState<string>()
  useEffect(() => {
    if (!longSide) return
    let alive = true
    void renderThumbnail(pdf.id, pdf.bytes, current, longSide).then((u) => alive && setSrc(u))
    return () => { alive = false }
  }, [pdf, current, longSide])

  return (
    <div ref={box} className="flex w-full flex-col items-center gap-2 p-1">
      <div className="relative bg-white shadow ring-1 ring-black/10" style={size ? { width: size.width * scale, height: size.height * scale } : { width: displayW, height: displayW * 1.3 }}>
        {src && <img src={src} alt="" className="absolute inset-0 h-full w-full" draggable={false} />}
        {size && overlay && <div className="absolute inset-0 overflow-hidden">{overlay({ ...size, scale })}</div>}
      </div>
      {pdf.pageCount > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <Button variant="ghost" size="icon" disabled={current === 0} onClick={() => setCurrent(current - 1)} aria-label={t('common.prevPage')}><ChevronLeft /></Button>
          <span>{t('common.page', { n: current + 1 })} / {pdf.pageCount}</span>
          <Button variant="ghost" size="icon" disabled={current >= pdf.pageCount - 1} onClick={() => setCurrent(current + 1)} aria-label={t('common.nextPage')}><ChevronRight /></Button>
        </div>
      )}
    </div>
  )
}
