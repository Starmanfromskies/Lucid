// Keeps a call within what each member may send. LiveKit enforces the sources. For the picture
// size this module asks LiveKit what arrives and stops a track that stays above the limit.
import { TrackSource } from 'livekit-server-sdk'
import type { RoomServiceClient } from 'livekit-server-sdk'
import type { FeatureMap } from './features.mjs'

const { MICROPHONE, CAMERA, SCREEN_SHARE, SCREEN_SHARE_AUDIO } = TrackSource
const VIDEO = 1 // TrackType.VIDEO

/** Zero means no limit. Plain numbers, because the core sends this to its gateways. */
export type CallGrant = { sources: number[]; height: number; mbps: number }

export function grantFor(features: FeatureMap): CallGrant {
  const on = (key: keyof FeatureMap) => features[key] === 'enabled'
  const sources: number[] = [MICROPHONE]
  if (on('stream.camera')) sources.push(CAMERA)
  if (on('stream.screenShare')) {
    sources.push(SCREEN_SHARE)
    if (on('stream.systemAudio')) sources.push(SCREEN_SHARE_AUDIO)
  }
  return {
    sources,
    height: on('stream.uhd4k') ? 0 : on('stream.qhd1440') ? 1440 : on('stream.hd1080') ? 1080 : 720,
    mbps: on('stream.highBitrate') ? 0 : 8,
  }
}
const everything = (grant: CallGrant) => grant.sources.length === 4
/** The part of a LiveKit token that names the sources. Without it every source is allowed. */
export const tokenSources = (grant: CallGrant) =>
  everything(grant) ? {} : { canPublishSources: grant.sources as TrackSource[] }

const names: Record<string, number> = {
  camera: CAMERA,
  microphone: MICROPHONE,
  screen_share: SCREEN_SHARE,
  screen_share_audio: SCREEN_SHARE_AUDIO,
}
/** A token from before a role change may still name sources that are locked now. */
export function tokenFits(video: { canPublishSources?: unknown } | undefined, grant: CallGrant) {
  if (everything(grant)) return true
  const listed = video?.canPublishSources
  if (!Array.isArray(listed) || !listed.length) return false
  return listed.every((s) => grant.sources.includes(typeof s === 'string' ? (names[s] ?? 0) : Number(s)))
}

function parseGrant(value: any): CallGrant | null {
  if (!value || !Array.isArray(value.sources)) return null
  return {
    sources: value.sources.filter((s: unknown) => Number.isInteger(s)),
    height: Number(value.height) || 0,
    mbps: Number(value.mbps) || 0,
  }
}

/** A layer that arrives has an SSRC. Before that its size is only an announcement. */
type Layer = { bitrate: number; width?: number; height?: number; ssrc?: number }
type Track = {
  sid: string
  type: number
  source: number
  muted: boolean
  width: number
  height: number
  layers?: Layer[]
  codecs?: { layers?: Layer[] }[]
}
/**
 * Expects a track from the live call, see `measure`. There LiveKit has replaced the announced size
 * of a screen share with the one in the video. The size of a camera and every bitrate stay the ones
 * the sender announced. Area allows for ultrawide and 16:10 screens. The next higher preset is
 * always outside.
 */
export function exceeds(track: Track, grant: CallGrant) {
  if (track.type !== VIDEO || track.muted) return false
  const streams = [track.layers ?? [], ...(track.codecs ?? []).map((c) => c.layers ?? [])]
  if (grant.height) {
    const area = grant.height * ((grant.height * 16) / 9) * 1.35
    const large = (p: { width?: number; height?: number }) => (p.width ?? 0) * (p.height ?? 0) > area
    if (large(track) || streams.some((layers) => layers.some((l) => l.ssrc && large(l)))) return true
    // LiveKit corrects the size only when every announced layer arrives, so one that never comes
    // would hide the rest. Lucid always sends a screen as a single layer.
    if (track.source === SCREEN_SHARE && streams.some((layers) => layers.length > 1)) return true
  }
  return !!grant.mbps && streams.some((layers) => layers.some((l) => l.bitrate > grant.mbps * 1.1e6))
}

type Options = {
  rooms: Pick<RoomServiceClient, 'listParticipants' | 'updateParticipant'>
  /**
   * Asks the core again. Null when the core says that this member may not be in the room. False while
   * the answer is unknown, for example without a link to the core, which never ends a call.
   */
  access: (uid: number, cid: number) => unknown
  onStopped?: (uid: number, cid: number, grant: CallGrant) => void
  onDenied?: (uid: number, cid: number) => void
  intervalMs?: number
  /** How long a stopped member cannot publish that source again. */
  pauseMs?: number
}

