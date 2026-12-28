import { useEffect } from 'react'
import { bestOffset, clockSample, type ClockSample } from './roomPlayer'

// The core's clock as seen from this PC. performance.now() keeps running evenly when Windows
// corrects its own time in the middle of a song.
let samples: ClockSample[] = []

export function serverNow() {
  const offset = bestOffset(samples)
  return offset === undefined ? Date.now() : performance.now() + offset
}

export function receiveClock(event: { sent?: unknown; now?: unknown }) {
  if (typeof event.sent !== 'number' || typeof event.now !== 'number') return
  samples = [...samples.slice(-7), clockSample(event.sent, event.now, performance.now())]
}

/** Asks a few times after connecting and then rarely. Older servers do not answer, which is fine. */
export function useServerClock(online: boolean, send: (value: unknown) => void) {
  useEffect(() => {
    if (!online) return
    samples = []
    const ask = () => send({ type: 'clock', sent: performance.now() })
    const burst = [0, 250, 600, 1200, 2500].map((ms) => window.setTimeout(ask, ms))
    const timer = window.setInterval(ask, 60000)
    return () => {
      burst.forEach(clearTimeout)
      clearInterval(timer)
    }
  }, [online, send])
}
