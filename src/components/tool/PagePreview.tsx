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
 */
export function PagePreview({ pdf, overlay, width: maxWidth = 360, page, onPage }: {
  pdf: LoadedPdf
  overlay?: (size: { width: number; height: number; scale: number }) => ReactNode
  width?: number
  page?: number
  onPage?: (i: number) => void
}) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const current = page ?? index
  const setCurrent = onPage ?? setIndex
  // Never wider than the space available (phones): measure the container.
  const box = useRef<HTMLDivElement>(null)
  const [avail, setAvail] = useState(maxWidth)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setAvail(Math.floor(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // Step in 40 px so resizing the window doesn't re-render the page on every pixel.
  const width = Math.max(200, Math.min(maxWidth, Math.floor(avail / 40) * 40))
  const [src, setSrc] = useState<string>()
  const [size, setSize] = useState<{ width: number; height: number }>()

  useEffect(() => {
    let alive = true
    void renderThumbnail(pdf.id, pdf.bytes, current, width).then((u) => alive && setSrc(u))
    void pageSize(pdf.id, pdf.bytes, current).then((s) => alive && setSize(s))
    return () => { alive = false }
  }, [pdf, current, width])

  // Thumbnail fits the longer side to `width`.
  const scale = size ? width / Math.max(size.width, size.height) : 1
  return (
    <div ref={box} className="flex w-full flex-col items-center gap-2 p-1">
      <div className="relative bg-white shadow ring-1 ring-black/10" style={size ? { width: size.width * scale, height: size.height * scale } : { width, height: width }}>
        {src && <img src={src} alt="" className="absolute inset-0 h-full w-full" draggable={false} />}
        {size && overlay && <div className="absolute inset-0 overflow-hidden">{overlay({ ...size, scale })}</div>}
      </div>
      {pdf.pageCount > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <Button variant="ghost" size="icon" disabled={current === 0} onClick={() => setCurrent(current - 1)} aria-label="‹"><ChevronLeft /></Button>
          <span>{t('common.page', { n: current + 1 })} / {pdf.pageCount}</span>
          <Button variant="ghost" size="icon" disabled={current >= pdf.pageCount - 1} onClick={() => setCurrent(current + 1)} aria-label="›"><ChevronRight /></Button>
        </div>
      )}
    </div>
  )
}
