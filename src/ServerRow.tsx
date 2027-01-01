import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'

/** The servers in one row. With more than fit, the mouse wheel moves the row, an edge that hides servers
    fades out, and the open server always comes into view. */
export function ServerRow({ current, children }: { current?: number; children: ReactNode }) {
  const node = useRef<HTMLDivElement>(null)
  const edges = () => {
    const row = node.current!
    row.toggleAttribute('data-before', row.scrollLeft > 1)
    row.toggleAttribute('data-after', row.scrollLeft < row.scrollWidth - row.clientWidth - 1)
  }
  const behavior = () =>
    matchMedia('(prefers-reduced-motion: reduce)').matches ? ('auto' as const) : ('smooth' as const)
  const reveal = (behavior: ScrollBehavior) =>
    node.current!.querySelector('.chosen')?.scrollIntoView({ behavior, block: 'nearest', inline: 'nearest' })
  // After every change: a new server, a longer name or a number can fill the row.
  useLayoutEffect(edges)
  useEffect(() => {
    const row = node.current!
    // Where the row is going, so quick turns of the wheel add up while it still moves.
    let goal: number | null = null
    const wheel = (e: WheelEvent) => {
      const most = row.scrollWidth - row.clientWidth
      // Ctrl zooms, and a touchpad that moves sideways needs no help.
      if (most <= 0 || e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
      e.preventDefault()
      const step = e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? e.deltaY : e.deltaY * 40
      goal = Math.max(0, Math.min(most, (goal ?? row.scrollLeft) + step))
      row.scrollTo({ left: goal, behavior: behavior() })
    }
    const rest = () => (goal = null)
    const fit = () => reveal('auto')
    const observer = new ResizeObserver(edges)
    observer.observe(row)
    window.addEventListener('resize', fit)
    row.addEventListener('wheel', wheel, { passive: false })
    row.addEventListener('scroll', edges, { passive: true })
    row.addEventListener('scrollend', rest)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fit)
      row.removeEventListener('wheel', wheel)
      row.removeEventListener('scroll', edges)
      row.removeEventListener('scrollend', rest)
    }
  }, [])
  useEffect(() => {
    reveal(behavior())
  }, [current])
  return (
    <div className="spaces-servers" ref={node}>
      {children}
    </div>
  )
}
