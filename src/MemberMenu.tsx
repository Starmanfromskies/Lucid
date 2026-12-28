import { Activity } from './activity'
import { ListeningCard } from './SongLine'
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import {
  Ban,
  Check,
  ChevronRight,
  Copy,
  Crown,
  Gem,
  Hash,
  MessageCircle,
  Mic,
  Shield,
  UserMinus,
  UserPlus,
  UserRound,
  UserX,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { Avatar, DisplayName, Picture, lightColor } from './Avatar'
import { ProfileBanner, themes } from './ProfileArt'
import type { Role, State, User } from './model'
import './member-menu.css'

export type MemberAnchor = {
  uid: number
  serverId?: number
  row: HTMLElement
  x: number
  y: number
  keyboard: boolean
}

type Props = {
  anchor: MemberAnchor
  user: User
  speaking: boolean
  role?: Role
  state: State
  canRemove: boolean
  // Undefined when the server is older than 1.0.7 and has no blocking.
  blocked?: boolean
  volume?: number
  restore: number
  onVolume: (value: number) => void
  close: () => void
  onOpen: (panel: 'profile' | 'user' | 'kick') => void
  onAction: (name: 'dm' | 'friend' | 'unfriend' | 'block', fields: Record<string, unknown>) => void
  audioSettings: () => void
}

export default function MemberMenu({
  anchor,
  user,
  speaking,
  role,
  state,
  canRemove,
  blocked,
  volume,
  restore,
  onVolume,
  close,
  onOpen,
  onAction,
  audioSettings,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [copied, mark] = useState<'username' | 'id' | 'error'>()
  const [confirmBlock, setConfirmBlock] = useState(false)
  const dismiss = useRef(close)
  dismiss.current = close
  const me = user.id === state.me
  const friend = state.friends.includes(user.id)
  const incoming = state.incoming.includes(user.id)
  const outgoing = state.outgoing.includes(user.id)
  const accent = lightColor(user.accent || themes[0][1])
  const style = { '--pc-accent': accent, '--pc-base': user.color || themes[0][2] } as CSSProperties

  useLayoutEffect(() => {
    // The top layer keeps the card reachable even on a full-screen tile.
    const panel = ref.current!
    panel.showPopover()
    const position = () => {
      const { offsetWidth: w, offsetHeight: h } = panel
      const { x, y, row } = anchor
      const bounds = row.matches('.speaker, .person') ? row.getBoundingClientRect() : undefined
      const right = bounds?.right ?? x
      const side = right + w + 16 <= innerWidth ? right + 8 : (bounds?.left ?? x) - w - 8
      panel.style.left = Math.max(8, Math.min(side, innerWidth - w - 8)) + 'px'
      const top = bounds ? bounds.top + bounds.height / 2 - 84 : y + 6
      panel.style.top =
        Math.max(document.fullscreenElement ? 8 : 44, Math.min(top, innerHeight - h - 8)) + 'px'
    }
    const observer = new ResizeObserver(position)
    observer.observe(panel)
    position()
    const focus = anchor.keyboard ? panel.querySelector<HTMLElement>('.member-actions button') : panel
    focus?.focus({ preventScroll: true })
    const leave = () => dismiss.current()
    const outside = (e: Event) => {
      if (!panel.contains(e.target as Node)) leave()
    }
    const scroll = (e: Event) => {
      // Incoming chat can scroll while a user is adjusting a sidebar speaker.
      if (e.target instanceof Node && e.target.contains(anchor.row)) leave()
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('focusin', outside, true)
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', position)
    window.addEventListener('blur', leave)
    document.addEventListener('fullscreenchange', leave)
    return () => {
      observer.disconnect()
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('focusin', outside, true)
      window.removeEventListener('scroll', scroll, true)
      window.removeEventListener('resize', position)
      window.removeEventListener('blur', leave)
      document.removeEventListener('fullscreenchange', leave)
      if (panel.matches(':popover-open')) panel.hidePopover()
    }
  }, [anchor])

  function keydown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      e.preventDefault()
      if (confirmBlock) return cancelBlock()
      close()
      const source = anchor.row.matches('button') ? anchor.row : anchor.row.querySelector('button')
      source?.focus({ preventScroll: true })
      return
    }
    if (e.target instanceof HTMLInputElement) return
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const actions = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)'))
    const i = actions.indexOf(e.target as HTMLElement)
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? actions.length - 1
          : e.key === 'ArrowDown'
            ? i + 1
            : i < 0
              ? actions.length - 1
              : i - 1
    actions[(next + actions.length) % actions.length]?.focus()
  }
  async function copy(key: 'username' | 'id') {
    try {
      await window.drift.copy(key === 'username' ? user.username : String(user.id))
      mark(key)
    } catch {
      mark('error')
    }
  }
  // The confirmation replaces the focused button, so focus returns to the card.
  function cancelBlock() {
    setConfirmBlock(false)
    ref.current?.focus({ preventScroll: true })
  }
  function activate(fn: () => void) {
    if (document.fullscreenElement) void document.exitFullscreen()
    fn()
  }
  const profile = () => activate(() => onOpen(me ? 'profile' : 'user'))
  return (
    <div
      ref={ref}
      popover="manual"
      role="dialog"
      aria-label={user.displayName + ' options'}
      className="member-menu"
      tabIndex={-1}
      style={style}
      onKeyDown={keydown}
      onContextMenu={(e) => e.preventDefault()}
    >
      <header className="member-card">
        <div className="member-cover">
          <ProfileBanner user={user} />
        </div>
        <div className="member-info">
          {user.background && <Picture picture={user.background} className="pc-image member-wall" />}
          <div className="member-summary">
            <span className="member-avatar">
              <Avatar user={user} size={56} speaking={speaking} />
              <i title={user.online ? 'Online' : 'Offline'} data-online={user.online} />
            </span>
            <div className="member-badges">
              {blocked && (
                <span className="member-blocked">
                  <Ban size={12} />
                  Blocked
                </span>
              )}
              {user.vip && (
                <span>
                  <Gem size={12} />
                  VIP
                </span>
              )}
              {role === 'owner' && <Crown aria-label="Owner" size={15} />}
              {role === 'admin' && <Shield aria-label="Admin" size={15} />}
            </div>
          </div>
          <div className="member-name">
            <DisplayName user={user} />
          </div>
          <button
            className="member-handle"
            onClick={() => copy('username')}
            title="Copy username"
            aria-label="Copy username"
          >
            <span>@{user.username}</span>
            {copied === 'username' ? <Check size={13} /> : <Copy size={12} />}
          </button>
          {(user.game || (!user.online && user.lastSeen)) && (
            <div className="game-detail">
              <Activity user={user} detail />
            </div>
          )}
          <ListeningCard user={user} />
          {user.status && (
            <p title={user.status} dir="auto">
              {user.status}
            </p>
          )}
        </div>
      </header>
      <div className="member-actions">
        {!me && !blocked && (
          <button onClick={() => activate(() => onAction('dm', { userId: user.id }))}>
            <MessageCircle />
            Message
          </button>
        )}
        <button onClick={profile}>
          <UserRound />
          View profile
          <ChevronRight className="member-more" />
        </button>
        {me && (
          <button onClick={() => activate(audioSettings)}>
            <Mic />
            Microphone and speakers
          </button>
        )}
        {volume !== undefined && (
          <section className="member-audio">
            <div>
              <button aria-pressed={!volume} onClick={() => onVolume(volume === 0 ? restore : 0)}>
                {volume === 0 ? <VolumeX /> : <Volume2 />}
                {volume === 0 ? 'Unmute for me' : 'Mute for me'}
              </button>
              <output>{volume}%</output>
            </div>
            <input
              type="range"
              min="0"
              max="200"
              step="1"
              value={volume}
              aria-label="User volume"
              aria-valuetext={volume + '%'}
              onChange={(e) => onVolume(e.currentTarget.valueAsNumber)}
            />
          </section>
        )}
        {!me && !blocked && !friend && !outgoing && (
          <button onClick={() => onAction('friend', { username: user.username })}>
            <UserPlus />
            {incoming ? 'Accept request' : 'Add friend'}
          </button>
        )}
        {!me && !blocked && (incoming || outgoing || friend) && (
          <button onClick={() => onAction('unfriend', { userId: user.id })}>
            <UserMinus />
            {incoming ? 'Decline request' : outgoing ? 'Cancel request' : 'Remove friend'}
          </button>
        )}
        <button onClick={() => copy('id')}>
          {copied === 'id' ? <Check /> : <Hash />}
          {copied === 'id' ? 'User ID copied' : 'Copy user ID'}
        </button>
        {!me && blocked === true && (
          <button onClick={() => onAction('block', { userId: user.id, block: false })}>
            <Ban />
            Unblock
          </button>
        )}
        {!me && blocked === false && !confirmBlock && (
          <button className="member-remove" onClick={() => setConfirmBlock(true)}>
            <Ban />
            Block…
          </button>
        )}
        {!me && blocked === false && confirmBlock && (
          <section className="member-confirm" role="group" aria-label={'Block ' + user.displayName}>
            <p>
              They can’t message you, call you or send you friend requests. Any friendship between you ends.
            </p>
            <div>
              <button autoFocus onClick={cancelBlock}>
                Cancel
              </button>
              <button
                className="member-remove"
                onClick={() => onAction('block', { userId: user.id, block: true })}
              >
                <Ban />
                Block
              </button>
            </div>
          </section>
        )}
        {canRemove && !me && (
          <button className="member-remove" onClick={() => activate(() => onOpen('kick'))}>
            <UserX />
            Remove from server…
          </button>
        )}
        {copied === 'error' && <small role="alert">Could not copy to the clipboard.</small>}
      </div>
    </div>
  )
}
