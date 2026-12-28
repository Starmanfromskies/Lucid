// The timing of music that a whole room hears. Pure functions, so the tests can run them.

/** `startedAt` is the moment of position 0 on the core's clock. It is null while paused at `position`. */
export type Timeline = { startedAt: number | null; position: number }

/** Milliseconds into the song. Negative just before a song starts. */
export function positionAt({ startedAt, position }: Timeline, now: number) {
  return startedAt === null ? position : now - startedAt
}

export type ClockSample = { offset: number; trip: number }
/** The core's clock minus the local one. The fastest answer has the smallest possible error. */
export function clockSample(sent: number, server: number, received: number): ClockSample {
  return { offset: server - (sent + received) / 2, trip: received - sent }
}
export function bestOffset(samples: ClockSample[]) {
  return samples.reduce<ClockSample | undefined>((a, b) => (a && a.trip <= b.trip ? a : b), undefined)?.offset
}

/** How far off a player may be before it jumps. Below that it catches up by playing slightly faster. */
const JUMP = 900
const CLOSE_ENOUGH = 45
export function correction(actual: number, wanted: number): { seek: boolean; rate: number } {
  const late = wanted - actual
  if (Math.abs(late) > JUMP) return { seek: true, rate: 1 }
  if (Math.abs(late) < CLOSE_ENOUGH) return { seek: false, rate: 1 }
  // 3 percent at most. Nobody hears that, and it closes the largest gap in half a minute.
  return { seek: false, rate: 1 + Math.max(-0.03, Math.min(0.03, late / 6000)) }
}

export type Following = {
  room: Timeline & { track: { id: string; title: string; duration: number } }
  own: { track: { id: string; title: string } | null; playing: boolean; position: number; at: number } | null
  /** The core's time now, and the same moment on the clock of `own.at`. */
  now: number
  localNow: number
  /** The room song and state that this member's Spotify was last told to play. */
  applied: string
  appliedAt: number
}
/** Spotify needs this long until its answers show the result of a command. */
const SETTLE = 9000
const FAR = 3500
export const roomKey = (room: Following['room']) =>
  room.track.id + (room.startedAt === null ? ' paused' : ' playing')

/** What a follower's Spotify should do next. 'leave' means that the member took over themselves. */
export function follow(f: Following): 'play' | 'pause' | 'seek' | 'leave' | null {
  const { room, own } = f
  const wanted = positionAt(room, f.now)
  // The leader's next song arrives within seconds. Do not restart one that has just ended.
  if (room.startedAt !== null && wanted > room.track.duration - 1500) return null
  if (f.applied !== roomKey(room)) return room.startedAt === null ? 'pause' : 'play'
  if (!own || f.localNow - f.appliedAt < SETTLE || own.at < f.appliedAt + SETTLE / 2) return null
  // Spotify can answer with another edition of the same song for this country.
  const same = own.track && (own.track.id === room.track.id || own.track.title === room.track.title)
  if (room.startedAt === null) return own.playing ? 'leave' : null
  if (!same || !own.playing) return 'leave'
  const actual = own.position + (f.localNow - own.at)
  return Math.abs(actual - wanted) > FAR ? 'seek' : null
}

/** Whether the leader has to announce their Spotify again. */
export function changed(
  before: { id: string; playing: boolean; startedAt: number } | undefined,
  next: { id: string; playing: boolean; startedAt: number },
) {
  return (
    !before ||
    before.id !== next.id ||
    before.playing !== next.playing ||
    (next.playing && Math.abs(before.startedAt - next.startedAt) > 1500)
  )
}

/** "Artist - Title.mp3" is how most downloaded songs are named. */
export function songName(file: string) {
  const name = file
    .replace(/\.[^.]{1,5}$/, '')
    .replace(/_/g, ' ')
    // A track number, but not the start of "99 Problems".
    .replace(/^(?:0\d\b|\d{1,3}\s*[.)-])[\s.)-]*(?=\S)/, '')
    .trim()
  const parts = name.split(/\s+[-–—]\s+/)
  return parts.length > 1
    ? { artist: parts[0].slice(0, 200), title: parts.slice(1).join(' - ').slice(0, 200) }
    : { artist: '', title: (name || 'Song').slice(0, 200) }
}

export function clockText(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  const two = (n: number) => String(n).padStart(2, '0')
  return h ? h + ':' + two(m) + ':' + two(s) : m + ':' + two(s)
}
