import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { User } from './model'
import { Gamepad2 } from 'lucide-react'
import { SongLine } from './SongLine'
type RecordEntry = { name: string; seconds: number; last: number }
type GameConfig = { enabled: boolean; custom: Record<string, string> }
const configKey = (id: number) => 'lucid.game.config.' + id
const logKey = (id: number) => 'lucid.game.history.' + id
export function gameConfig(id: number): GameConfig {
  try {
    return JSON.parse(localStorage.getItem(configKey(id)) || 'null') ?? { enabled: true, custom: {} }
  } catch {
    return { enabled: true, custom: {} }
  }
}
export function gameHistory(id: number): RecordEntry[] {
  try {
    return JSON.parse(localStorage.getItem(logKey(id)) || '[]')
  } catch {
    return []
  }
}
export function saveGameConfig(id: number, data: GameConfig) {
  localStorage.setItem(configKey(id), JSON.stringify(data))
  window.dispatchEvent(new Event('game-config'))
}
export const playtime = (seconds: number) =>
  seconds < 60
    ? '<1m'
    : (seconds >= 3600 ? Math.floor(seconds / 3600) + 'h ' : '') + Math.floor((seconds % 3600) / 60) + 'm'
export function useGames(
  uid: number | undefined,
  online: boolean,
  send: (value: unknown) => void,
  allowed = true,
  extraGames?: Record<string, string>,
) {
  const [revision, update] = useState(0)
  const current = useRef<{ name: string; total: number; since: number } | undefined>(undefined)
  const dispatch = useRef(send)
  dispatch.current = send
  const extraKey = extraGames ? JSON.stringify(extraGames) : ''
  const extraRef = useRef(extraGames)
  extraRef.current = extraGames
  useEffect(() => {
    const reload = () => update((v) => v + 1)
    window.addEventListener('game-config', reload)
    return () => window.removeEventListener('game-config', reload)
  }, [])
  useEffect(() => {
    if (!uid || !window.drift.onGame) return
    const config = gameConfig(uid)
    if (!allowed || !config.enabled) {
      current.current = undefined
      dispatch.current({ type: 'game', name: '' })
      return
    }
    let archive = gameHistory(uid)
    let last = 0
    function sample(title: string | null) {
      const name = title ?? ''
      const now = Date.now()
      const prior = current.current
      if (prior) {
        const item = archive.find((r) => r.name === prior.name)
        if (item) {
          item.seconds += Math.max(0, Math.min(20, Math.round((now - last) / 1000)))
          item.last = now
        }
      }
      if (name !== prior?.name && (name || prior)) {
        let entry = archive.find((r) => r.name === name)
        if (name && !entry) {
          entry = { name, seconds: 0, last: now }
          archive.unshift(entry)
        }
        current.current = name ? { name, total: entry!.seconds, since: now } : undefined
        dispatch.current({ type: 'game', name, total: entry?.seconds ?? 0 })
      }
      last = now
      if (name || prior) {
        archive.sort((a, b) => b.last - a.last)
        try {
          localStorage.setItem(logKey(uid!), JSON.stringify(archive))
        } catch {
          /* Keep playing when storage is full. */
        }
      }
      window.dispatchEvent(new CustomEvent('game-sample', { detail: title }))
    }
    const off = window.drift.onGame(sample)
    const mergedCustom = extraRef.current ? { ...extraRef.current, ...config.custom } : config.custom
    window.drift.trackGames(mergedCustom)
    return () => {
      off()
      window.drift.trackGames(null)
      sample('')
    }
  }, [uid, revision, allowed, extraKey])
  useEffect(() => {
    const game = current.current
    if (online && allowed && game)
      dispatch.current({
        type: 'game',
        name: game.name,
        total: game.total + Math.floor((Date.now() - game.since) / 1000),
      })
  }, [online, allowed])
}
const subscribers = new Set<() => void>()
let timer: number | undefined
function notifyActivity() {
  if (document.hidden || document.documentElement.hasAttribute('data-art-paused')) return
  subscribers.forEach((refresh) => refresh())
}
function subscribe(fn: () => void) {
  subscribers.add(fn)
  if (!timer) {
    timer = window.setInterval(notifyActivity, 30000)
    document.addEventListener('visibilitychange', notifyActivity)
  }
  return () => {
    subscribers.delete(fn)
    if (!subscribers.size) {
      clearInterval(timer)
      timer = undefined
      document.removeEventListener('visibilitychange', notifyActivity)
    }
  }
}
/** Whether <Activity> has something to show for this member. */
export const hasActivity = (user: User) => (user.online ? !!(user.game || user.listening) : !!user.lastSeen)
const tick = () => Math.floor(Date.now() / 30000)
export function Activity({ user, detail = false }: { user: User; detail?: boolean }) {
  useSyncExternalStore(subscribe, tick)
  if (!user.online && user.lastSeen) {
    const seconds = Math.max(0, (Date.now() - user.lastSeen) / 1000)
    const when =
      seconds < 60
        ? 'just now'
        : seconds < 86400
          ? (detail
              ? playtime(seconds)
              : seconds >= 3600
                ? Math.floor(seconds / 3600) + 'h'
                : Math.floor(seconds / 60) + 'm') + ' ago'
          : new Date(user.lastSeen).toLocaleDateString()
    return <span title={new Date(user.lastSeen).toLocaleString()}>Last online {when}</span>
  }
  if (!user.online) return null
  // A profile shows the song in its own card.
  const song = !detail && user.listening ? <SongLine song={user.listening} /> : null
  if (!user.game) return song
  const { name, since, total } = user.game
  const seconds = Math.max(0, Math.floor((Date.now() - since) / 1000))
  const game = (
    <span
      className="game-now"
      title={name + ' · ' + playtime(seconds) + ' this session · ' + playtime(total + seconds) + ' total'}
    >
      <Gamepad2 size={14} />
      <span>{name}</span> · {playtime(seconds)}
      {detail && ' · ' + playtime(total + seconds) + ' total'}
    </span>
  )
  return song ? (
    <span className="activity-pair">
      {song}
      {game}
    </span>
  ) : (
    game
  )
}
