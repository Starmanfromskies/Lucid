import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRightLeft, Check, Hash, Settings, UserPlus, Volume2 } from 'lucide-react'
import type { Channel, Server, User } from './model'
import { api } from './api'
import { Avatar } from './Avatar'
import './menu.css'
import './channels.css'

export type ChannelAnchor = { id: number; x: number; y: number; row: HTMLElement }
export function useMix(uid?: number) {
  const key = 'lucid.mix.' + uid
  const [values, set] = useState<Record<string, number>>({})
  const persistTimer = useRef(0)
  useEffect(() => {
    window.clearTimeout(persistTimer.current)
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
      set(
        Object.fromEntries(
          Object.entries(saved).filter(([, n]) => typeof n === 'number' && n >= 0 && n <= 200),
        ) as Record<string, number>,
      )
    } catch {
      set({})
    }
    return () => window.clearTimeout(persistTimer.current)
  }, [key])
  const change = useCallback(
    (id: string, value: number) => {
      set((prev) => {
        if (prev[id] === value) return prev
        const next = { ...prev, [id]: value }
        window.clearTimeout(persistTimer.current)
        persistTimer.current = window.setTimeout(() => {
          try {
            localStorage.setItem(key, JSON.stringify(next))
          } catch {
            /* Session mix remains usable. */
          }
        }, 180)
        return next
      })
    },
    [key],
  )
  return [values, change] as const
}
export function SidebarGrip() {
  const [width, setWidth] = useState(Number(localStorage.getItem('lucid.sidebar')) || 0)
  const drag = useRef<number>(0)
  function resize(n: number) {
    const size = n ? Math.max(206, Math.min(420, n)) : 0
    setWidth(size)
    localStorage.setItem('lucid.sidebar', String(size))
  }
  return (
    <div
      role="separator"
      aria-label="Channel sidebar width"
      aria-orientation="vertical"
      aria-valuemin={206}
      aria-valuemax={420}
      aria-valuenow={width || 240}
      tabIndex={0}
      className="channel-grip"
      ref={(node) => {
        if (node) node.parentElement!.style.width = width ? 'min(' + width + 'px, 32vw)' : ''
      }}
      onPointerDown={(e) => {
        drag.current = e.currentTarget.parentElement!.getBoundingClientRect().left
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(Math.round(e.clientX - drag.current))
      }}
      onDoubleClick={() => resize(0)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault()
          resize(e.currentTarget.parentElement!.offsetWidth + (e.key === 'ArrowRight' ? 10 : -10))
        } else if (e.key === 'Home') resize(0)
      }}
    />
  )
}
export function ChannelMenu({
  anchor,
  channel,
  server,
  me,
  users,
  master,
  change,
  edit,
  close,
}: {
  anchor: ChannelAnchor
  channel: Channel
  server: Server
  me: number
  users: User[]
  master: number
  change: (n: number) => void
  edit: () => void
  close: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [mode, pick] = useState<'inviteVoice' | 'moveVoice'>()
  const [sent, mark] = useState<number[]>([])
  const [error, setError] = useState('')
  const [busy, work] = useState(false)
  const role = (id: number) => server.members.find((m) => m.userId === id)?.role
  const manager = ['admin', 'owner'].includes(role(me) ?? '')
  const eligible = users.filter(
    (u) =>
      u.online &&
      u.id !== me &&
      role(u.id) &&
      u.voiceId !== channel.id &&
      (mode !== 'moveVoice' ||
        (server.channels.some((c) => c.type === 'voice' && c.id === u.voiceId) &&
          role(u.id) !== 'owner' &&
          (role(me) === 'owner' || role(u.id) === 'member'))),
  )
  useLayoutEffect(() => {
    const el = ref.current!
    const place = () => {
      el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, anchor.x)) + 'px'
      el.style.top = Math.max(36, Math.min(innerHeight - el.offsetHeight - 8, anchor.y)) + 'px'
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(el)
    el.focus()
    return () => observer.disconnect()
  }, [anchor, mode])
  useEffect(() => {
    const click = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    window.addEventListener('pointerdown', click, true)
    return () => window.removeEventListener('pointerdown', click, true)
  }, [close])
  function select(m?: typeof mode) {
    pick(m)
    mark([])
    setError('')
  }
  async function act(u: User) {
    if (!mode || busy) return
    work(true)
    setError('')
    try {
      await api(mode, { channelId: channel.id, userId: u.id, from: u.voiceId })
      mark((s) => [...s, u.id])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      work(false)
    }
  }
  const voice = channel.type === 'voice'
  const inside = users.filter((u) => u.voiceId === channel.id).length
  return (
    <div
      className="lm ch-menu"
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-label="Channel actions"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          if (mode) select()
          else {
            close()
            anchor.row.focus()
          }
        }
      }}
    >
      <header className="lm-head">
        {mode ? (
          <button className="lm-back" aria-label="Back" onClick={() => select()}>
            <ArrowLeft />
          </button>
        ) : (
          <span className="lm-badge" aria-hidden>
            {voice ? <Volume2 /> : <Hash />}
          </span>
        )}
        <div>
          <strong dir="auto">{channel.name}</strong>
          <small>
            {mode === 'moveVoice'
              ? 'Move people here'
              : mode
                ? 'Invite people'
                : !voice
                  ? 'Text room'
                  : inside
                    ? inside + ' inside'
                    : 'Empty voice room'}
          </small>
        </div>
      </header>
      {mode ? (
        <>
          {!eligible.length && <p className="lm-note">Nobody is available right now.</p>}
          {eligible.map((u) => (
            <button
              className="lm-item"
              key={u.id}
              disabled={busy || sent.includes(u.id)}
              onClick={() => act(u)}
            >
              <Avatar user={u} size={25} />
              <span>{u.displayName}</span>
              {sent.includes(u.id) ? <Check /> : mode === 'moveVoice' ? <ArrowRightLeft /> : <UserPlus />}
            </button>
          ))}
          {sent.length > 0 && (
            <p className="lm-note" role="status">
              {mode === 'moveVoice' ? 'Move requested' : 'Invitation sent'} · {sent.length}
            </p>
          )}
          {error && (
            <p className="lm-note" role="alert">
              {error}
            </p>
          )}
        </>
      ) : (
        <>
          {voice && (
            <>
              <label className="lm-volume">
                Room volume <output>{master}%</output>
                <input
                  type="range"
                  aria-label="Channel volume"
                  min={0}
                  max={200}
                  value={master}
                  onDoubleClick={() => change(100)}
                  onChange={(e) => change(e.currentTarget.valueAsNumber)}
                />
              </label>
              <button className="lm-item" onClick={() => select('inviteVoice')}>
                <UserPlus />
                Invite members
              </button>
              {manager && (
                <button className="lm-item" onClick={() => select('moveVoice')}>
                  <ArrowRightLeft />
                  Move members here
                </button>
              )}
            </>
          )}
          <button className="lm-item" onClick={edit}>
            <Settings />
            Channel settings
          </button>
        </>
      )}
    </div>
  )
}
