import { useEffect, useRef, useState } from 'react'
import { renderThumbnail } from '@/lib/pdfjs'
import type { LoadedPdf } from '@/lib/files'
import { cn } from '@/lib/utils'

interface Props {
  pdf: LoadedPdf
  pageIndex: number
  rotation?: number
  width?: number
  className?: string
}

/** Lazily rendered page image (only when scrolled into view). */
export function PageThumb({ pdf, pageIndex, rotation = 0, width = 140, className }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [src, setSrc] = useState<string>()
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setVisible(true); io.disconnect() } }, { rootMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let alive = true
    renderThumbnail(pdf.id, pdf.bytes, pageIndex, width).then((u) => alive && setSrc(u), () => {})
    return () => { alive = false }
  }, [visible, pdf, pageIndex, width])

  return (
    <div ref={ref} className={cn('flex aspect-square items-center justify-center overflow-hidden', className)} style={{ width }}>
      {src ? (
        <img
          src={src}
          alt=""
          draggable={false}
          className="max-h-full max-w-full bg-white shadow-sm ring-1 ring-black/10 transition-transform"
          style={{ transform: rotation ? `rotate(${rotation}deg)` : undefined }}
        />
      ) : (
        <div className="h-4/5 w-3/5 animate-pulse rounded bg-muted" />
      )}
    </div>
  )
}
