import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { setPace } from './motionClock'
import './status-line.css'

// Lucid Status Line: a neon line on the edge of the dock that follows the voice connection.
//   idle         a line rests at the bottom centre and pulses slowly
//   joining      the same line pulses faster
//   connected    the line grows from its two ends around the whole edge, pulses for 5 seconds,
//                then stays as a faint edge
//   interrupted  the full edge pulses until the call reconnects
//   error        the full edge pulses red
// Leaving a call shrinks the full edge back to the bottom line.
//
// Every change uses the same duration and curve (--sl-time and --sl-ease in status-line.css).
// Shape, color and pulse strength are transitions, so a change can turn around halfway. The pulse
// itself keeps its position: a state only changes how fast it runs, whether it runs and how much
// of it shows.
export type StatusLineState = 'idle' | 'joining' | 'connected' | 'interrupted' | 'error'

const REST = 0.5 // share of the dock width the resting line covers
const WIDTH = 2 // pixels
// Pulse speed as a multiple of the resting pulse (see sl-pulse in status-line.css).
const pace: Record<StatusLineState, number> = {
  idle: 1,
  joining: 2.2,
  connected: 2.2,
  interrupted: 2.8,
  error: 2.8,
}

const inset = 1
const corner = (w: number, h: number, r: number) => Math.max(0, Math.min(r, h / 2 - inset, w / 2 - inset))
// The percentage of the edge that the resting line covers. The ring starts and ends at this length.
function restShare(w: number, h: number, r: number) {
  const edge = 2 * (w + h - 4 * inset) - (8 - 2 * Math.PI) * corner(w, h, r)
  return edge > 0 ? Math.min(100, (100 * w * REST) / edge) : 0
}
// A rounded rectangle that starts at the bottom centre, so the full line grows out from there.
function outline(w: number, h: number, r: number) {
  const i = inset
  const R = corner(w, h, r)
  return [
    `M ${w / 2} ${h - i}`,
    `H ${i + R}`,
    `A ${R} ${R} 0 0 1 ${i} ${h - i - R}`,
    `V ${i + R}`,
    `A ${R} ${R} 0 0 1 ${i + R} ${i}`,
    `H ${w - i - R}`,
    `A ${R} ${R} 0 0 1 ${w - i} ${i + R}`,
    `V ${h - i - R}`,
    `A ${R} ${R} 0 0 1 ${w - i - R} ${h - i}`,
    'Z',
  ].join(' ')
}

// The resting line keeps one even thickness; a smooth gradient fades it out at both ends.
// (A shape that gets thinner snaps to whole pixel rows, which shows as steps.)
// Opacity follows a smoothstep curve so the fade has no visible kinks.
const fade = Array.from({ length: 17 }, (_, k) => {
  const t = k / 16
  const x = 1 - Math.abs(t * 2 - 1)
  return { offset: t, opacity: x * x * (3 - 2 * x) }
})

export function StatusLine({ state, radius = 22 }: { state: StatusLineState; radius?: number }) {
  const svg = useRef<SVGSVGElement>(null)
  const gradient = 'sl-fade-' + useId().replace(/:/g, '')
  const [preview, setPreview] = useState<StatusLineState | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [pulse, setPulse] = useState(false)
  // Development builds only: the localhost preview panel can force a state.
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const force = (e: Event) => setPreview((e as CustomEvent<StatusLineState | null>).detail)
    window.addEventListener('lucid-status-line-preview', force)
    return () => window.removeEventListener('lucid-status-line-preview', force)
  }, [])
  if (preview) state = preview

  useLayoutEffect(() => {
    const host = svg.current?.parentElement
    if (!host) return
    const measure = () => setSize({ w: host.offsetWidth, h: host.offsetHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    return () => observer.disconnect()
  }, [])

  // Five seconds of pulse after each fresh connection, then the edge stays still.
  useEffect(() => {
    if (state !== 'connected') return setPulse(false)
    setPulse(true)
    const timer = window.setTimeout(() => setPulse(false), 5000)
    return () => window.clearTimeout(timer)
  }, [state])

  const { w, h } = size
  const drawn = w > 0 && h > 0
  // Changing the rate of a running animation keeps its current brightness. A new CSS duration would jump.
  useEffect(() => {
    for (const el of svg.current?.querySelectorAll('.sl-pulse') ?? [])
      for (const animation of el.getAnimations?.() ?? []) setPace(animation, pace[state])
  }, [state, drawn, pulse])

  const ring = outline(w, h, radius)
  const glow = (
    <ellipse cx={w / 2} cy={h - 1} rx={(w * REST) / 2 + 12} ry={9} fill={`url(#${gradient}-glow)`} />
  )
  return (
    <svg
      ref={svg}
      className="status-line"
      data-state={state}
      data-pulse={pulse || undefined}
      style={{ '--sl-rest': restShare(w, h, radius).toFixed(2) + 'px' } as React.CSSProperties}
      width={w}
      height={h}
      viewBox={`0 0 ${w || 1} ${h || 1}`}
      aria-hidden
    >
      {drawn && (
        <>
          <defs>
            <linearGradient id={gradient} x1="0" x2="1" y1="0" y2="0">
              {fade.map(({ offset, opacity }) => (
                <stop key={offset} offset={offset} className="sl-stop" stopOpacity={opacity} />
              ))}
            </linearGradient>
            <radialGradient id={gradient + '-glow'} cx="50%" cy="50%" r="50%">
              <stop offset="0%" className="sl-stop" stopOpacity="0.65" />
              <stop offset="55%" className="sl-stop" stopOpacity="0.24" />
              <stop offset="100%" className="sl-stop" stopOpacity="0" />
            </radialGradient>
          </defs>
          <g className="sl-rest">
            {/* Pre-softened radial gradient glow avoids running an SVG feGaussianBlur pass every frame. */}
            <g className="sl-dim">{glow}</g>
            <g className="sl-pulse">{glow}</g>
            <rect
              className="sl-core"
              x={(w * (1 - REST)) / 2}
              y={h - WIDTH}
              width={w * REST}
              height={WIDTH}
              rx={WIDTH / 2}
              fill={`url(#${gradient})`}
            />
          </g>
          <g className="sl-ring">
            <path className="sl-edge" d={ring} pathLength={100} />
            <g className="sl-beat">
              <g className="sl-pulse">
                <path className="sl-edge sl-bright" d={ring} pathLength={100} />
              </g>
            </g>
          </g>
        </>
      )}
    </svg>
  )
}
