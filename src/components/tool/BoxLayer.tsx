import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { VisualRect } from '@/lib/pdf/geometry'
import { cn } from '@/lib/utils'

export type LayerItem = VisualRect & { id: string }

type Drag =
  | { kind: 'create'; x0: number; y0: number; rect: VisualRect }
  | { kind: 'move' | 'resize'; id: string; px: number; py: number; start: VisualRect }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/**
 * Boxes on a page preview, in page points (top-left origin), drawn at `scale` CSS px/pt.
 * Drag on empty space creates a box (if `onCreate`), drag a box to move it, drag its
 * corner to resize; arrow keys move (Shift = 10 pt), Delete removes.
 */
export function BoxLayer<T extends LayerItem>({
  items, scale, page, selected, onSelect, onChange, onCreate, onDelete, render, label, keepAspect, minSize = 6, boxClass,
}: {
  items: T[]
  scale: number
  page: { width: number; height: number }
  selected: string | null
  onSelect: (id: string | null) => void
  onChange: (id: string, rect: VisualRect) => void
  onCreate?: (rect: VisualRect) => void
  onDelete?: (id: string) => void
  render?: (item: T) => ReactNode
  label: (item: T) => string
  keepAspect?: (item: T) => boolean
  minSize?: number
  boxClass?: (item: T) => string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)

  const pt = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: clamp((e.clientX - r.left) / scale, 0, page.width), y: clamp((e.clientY - r.top) / scale, 0, page.height) }
  }

  const down = (e: PointerEvent, item?: T, resize = false) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const p = pt(e)
    if (item) {
      onSelect(item.id)
      setDrag({ kind: resize ? 'resize' : 'move', id: item.id, px: p.x, py: p.y, start: { x: item.x, y: item.y, w: item.w, h: item.h } })
    } else {
      onSelect(null)
      if (!onCreate) return
      setDrag({ kind: 'create', x0: p.x, y0: p.y, rect: { x: p.x, y: p.y, w: 0, h: 0 } })
    }
    ref.current!.setPointerCapture(e.pointerId)
  }

  const move = (e: PointerEvent) => {
    if (!drag) return
    const p = pt(e)
    if (drag.kind === 'create') {
      setDrag({ ...drag, rect: { x: Math.min(drag.x0, p.x), y: Math.min(drag.y0, p.y), w: Math.abs(p.x - drag.x0), h: Math.abs(p.y - drag.y0) } })
      return
    }
    const s = drag.start
    const dx = p.x - drag.px, dy = p.y - drag.py
    if (drag.kind === 'move') {
      onChange(drag.id, { ...s, x: clamp(s.x + dx, 0, page.width - s.w), y: clamp(s.y + dy, 0, page.height - s.h) })
    } else {
      const item = items.find((i) => i.id === drag.id)
      let w = clamp(s.w + dx, minSize, page.width - s.x)
      let h = clamp(s.h + dy, minSize, page.height - s.y)
      if (item && keepAspect?.(item)) {
        const ratio = s.w / s.h
        if (w / h > ratio) w = h * ratio; else h = w / ratio
      }
      onChange(drag.id, { ...s, w, h })
    }
  }

  const up = () => {
    if (drag?.kind === 'create' && drag.rect.w >= minSize && drag.rect.h >= minSize) onCreate?.(drag.rect)
    setDrag(null)
  }

  const key = (e: KeyboardEvent, item: T) => {
    const step = e.shiftKey ? 10 : 1
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (d[e.key]) {
      e.preventDefault()
      const [dx, dy] = d[e.key]
      onChange(item.id, { ...item, x: clamp(item.x + dx, 0, page.width - item.w), y: clamp(item.y + dy, 0, page.height - item.h) })
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && onDelete) {
      e.preventDefault()
      onDelete(item.id)
    }
  }

  const px = (r: VisualRect) => ({ left: r.x * scale, top: r.y * scale, width: r.w * scale, height: r.h * scale })
  return (
    <div
      ref={ref}
      className={cn('absolute inset-0 touch-none select-none', onCreate && 'cursor-crosshair')}
      onPointerDown={(e) => down(e)}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setDrag(null)}
    >
      {items.map((item) => (
        <div
          key={item.id}
          role="button"
          tabIndex={0}
          aria-label={label(item)}
          aria-pressed={selected === item.id}
          className={cn('absolute cursor-move outline-none', boxClass?.(item), selected === item.id && 'ring-2 ring-primary ring-offset-1')}
          style={px(item)}
          onPointerDown={(e) => down(e, item)}
          onFocus={() => onSelect(item.id)}
          onKeyDown={(e) => key(e, item)}
        >
          {render?.(item)}
          {selected === item.id && (
            <span
              aria-hidden
              className="absolute -bottom-1.5 -right-1.5 size-3 cursor-nwse-resize rounded-sm border border-white bg-primary"
              onPointerDown={(e) => down(e, item, true)}
            />
          )}
        </div>
      ))}
      {drag?.kind === 'create' && <div className="absolute border-2 border-dashed border-primary bg-primary/10" style={px(drag.rect)} />}
    </div>
  )
}
