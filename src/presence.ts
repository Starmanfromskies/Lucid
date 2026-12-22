import { useEffect, useState } from 'react'

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// Keeps a panel mounted while its closing animation plays. `leaving` is true during
// that time so CSS can run the exit animation, and the panel unmounts after `ms`.
export function usePresence(open: boolean, ms = 280) {
  const [mounted, setMounted] = useState(open)
  useEffect(() => {
    if (open) return setMounted(true)
    const timer = window.setTimeout(() => setMounted(false), reduced() ? 0 : ms)
    return () => window.clearTimeout(timer)
  }, [open, ms])
  return { mounted: open || mounted, leaving: !open && mounted }
}

// True once `on` has lasted `ms`. Short waits finish without flashing a message.
export function useLasting(on: boolean, ms: number) {
  const [lasting, setLasting] = useState(false)
  useEffect(() => {
    if (!on) return setLasting(false)
    const timer = window.setTimeout(() => setLasting(true), ms)
    return () => window.clearTimeout(timer)
  }, [on, ms])
  return on && lasting
}
