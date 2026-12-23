import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Expand,
  LoaderCircle,
  RotateCw,
  Shrink,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { MediaView } from './Attachment'
import { saveAttachment, useAttachment } from './attachments'
import { Avatar } from './Avatar'
import type { User } from './model'
import { errorText, type Message } from './useMessageHistory'
import './media-viewer.css'

const when = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
type View = { scale: number; x: number; y: number }
const rest: View = { scale: 1, x: 0, y: 0 }

/** Shows the photos and GIFs of a conversation over the whole window. */
export function MediaViewer({
  items,
  id,
  users,
  onMove,
  onClose,
}: {
  items: Message[]
  id: number
  users: Map<number, User>
  onMove: (id: number) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const shell = useRef<HTMLDivElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const index = items.findIndex((m) => m.id === id)
  const message = items[index]
  const [full, setFull] = useState(false)

  useLayoutEffect(() => {
    const node = dialog.current!
    const before = document.activeElement as HTMLElement | null
    node.showModal()
    closeButton.current?.focus({ preventScroll: true })
    return () => {
      if (document.fullscreenElement && node.contains(document.fullscreenElement))
        void document.exitFullscreen().catch(() => {})
      node.close()
      before?.focus?.({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement && document.fullscreenElement === shell.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  // The message was deleted, or an update removed it from the loaded history.
  useEffect(() => {
    if (!message) onClose()
  }, [message, onClose])

  const step = useCallback(
    (by: number) => {
      const next = items[index + by]
      if (next) onMove(next.id)
    },
    [items, index, onMove],
  )
  const toggleFull = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void shell.current?.requestFullscreen?.().catch(() => {})
  }, [])

  if (!message) return null
  const user = users.get(message.userId)
  return createPortal(
    <dialog
      ref={dialog}
      className="mv"
      aria-label="Photo viewer"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="mv-shell" ref={shell}>
        <Stage
          key={message.id}
          message={message}
          previous={index > 0 ? () => step(-1) : undefined}
          next={index < items.length - 1 ? () => step(1) : undefined}
          onClose={onClose}
          onFull={toggleFull}
          full={full}
          closeButton={closeButton}
          who={
            <div className="mv-who">
              {user && <Avatar user={user} size={34} />}
              <span>
                <b dir="auto">{user?.displayName ?? 'Former member'}</b>
                <small>
                  {when.format(message.createdAt)}
                  {items.length > 1 && ' · ' + (index + 1) + ' of ' + items.length}
                </small>
              </span>
            </div>
          }
        />
      </div>
    </dialog>,
    document.body,
  )
}

function Stage({
  message,
  previous,
  next,
  onClose,
  onFull,
  full,
  closeButton,
  who,
}: {
  message: Message
  previous?: () => void
  next?: () => void
  onClose: () => void
  onFull: () => void
  full: boolean
  closeButton: React.RefObject<HTMLButtonElement | null>
  who: React.ReactNode
}) {
  const { media, failure, percent, retry } = useAttachment(message, true)
  const stage = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const view = useRef<View>(rest)
  const [zoomed, setZoomed] = useState(false)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const shown = media ?? { width: 0, height: 0 }
  // Fill the window, but show a small picture at no more than twice its size.
  const fit = media ? Math.min(room.width / media.width, room.height / media.height, 2) : 1
  const most = Math.max(4, 3 / (fit || 1))

  useLayoutEffect(() => {
    const node = stage.current!
    const measure = () => setRoom({ width: node.clientWidth, height: node.clientHeight })
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    measure()
    return () => observer.disconnect()
  }, [])

  // Pan and zoom write the transform directly, so moving the pointer never renders React.
  const apply = useCallback(
    (to: View, smooth = false) => {
      const node = frame.current
      if (!node) return
      const scale = clamp(to.scale, 1, most)
      const spare = (length: number, size: number) => Math.max(0, (size * fit * scale - length) / 2)
      const [x, y] = [spare(room.width, shown.width), spare(room.height, shown.height)]
      view.current = scale === 1 ? rest : { scale, x: clamp(to.x, -x, x), y: clamp(to.y, -y, y) }
      node.toggleAttribute('data-smooth', smooth)
      node.style.transform = `translate(${view.current.x}px, ${view.current.y}px) scale(${scale})`
      setZoomed(scale > 1)
    },
    [fit, most, room.width, room.height, shown.width, shown.height],
  )
  // Zooms around a point of the window, or around the middle.
  const zoom = useCallback(
    (factor: number, at?: { clientX: number; clientY: number }, smooth = true) => {
      const box = stage.current!.getBoundingClientRect()
      const { scale, x, y } = view.current
      const to = clamp(scale * factor, 1, most)
      const px = at ? at.clientX - box.left - box.width / 2 : 0
      const py = at ? at.clientY - box.top - box.height / 2 : 0
      apply({ scale: to, x: px - ((px - x) * to) / scale, y: py - ((py - y) * to) / scale }, smooth)
    },
    [apply, most],
  )
  useLayoutEffect(() => apply(view.current), [apply])

  const save = useCallback(async () => {
    setSaving(true)
    setError('')
    try {
      await saveAttachment(message, () => {})
    } catch (e) {
      setError(errorText(e))
    } finally {
      setSaving(false)
    }
  }, [message])

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const run = (
        {
          Escape: onClose,
          ArrowLeft: previous ?? (() => {}),
          ArrowRight: next ?? (() => {}),
          '+': () => zoom(1.5),
          '=': () => zoom(1.5),
          '-': () => zoom(1 / 1.5),
          '0': () => apply(rest, true),
          f: onFull,
          F: onFull,
        } as Record<string, () => void>
      )[e.key]
      if (!run) return
      // Push to talk and other shortcuts still receive every key the viewer does not use.
      e.preventDefault()
      e.stopPropagation()
      run()
    }
    window.addEventListener('keydown', keys, true)
    return () => window.removeEventListener('keydown', keys, true)
  }, [onClose, previous, next, zoom, apply, onFull])
  useEffect(() => {
    const node = stage.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      zoom(Math.exp(clamp(-e.deltaY, -240, 240) / 420), e, false)
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [zoom])

  // One pointer pans or swipes, two pointers pinch. A press that does not move is a click.
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef({ moved: false, pinched: false, x: 0, y: 0, start: rest })
  function down(e: React.PointerEvent) {
    if (e.button !== 0 || (e.target as Element).closest('button')) return
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 1)
      gesture.current = { moved: false, pinched: false, x: e.clientX, y: e.clientY, start: view.current }
    else gesture.current.pinched = true
  }
  function move(e: React.PointerEvent) {
    const last = pointers.current.get(e.pointerId)
    if (!last) return
    const others = [...pointers.current].filter(([key]) => key !== e.pointerId).map(([, p]) => p)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (others.length) {
      const span = (p: { x: number; y: number }) => Math.hypot(p.x - others[0].x, p.y - others[0].y)
      const middle = { clientX: (e.clientX + others[0].x) / 2, clientY: (e.clientY + others[0].y) / 2 }
      zoom(span({ x: e.clientX, y: e.clientY }) / Math.max(1, span(last)), middle, false)
      return
    }
    const { x, y, start } = gesture.current
    if (Math.hypot(e.clientX - x, e.clientY - y) > 5) gesture.current.moved = true
    if (gesture.current.moved && !gesture.current.pinched && view.current.scale > 1)
      apply({ scale: view.current.scale, x: start.x + e.clientX - x, y: start.y + e.clientY - y })
  }
  function up(e: React.PointerEvent) {
    if (!pointers.current.delete(e.pointerId) || pointers.current.size) return
    const { moved, pinched, x, y } = gesture.current
    if (pinched) return
    if (!moved) {
      const target = document.elementFromPoint(e.clientX, e.clientY)
      if (!frame.current?.contains(target)) onClose()
      else if (view.current.scale > 1) apply(rest, true)
      else zoom(Math.max(2, 1 / fit), e)
      return
    }
    if (e.pointerType === 'mouse' || view.current.scale > 1) return
    const [dx, dy] = [e.clientX - x, e.clientY - y]
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) (dx > 0 ? previous : next)?.()
    else if (Math.abs(dy) > 90) onClose()
  }

  const tool = (label: string, icon: React.ReactNode, run: () => void, disabled = false) => (
    <button type="button" title={label} aria-label={label} disabled={disabled} onClick={run}>
      {icon}
    </button>
  )
  return (
    <>
      <header className="mv-bar">
        {who}
        <div className="mv-tools">
          {tool('Zoom out', <ZoomOut />, () => zoom(1 / 1.5), !zoomed)}
          {tool('Zoom in', <ZoomIn />, () => zoom(1.5), !media)}
          {tool(
            'Save',
            saving ? <LoaderCircle className="mv-spin" /> : <Download />,
            () => void save(),
            saving,
          )}
          {typeof document.documentElement.requestFullscreen === 'function' &&
            tool(full ? 'Exit full screen (F)' : 'Full screen (F)', full ? <Shrink /> : <Expand />, onFull)}
          <button
            ref={closeButton}
            type="button"
            title="Close (Esc)"
            aria-label="Close viewer"
            onClick={onClose}
          >
            <X />
          </button>
        </div>
      </header>
      <div
        className="mv-stage"
        ref={stage}
        data-zoomed={zoomed || undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
      >
        {media ? (
          <div
            className="mv-frame"
            ref={frame}
            style={{ width: Math.floor(media.width * fit), height: Math.floor(media.height * fit) }}
          >
            <MediaView media={media} name={message.file!.name} />
          </div>
        ) : failure ? (
          <div className="mv-note" role="alert">
            <span>{failure.text}</span>
            <button type="button" onClick={retry}>
              <RotateCw size={15} /> Try again
            </button>
          </div>
        ) : (
          <div className="mv-note" role="status">
            <LoaderCircle className="mv-spin" size={26} />
            <span>{percent > 0 ? percent + '%' : 'Loading…'}</span>
          </div>
        )}
        {previous && (
          <button
            type="button"
            className="mv-step mv-previous"
            aria-label="Previous"
            title="Previous"
            onClick={previous}
          >
            <ChevronLeft />
          </button>
        )}
        {next && (
          <button type="button" className="mv-step mv-next" aria-label="Next" title="Next" onClick={next}>
            <ChevronRight />
          </button>
        )}
      </div>
      {(message.text || error) && (
        <footer className="mv-caption" role={error ? 'alert' : undefined} dir="auto">
          {error || message.text}
        </footer>
      )}
    </>
  )
}
