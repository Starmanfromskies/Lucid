import type { RoomPlayer } from './model'
import { correction, positionAt } from './roomPlayer'
import { serverNow } from './serverClock'
import { trackURL } from './trackCache'

type Output = { deafened: boolean; output: string; volume: number }
export type MusicState = 'idle' | 'loading' | 'playing' | 'failed'

/** Plays what the core announces for a room, at the position of the core's clock. */
export function createRoomMusic(onState: (state: MusicState) => void) {
  const audio = new Audio()
  audio.preload = 'auto'
  let player: Extract<RoomPlayer, { source: 'music' }> | undefined
  let output: Output = { deafened: false, output: '', volume: 1 }
  let loaded = 0
  let wanted = 0
  let sink: string | undefined
  let state: MusicState = 'idle'
  let timer = 0
  let retry = 0
  let closed = false

  function tell(next: MusicState) {
    if (state !== next && !closed) onState((state = next))
  }
  function unload() {
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
    loaded = wanted = 0
  }
  async function load(id: number) {
    wanted = id
    audio.pause()
    tell('loading')
    try {
      const url = await trackURL(id)
      if (closed || wanted !== id) return
      audio.src = url
      loaded = id
      step()
    } catch {
      if (closed || wanted !== id) return
      tell('failed')
      // The connection may be back in a moment. Until then the room goes on without this member.
      window.clearTimeout(retry)
      retry = window.setTimeout(() => {
        if (!closed && wanted === id && loaded !== id) void load(id)
      }, 8000)
    }
  }
  function step() {
    window.clearTimeout(timer)
    if (closed || !player) return
    let wait = 1000
    if (loaded === player.current.trackId) {
      const position = positionAt(player, serverNow())
      const length = Number.isFinite(audio.duration) ? audio.duration * 1000 : player.current.duration
      if (player.startedAt === null || position >= length) {
        if (!audio.paused) audio.pause()
      } else if (position < 0) {
        // The next song is ready before its start.
        if (!audio.paused) audio.pause()
        if (audio.currentTime) audio.currentTime = 0
        wait = -position
      } else {
        const { seek, rate } = correction(audio.currentTime * 1000, position)
        if (seek && !audio.seeking) audio.currentTime = position / 1000
        audio.playbackRate = rate
        if (audio.paused)
          void audio.play().then(
            () => tell('playing'),
            () => {},
          )
      }
      if (player.startedAt === null) tell('playing')
    }
    timer = window.setTimeout(step, wait)
  }
  audio.addEventListener('error', () => {
    if (loaded) tell('failed')
  })

  return {
    update(next: RoomPlayer | undefined) {
      const music = next?.source === 'music' ? next : undefined
      player = music
      if (!music) {
        window.clearTimeout(timer)
        if (loaded || wanted) unload()
        tell('idle')
        return
      }
      const id = music.current.trackId
      if (loaded !== id && wanted !== id) void load(id).then(() => preload())
      else step()
      function preload() {
        const following = music!.queue[0]
        if (following && player === music) void trackURL(following.trackId).catch(() => {})
      }
      if (loaded === id) preload()
    },
    setOutput(next: Output) {
      output = next
      audio.muted = output.deafened
      audio.volume = Math.max(0, Math.min(1, output.volume))
      if (sink !== output.output) {
        sink = output.output
        // An unplugged device leaves the music on the default speakers.
        void audio.setSinkId?.(sink).catch(() => audio.setSinkId?.('').catch(() => {}))
      }
    },
    close() {
      closed = true
      window.clearTimeout(timer)
      window.clearTimeout(retry)
      unload()
    },
  }
}
