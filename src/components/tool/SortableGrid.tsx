import type { ReactNode } from 'react'
import {
  DndContext, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { cn } from '@/lib/utils'

function SortableItem({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('touch-manipulation', isDragging && 'z-10 opacity-80')}
      {...attributes}
      {...listeners}
      // Own name, otherwise the item is named after the buttons inside it.
      aria-label={label}
    >
      {children}
    </li>
  )
}

interface Props<T> {
  items: T[]
  getId: (item: T) => string
  getLabel: (item: T, index: number) => string
  onReorder: (items: T[]) => void
  render: (item: T, index: number) => ReactNode
  className?: string
}

export function SortableGrid<T>({ items, getId, getLabel, onReorder, render, className }: Props<T>) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const ids = items.map(getId)
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    onReorder(arrayMove(items, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))))
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={rectSortingStrategy}>
        <ul className={cn('grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3', className)}>
          {items.map((item, i) => (
            <SortableItem key={ids[i]} id={ids[i]} label={getLabel(item, i)}>{render(item, i)}</SortableItem>
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  )
}
