import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { Song } from './model'
import { changed } from './roomPlayer'
import { api } from './api'

// The page's view of this member's Spotify. Sign-in, tokens and requests live in the desktop process.
type View = {
  status: SpotifyStatus
  player: SpotifyPlayer | null
  sharing: boolean
  // The Lucid owner sets up the Spotify app once.
  owner: boolean
}
const nothing: SpotifyStatus = { state: 'off', name: '', problem: '' }
let view: View = { status: nothing, player: null, sharing: true, owner: false }
let user = 0
let refresh: () => Promise<unknown> = async () => {}
const listeners = new Set<() => void>()
function set(next: Partial<View>) {
  view = { ...view, ...next }
  listeners.forEach((fn) => fn())
}
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function useSpotify() {
  return useSyncExternalStore(subscribe, () => view)
}

const shareKey = () => 'lucid.spotify.share.' + user
/** Whether friends and server members see the current song. */
export function setSharing(on: boolean) {
  localStorage.setItem(shareKey(), String(on))
  set({ sharing: on })
}

/** Runs one action and turns its answer into a value or an error with a readable text. */
async function run<T>(answer?: SpotifyAnswer<T>): Promise<T> {
  if (!answer) throw Error('Spotify needs the Lucid desktop app.')
  const result = await answer
  if (result.error !== undefined) throw Error(result.error)
  return result.value
}
const bridge = () => window.drift.spotify
export const spotifyConnect = () => run(bridge()?.connect())
export const spotifyFind = (again: boolean) => run(bridge()?.find(again))
export const spotifyFindStop = () => run(bridge()?.findStop())
export const spotifyCancel = () => run(bridge()?.cancel())
export const spotifyDisconnect = () => run(bridge()?.disconnect())
export const spotifyPlay = (item?: Parameters<SpotifyBridge['play']>[0]) => run(bridge()?.play(item))
export const spotifyPause = () => run(bridge()?.pause())
export const spotifySeek = (position: number) => run(bridge()?.seek(position))
export const spotifyNext = () => run(bridge()?.next())
export const spotifyPrevious = () => run(bridge()?.previous())

/** Saves the app for everybody and goes straight on to the owner's own sign-in. */
export async function setupSpotify(clientId: string) {
  const id = clientId.toLowerCase()
  await api('spotifyApp', { clientId: id })
  await refresh()
  await run(bridge()?.open(user, id))
  // The account card shows how this goes on.
  void spotifyConnect().catch(() => {})
}

export const songLink = (song: Song) => 'https://open.spotify.com/' + song.kind + '/' + song.id

const covers = new Map<string, Promise<string>>()
/** A cover as an object URL. Pictures come through the desktop process, because pages reach only Lucid. */
export function coverURL(url: string) {
  let found = covers.get(url)
  if (!found) {
    found = run(bridge()?.cover(url)).then(({ bytes, mime }) =>
      URL.createObjectURL(new Blob([bytes], { type: mime })),
    )
    found.catch(() => covers.delete(url))
    covers.set(url, found)
    if (covers.size > 80) {
      const [oldest, picture] = covers.entries().next().value!
      covers.delete(oldest)
      // An image that already shows this cover keeps it.
      void picture.then((link) => setTimeout(() => URL.revokeObjectURL(link), 60000)).catch(() => {})
    }
  }
  return found
}

// While a room listens together, the song is read more often.
let together = 0
const togetherListeners = new Set<() => void>()
export function useListeningTogether(active: boolean) {
  useEffect(() => {
    if (!active) return
    together++
    togetherListeners.forEach((fn) => fn())
    return () => {
      together--
      togetherListeners.forEach((fn) => fn())
    }
  }, [active])
}

/** Connects the desktop process with this account and announces the current song. */
function useSpotifyAccount(
  me: number | undefined,
  clientId: string | undefined,
  online: boolean,
  send: (value: unknown) => void,
) {
  const { status, player, sharing } = useSpotify()
  const live = useSyncExternalStore(
    (fn) => {
      togetherListeners.add(fn)
      return () => {
        togetherListeners.delete(fn)
      }
    },
    () => together > 0,
  )
  useEffect(() => {
    const spotify = bridge()
    if (!me || !spotify) return
    user = me
    set({ status: nothing, player: null, sharing: localStorage.getItem(shareKey()) !== 'false' })
    let ended = false
    const stops = [
      spotify.onStatus((status) => set({ status })),
      spotify.onPlayer((player) => set({ player })),
    ]
    void run(spotify.open(me, clientId ?? ''))
      .then((status) => {
        if (!ended) set({ status })
      })
      .catch(() => {})
    return () => {
      ended = true
      stops.forEach((stop) => stop())
    }
  }, [me, clientId])
  const connected = !!clientId && status.state === 'connected'
  const mode = !connected ? 'off' : live ? 'live' : sharing ? 'presence' : 'off'
  useEffect(() => {
    void bridge()?.watch(mode)
  }, [mode])

  const told = useRef<{ id: string; playing: boolean; startedAt: number } | undefined>(undefined)
  useEffect(() => {
    // A new connection to the server starts without a song.
    if (!online) told.current = undefined
  }, [online])
  useEffect(() => {
    if (!online) return
    const track = connected && sharing && player?.playing && !player.private ? player.track : null
    if (!track) {
      if (told.current) send({ type: 'listening', track: null })
      told.current = undefined
      return
    }
    const next = { id: track.id, playing: true, startedAt: player!.at - player!.position }
    if (!changed(told.current, next)) return
    told.current = next
    const position = Math.min(track.duration, Math.max(0, Math.round(Date.now() - next.startedAt)))
    send({ type: 'listening', track: { ...track, position } })
  }, [online, connected, sharing, player, send])
}

/** Keeps the connection of the signed-in member. Separate, so a new position redraws nothing else. */
export function SpotifySync(props: {
  me?: number
  clientId?: string
  online: boolean
  send: (value: unknown) => void
  owner: boolean
  refresh: () => Promise<unknown>
}) {
  useEffect(() => {
    refresh = props.refresh
  }, [props.refresh])
  useEffect(() => set({ owner: props.owner }), [props.owner])
  useSpotifyAccount(props.me, props.clientId, props.online, props.send)
  return null
}
