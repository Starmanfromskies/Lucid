import { useRef, type ReactNode } from 'react'
import { usePresence } from './presence'

// A place in the dock or above the conversation that opens and closes with the same motion as the
// Lucid Status Line (--sl-time and --sl-ease), so its neighbours glide instead of jumping.
// While it closes it keeps showing its last content, which can no longer be used.
export function Slot({
  open,
  axis = 'x',
  className = '',
  children,
}: {
  open: boolean
  axis?: 'x' | 'y'
  className?: string
  children: ReactNode
}) {
  const { mounted, leaving } = usePresence(open, 720)
  const last = useRef(children)
  if (open) last.current = children
  if (!mounted) return null
  return (
    <div
      className={('ld-slot ' + className).trim()}
      data-axis={axis}
      data-leaving={leaving || undefined}
      inert={leaving}
      aria-hidden={leaving || undefined}
    >
      <div>{open ? children : last.current}</div>
    </div>
  )
}