export function callGuard({
  rooms,
  access,
  onStopped,
  onDenied,
  intervalMs = 8000,
  pauseMs = 60000,
}: Options) {
  type Member = {
    uid: number
    cid: number
    links: number
    grant: CallGrant
    applied: string
    strikes: Map<string, number>
    paused: { sources: number[]; until: number } | null
  }
  const members = new Map<string, Member>()

  async function apply(m: Member) {
    const paused = m.paused && m.paused.until > Date.now() ? m.paused.sources : []
    if (!paused.length) m.paused = null
    const sources = m.grant.sources.filter((s) => !paused.includes(s))
    const next = JSON.stringify(sources)
    if (next === m.applied) return
    const before = m.applied
    m.applied = next
    try {
      // LiveKit replaces all permissions together and drops tracks from a source that is now missing.
      await rooms.updateParticipant(`channel-${m.cid}`, String(m.uid), {
        permission: {
          canPublish: true,
          canSubscribe: true,
          canPublishData: true,
          canPublishSources: (sources.length === 4 ? [] : sources) as TrackSource[],
        },
      })
    } catch (e: any) {
      // Not in the room yet, or LiveKit is restarting. The next round tries again.
      m.applied = before
      if (e?.code !== 'not_found' && e?.status !== 404)
        console.warn('LiveKit permission update failed.', e?.code)
    }
  }

  /**
   * `listParticipants` and `getParticipant` read a stored copy that keeps the announced size. The
   * answer to an update comes from the live call, and one without values changes nothing there.
   */
  async function liveTracks(m: Member) {
    try {
      return (await rooms.updateParticipant(`channel-${m.cid}`, String(m.uid), {})).tracks
    } catch (e: any) {
      if (e?.code !== 'not_found' && e?.status !== 404) console.warn('LiveKit call check failed.', e?.code)
      return []
    }
  }

  async function measure(cid: number, limited: Member[]) {
    // An empty room is gone for LiveKit.
    const people = await rooms.listParticipants(`channel-${cid}`).catch(() => [])
    for (const m of limited) {
      const listed = people.find((p) => p.identity === String(m.uid))?.tracks ?? []
      const sending = listed.some((t) => Number(t.type) === VIDEO && !t.muted)
      const tracks = (sending ? await liveTracks(m) : []) as unknown as Track[]
      const over = tracks.filter((t) => exceeds(t, m.grant))
      const strikes = new Map(over.map((t) => [t.sid, (m.strikes.get(t.sid) ?? 0) + 1]))
      m.strikes = strikes
      // The first frames can still have the size of the monitor. Only a second reading counts.
      const stop = over.filter((t) => strikes.get(t.sid)! > 1)
      if (!stop.length) continue
      const sources = new Set(stop.map((t) => t.source))
      if (sources.has(SCREEN_SHARE)) sources.add(SCREEN_SHARE_AUDIO)
      m.paused = { sources: [...sources], until: Date.now() + pauseMs }
      m.strikes = new Map()
      await apply(m)
      onStopped?.(m.uid, m.cid, m.grant)
    }
  }

  let running: Promise<void> | null = null
  let again = false
  async function round() {
    await Promise.all(
      [...members].map(async ([key, m]) => {
        if (m.links <= 0) {
          if (!m.paused || m.paused.until <= Date.now()) members.delete(key)
          return
        }
        const answer = await access(m.uid, m.cid)
        if (answer === null && m.links > 0) return onDenied?.(m.uid, m.cid)
        const grant = parseGrant((answer as any)?.grant)
        if (grant) m.grant = grant
        if (m.links > 0) await apply(m)
      }),
    )
    const groups = new Map<number, Member[]>()
    for (const m of members.values())
      if (m.links > 0 && (m.grant.height || m.grant.mbps))
        groups.set(m.cid, [...(groups.get(m.cid) ?? []), m])
    for (const [cid, limited] of groups) await measure(cid, limited)
  }
  /** Reads every grant again now instead of at the next interval. */
  function refresh(): Promise<void> {
    if (running) {
      again = true
      return running
    }
    running = round()
      .catch((e) => console.warn('Call check failed.', e?.code || e?.name))
      .finally(() => {
        running = null
        if (again) {
          again = false
          void refresh()
        }
      })
    return running
  }
  const timer = setInterval(() => members.size && refresh(), intervalMs)
  timer.unref()

  return {
    /** Call for each accepted signaling connection. Returns the function that ends it. */
    enter(uid: number, cid: number, value: unknown, video?: { canPublishSources?: unknown }) {
      const grant = parseGrant(value)
      // A core before 1.0.50 sends no grant. Its members keep every source.
      if (!grant) return () => {}
      const key = uid + '/' + cid
      const m: Member = members.get(key) ?? {
        uid,
        cid,
        links: 0,
        grant,
        applied: '',
        strikes: new Map(),
        paused: null,
      }
      m.links++
      m.grant = grant
      // The token brings its own permissions. Only a narrower one needs an update after joining.
      const named = video?.canPublishSources
      const count = Array.isArray(named) && named.length ? named.length : 4
      m.applied = count === grant.sources.length ? JSON.stringify(grant.sources) : ''
      members.set(key, m)
      return () => {
        // A pause outlives the connection, so joining again does not lift it.
        if (--m.links <= 0 && !m.paused) members.delete(key)
      }
    },
    refresh,
    stop: () => clearInterval(timer),
  }
}
