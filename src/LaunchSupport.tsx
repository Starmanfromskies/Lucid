import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { ArrowLeft, Send } from 'lucide-react'
import avatar from './support/avatar.webm'
import avatarStart from './support/avatar-start.webp'
import avatarStill from './support/avatar-still.webp'

// Everything here ships with the app, because people need it most when nothing can be downloaded.
export const SUPPORT_AFTER_MS = 10_000
export const SUPPORT_ID = '@lucid_support'

export type LaunchSupportState = 'hidden' | 'offer' | 'open'

/** The launch screen offers help once loading has taken this long. A launch that is ready sooner never does. */
export function useSupportOffer(waiting: boolean) {
  const [due, setDue] = useState(false)
  useEffect(() => {
    if (!waiting || due) return
    const timer = window.setTimeout(() => setDue(true), SUPPORT_AFTER_MS)
    return () => clearTimeout(timer)
  }, [waiting, due])
  return due
}

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function SupportPanel({
  open,
  mark,
  status,
  ready,
  openTelegram,
  close,
}: {
  open: boolean
  mark: RefObject<HTMLDivElement | null>
  status: string
  ready: boolean
  openTelegram: () => void
  close: () => void
}) {
  const panel = useRef<HTMLDivElement>(null)
  const tile = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const action = useRef<HTMLButtonElement>(null)
  const [still] = useState(calm)
  const [from, setFrom] = useState<CSSProperties>()
  // The green tile of the launch screen grows into the profile video, so the panel needs to know where it starts.
  // Both are centered in the window, which keeps the distance the same while the card changes its size.
  useLayoutEffect(() => {
    const start = mark.current
    const center = start?.parentElement
    const end = tile.current
    const box = panel.current
    if (!start || !center || !end || !box) return
    const measure = () => {
      const card = box.parentElement!
      const x = center.offsetLeft + start.offsetLeft + start.offsetWidth / 2 - card.clientWidth / 2
      const y = center.offsetTop + start.offsetTop + start.offsetHeight / 2 - card.clientHeight / 2
      const toX = end.offsetLeft + end.offsetWidth / 2 - box.offsetWidth / 2
      const toY = end.offsetTop + end.offsetHeight / 2 - box.offsetHeight / 2
      setFrom({
        '--tile-from': `translate(${x - toX}px, calc(${y - toY}px + var(--launch-lift))) scale(${start.offsetWidth / end.offsetWidth})`,
      } as CSSProperties)
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(center)
    return () => watch.disconnect()
  }, [mark])
  useEffect(() => {
    const clip = video.current
    if (open) action.current?.focus({ preventScroll: true })
    if (!clip) return
    if (!open) return clip.pause()
    clip.currentTime = 0
    void clip.play().catch(() => {})
  }, [open])
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open, close])
  return (
    <div
      ref={panel}
      className="launch-support"
      role="dialog"
      aria-label="Lucid Support"
      inert={!open}
      style={from}
    >
      <div ref={tile} className="launch-support-tile">
        {still ? (
          <img src={avatarStill} alt="" draggable={false} />
        ) : (
          <video ref={video} src={avatar} poster={avatarStart} muted loop playsInline preload="auto" />
        )}
      </div>
      <div className="launch-support-name">
        <strong>Lucid Support</strong>
        <span className="launch-support-id">{SUPPORT_ID}</span>
      </div>
      <p>Message this ID on Telegram and we’ll help you.</p>
      <div className="launch-support-actions">
        <button type="button" onClick={close}>
          {!ready && <ArrowLeft size={15} />}
          {ready ? 'Continue to Lucid' : 'Back'}
        </button>
        <button ref={action} type="button" className="launch-support-go" onClick={openTelegram}>
          <Send size={15} />
          Open Telegram
        </button>
      </div>
      <div className="launch-support-status" role="status">
        {ready ? 'Lucid is ready' : status}
      </div>
    </div>
  )
}
