import { useEffect, useRef, useState } from 'react'
import { ChevronLeft } from 'lucide-react'

/** How close the pointer comes, in pixels from the edge of the dot, before the arrow opens. */
const reach = 30

/** Hides and shows the rooms panel: a dot on its right edge that opens into an arrow near the pointer.
    With the panel closed it waits at the left edge of the window. */
export function RoomsHandle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const node = useRef<HTMLButtonElement>(null)
  const [near, approach] = useState(false)
  useEffect(() => {
    // The pointer is measured, so nothing invisible covers the rooms and messages around the dot.
    const move = (e: PointerEvent) => {
      const box = node.current!.getBoundingClientRect()
      const away = Math.hypot(e.clientX - box.x - box.width / 2, e.clientY - box.y - box.height / 2)
      approach(away <= reach + 4)
    }
    const leave = () => approach(false)
    window.addEventListener('pointermove', move, { passive: true })
    document.documentElement.addEventListener('pointerleave', leave)
    return () => {
      window.removeEventListener('pointermove', move)
      document.documentElement.removeEventListener('pointerleave', leave)
    }
  }, [])
  return (
    <button
      ref={node}
      type="button"
      className="ld-rooms-handle"
      data-closed={!open || undefined}
      data-near={near || undefined}
      title={open ? 'Hide rooms' : 'Show rooms'}
      aria-label={open ? 'Hide rooms' : 'Show rooms'}
      aria-expanded={open}
      onClick={onToggle}
    >
      <ChevronLeft />
    </button>
  )
}
