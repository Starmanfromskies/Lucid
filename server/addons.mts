// Add-ons that an owner or admin installs in a server, and what plays in its voice rooms.
//
// The Music bot has no media stream of its own. The core decides which song plays and since when.
// Every client in the room downloads the file once and plays it at the position of the core's clock,
// so a gateway carries no extra audio.
//
// Spotify forbids sending the sound of one account to several listeners. The core therefore passes on
// only what the leader plays, and each member hears it from their own Spotify account. Spotify tokens
// stay on the member's PC and never reach this server.
import { mkdir, open, statfs, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import type { FeatureKey } from './features.mjs'
import type { Entitlements } from './entitlements.mts'
import type { Row, StoreContext } from './types.d.mts'

export const ADDON_FEATURES = {
  music: 'addons.musicBot',
  spotify: 'addons.spotify',
} as const satisfies Record<string, FeatureKey>
export type AddonId = keyof typeof ADDON_FEATURES

const MAX_QUEUE = 100
const MAX_TRACKS = 300
const MAX_FILE = 64 * 1024 * 1024
const MAX_LENGTH = 3 * 3600000
// A song starts this much later than announced, so slow connections do not miss its first second.
const LEAD_MS = 700
// A room that stays empty this long loses its player. A short reconnect does not.
const EMPTY_MS = 25000

const schema = `
CREATE TABLE IF NOT EXISTS server_addons (
  serverId INTEGER NOT NULL REFERENCES servers ON DELETE CASCADE,
  addon TEXT NOT NULL,
  installedBy INTEGER REFERENCES users ON DELETE SET NULL,
  installedAt INTEGER NOT NULL,
  PRIMARY KEY(serverId, addon)
);
CREATE TABLE IF NOT EXISTS music_tracks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  serverId INTEGER NOT NULL REFERENCES servers ON DELETE CASCADE,
  userId INTEGER REFERENCES users ON DELETE SET NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT '',
  duration INTEGER NOT NULL,
  size INTEGER NOT NULL,
  storageKey TEXT NOT NULL UNIQUE,
  createdAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS music_library ON music_tracks(serverId,id);
`

export type SpotifyTrack = {
  id: string
  kind: 'track' | 'episode'
  title: string
  artist: string
  album: string
  cover: string
  duration: number
}
export type Listening = SpotifyTrack & { startedAt: number }
type QueueItem = {
  id: number
  trackId: number
  title: string
  artist: string
  duration: number
  userId: number
}
/** `startedAt` is the moment of position 0 on the core's clock. It is null while paused at `position`. */
type Clock = { startedAt: number | null; position: number }
export type PublicPlayer = Clock &
  (
    | { source: 'music'; current: QueueItem; queue: QueueItem[]; repeat: boolean }
    | { source: 'spotify'; leader: number; track: SpotifyTrack }
  )
type Player = PublicPlayer & { serverId: number; emptySince: number; timer?: NodeJS.Timeout }

type Room = { id: number; serverId: number; type: string }
type Context = StoreContext & {
  entitlements: Entitlements
  /** Folder for the songs, next to the database. */
  folder: string
  config: Row
  member: (uid: number, sid: number) => string | undefined
  /** The channel when this account may enter it. */
  access: (uid: number, cid: number) => Room | undefined
  /** The account that owns this Lucid installation. */
  owner: () => number | undefined
  inRoom: (uid: number, cid: number) => boolean
  changed: () => void
}

/** Recognizes the audio formats that every Lucid client can decode. */
export function isAudio(head: Buffer) {
  const ascii = (from: number, to: number) => head.toString('latin1', from, to)
  return (
    ascii(0, 3) === 'ID3' ||
    // MPEG audio frame: 11 sync bits, then a layer and version that are not reserved.
    (head[0] === 0xff && (head[1] & 0xe0) === 0xe0 && (head[1] & 0x18) !== 0x08) ||
    ascii(0, 4) === 'OggS' ||
    ascii(0, 4) === 'fLaC' ||
    (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') ||
    ascii(4, 8) === 'ftyp' ||
    head.readUInt32BE(0) === 0x1a45dfa3
  )
}

/** Accepts only what a real Spotify answer contains, because other members see it. */
export function readSpotifyTrack(value: any): SpotifyTrack | null {
  if (!value || typeof value !== 'object') return null
  const line = (v: unknown, max: number) =>
    typeof v === 'string'
      ? v
          .replace(/[\x00-\x1f\x7f]/g, ' ')
          .trim()
          .slice(0, max)
      : ''
  const title = line(value.title, 200)
  const { id, duration } = value
  if (typeof id !== 'string' || !/^[A-Za-z0-9]{22}$/.test(id) || !title) return null
  if (!Number.isSafeInteger(duration) || duration < 1000 || duration > 24 * 3600000) return null
  const cover =
    typeof value.cover === 'string' && /^https:\/\/i\.scdn\.co\/image\/[a-f0-9]{16,64}$/.test(value.cover)
      ? value.cover
      : ''
  return {
    id,
    kind: value.kind === 'episode' ? 'episode' : 'track',
    title,
    artist: line(value.artist, 200),
    album: line(value.album, 200),
    cover,
    duration,
  }
}

export function createAddons(context: Context) {
  const { db, get, all, run, transaction, id, text, requireValue } = context
  const { entitlements, folder, config, member, access, inRoom, changed } = context
  db.exec(schema)
  const players = new Map<number, Player>()
  let lastItem = 0

  const byteLimit = (value: unknown, fallback: number) => {
    const n = Number(value)
    return value != null && value !== '' && Number.isSafeInteger(n) && n >= 0 ? n : fallback
  }
  const isManager = (uid: number, sid: number) => ['owner', 'admin'].includes(member(uid, sid) ?? '')
  const installed = (sid: number, addon: AddonId) =>
    !!get('SELECT 1 FROM server_addons WHERE serverId=? AND addon=?', sid, addon)
  const titles: Record<AddonId, string> = { music: 'Music bot', spotify: 'Spotify' }
  function needAddon(sid: number, addon: AddonId) {
    requireValue(installed(sid, addon), `${titles[addon]} is not installed in this server.`, 409)
  }

  async function removeFiles(keys: string[]) {
    for (const key of keys)
      await unlink(join(folder, key)).catch((e) => {
        if (e.code !== 'ENOENT') console.warn('Music cleanup', e.code)
      })
  }

  // --- Players -------------------------------------------------------------

  function end(cid: number) {
    const player = players.get(cid)
    if (!player) return false
    clearTimeout(player.timer)
    return players.delete(cid)
  }
  function endWhere(test: (player: Player) => boolean) {
    let ended = false
    for (const [cid, player] of players) if (test(player)) ended = end(cid) || ended
    return ended
  }
  const lengthOf = (p: Player) => (p.source === 'music' ? p.current.duration : p.track.duration)
  const positionOf = (p: Player, now = Date.now()) =>
    Math.max(0, Math.min(lengthOf(p), p.startedAt === null ? p.position : now - p.startedAt))

  // Moves on when a song ends, also while nobody touches the controls.
  function schedule(cid: number, player: Player) {
    clearTimeout(player.timer)
    if (player.source !== 'music' || player.startedAt === null) return
    const left = player.startedAt + player.current.duration - Date.now()
    player.timer = setTimeout(
      () => {
        if (players.get(cid) !== player) return
        next(cid, player, true)
        changed()
      },
      Math.max(0, left) + 150,
    )
    player.timer.unref()
  }
  function begin(cid: number, player: Player, position = 0) {
    player.position = position
    player.startedAt = Date.now() - position + LEAD_MS
    schedule(cid, player)
  }
  /** `finished` puts the song back at the end of a repeating queue. A skipped one leaves it. */
  function next(cid: number, player: Player & { source: 'music' }, finished = false) {
    if (finished && player.repeat) player.queue.push({ ...player.current, id: ++lastItem })
    const following = player.queue.shift()
    if (!following) return end(cid)
    player.current = following
    begin(cid, player)
  }
  function dropTracks(gone: (item: QueueItem) => boolean) {
    for (const [cid, player] of players) {
      if (player.source !== 'music') continue
      player.queue = player.queue.filter((item) => !gone(item))
      if (gone(player.current)) next(cid, player)
    }
  }

  function room(me: number, value: unknown) {
    const channel = access(me, id(value))
    requireValue(channel?.type === 'voice' && channel.serverId, 'Choose a voice room in a server.', 403)
    requireValue(inRoom(me, channel!.id), 'Join this voice room first.', 409)
    return channel!
  }

  function control(me: number, body: Row) {
    const channel = room(me, body.channelId)
    const { id: cid, serverId } = channel
    const player = players.get(cid)
    if (body.op === 'spotify') return share(me, channel, player, body)
    if (body.op === 'stop' && player?.source === 'spotify') {
      requireValue(
        player.leader === me || isManager(me, serverId),
        'Only the person sharing can stop it.',
        403,
      )
      return end(cid)
    }
    needAddon(serverId, 'music')
    entitlements.enforce(me, ADDON_FEATURES.music)
    if (body.op === 'add') {
      requireValue(player?.source !== 'spotify', 'Stop listening to Spotify together first.', 409)
      const track = get('SELECT * FROM music_tracks WHERE id=? AND serverId=?', id(body.trackId), serverId)
      requireValue(track, 'This song is no longer in the library.', 404)
      const item: QueueItem = {
        id: ++lastItem,
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        duration: track.duration,
        userId: me,
      }
      if (player?.source === 'music') {
        requireValue(player.queue.length < MAX_QUEUE, `The queue holds up to ${MAX_QUEUE} songs.`)
        player.queue.push(item)
        return
      }
      const created: Player = {
        source: 'music',
        serverId,
        current: item,
        queue: [],
        repeat: false,
        startedAt: null,
        position: 0,
        emptySince: 0,
      }
      players.set(cid, created)
      return begin(cid, created)
    }
    requireValue(player?.source === 'music', 'Nothing is playing in this room.', 409)
    const music = player as Player & { source: 'music' }
    switch (body.op) {
      case 'pause':
        if (music.startedAt === null) return
        music.position = positionOf(music)
        music.startedAt = null
        clearTimeout(music.timer)
        return
      case 'resume':
        if (music.startedAt === null) begin(cid, music, music.position)
        return
      case 'seek': {
        const to = body.position
        requireValue(
          Number.isSafeInteger(to) && to >= 0 && to < music.current.duration,
          'Choose a point inside the song.',
        )
        if (music.startedAt === null) music.position = to
        else begin(cid, music, to)
        return
      }
      case 'skip':
        // Two people can press skip for the same song. The second press must not skip the next one.
        if (body.itemId === undefined || body.itemId === music.current.id) next(cid, music)
        return
      case 'remove':
        music.queue = music.queue.filter((item) => item.id !== body.itemId)
        return
      case 'repeat':
        requireValue(typeof body.on === 'boolean')
        music.repeat = body.on
        return
      case 'stop':
        end(cid)
        return
      default:
        requireValue(false, 'Unknown player action.')
    }
  }

  // The leader's client reports what their own Spotify plays. Others follow with their own accounts.
  function share(me: number, channel: Room, player: Player | undefined, body: Row) {
    needAddon(channel.serverId, 'spotify')
    entitlements.enforce(me, ADDON_FEATURES.spotify)
    requireValue(player?.source !== 'music', 'Stop the music bot first.', 409)
    requireValue(
      !player || (player.source === 'spotify' && player.leader === me),
      'Someone else is already sharing Spotify here.',
      409,
    )
    const track = readSpotifyTrack(body.track)
    requireValue(track, 'Start a song in Spotify first.')
    const position = Number.isSafeInteger(body.position)
      ? Math.max(0, Math.min(body.position, track!.duration))
      : 0
    players.set(channel.id, {
      source: 'spotify',
      serverId: channel.serverId,
      leader: me,
      track: track!,
      startedAt: body.playing === false ? null : Date.now() - position,
      position,
      emptySince: 0,
    })
  }

  function publicPlayer(cid: number): PublicPlayer | undefined {
    const player = players.get(cid)
    if (!player) return
    const { serverId: _server, emptySince: _empty, timer: _timer, ...shown } = player
    return shown
  }

  // --- Installation and library --------------------------------------------

  const keysOf = (sid: number): string[] =>
    all('SELECT storageKey FROM music_tracks WHERE serverId=?', sid).map((r) => r.storageKey)

  async function install(me: number, body: Row) {
    const sid = id(body.serverId)
    const addon = body.addon as AddonId
    requireValue(Object.hasOwn(ADDON_FEATURES, String(addon)), 'Unknown add-on.')
    requireValue(typeof body.installed === 'boolean')
    requireValue(isManager(me, sid), 'Administrator access required.', 403)
    if (body.installed) {
      entitlements.enforce(me, ADDON_FEATURES[addon])
      run('INSERT OR IGNORE INTO server_addons VALUES(?,?,?,?)', sid, addon, me, Date.now())
      return
    }
    // Removing works without the feature, so a server is never stuck with an add-on.
    const keys = addon === 'music' ? keysOf(sid) : []
    transaction(() => {
      run('DELETE FROM server_addons WHERE serverId=? AND addon=?', sid, addon)
      if (addon === 'music') run('DELETE FROM music_tracks WHERE serverId=?', sid)
    })
    endWhere((p) => p.serverId === sid && p.source === addon)
    await removeFiles(keys)
  }

  function library(me: number, body: Row) {
    const sid = id(body.serverId)
    requireValue(member(me, sid), 'Join this server first.', 403)
    const tracks = all(
      'SELECT id,title,artist,duration,size,userId,createdAt FROM music_tracks WHERE serverId=? ORDER BY id DESC',
      sid,
    )
    return {
      tracks,
      used: tracks.reduce((sum, t) => sum + t.size, 0),
      quota: byteLimit(config.MUSIC_QUOTA_BYTES, 2e9),
    }
  }

  async function deleteTrack(me: number, body: Row) {
    const track = get('SELECT * FROM music_tracks WHERE id=?', id(body.trackId))
    requireValue(track && member(me, track.serverId), 'Song not found.', 404)
    requireValue(
      track.userId === me || isManager(me, track.serverId),
      'Only an admin or the person who added this song can delete it.',
      403,
    )
    run('DELETE FROM music_tracks WHERE id=?', track.id)
    dropTracks((item) => item.trackId === track.id)
    await removeFiles([track.storageKey])
  }

  const uploading = new Map<number, number>()
  /** Checks everything before a byte is stored. Call `release` when the upload has ended. */
  async function reserve(me: number, meta: Row, size: number) {
    const sid = id(meta?.serverId)
    requireValue(member(me, sid), 'Join this server first.', 403)
    needAddon(sid, 'music')
    entitlements.enforce(me, ADDON_FEATURES.music)
    requireValue(
      Number.isSafeInteger(size) && size >= 1024 && size <= MAX_FILE,
      'Choose an audio file up to 64 MB.',
      413,
    )
    const title = text(meta.title, 200)
    const artist = text(meta.artist ?? '', 200, 0)
    const { duration } = meta
    requireValue(
      Number.isSafeInteger(duration) && duration >= 1000 && duration <= MAX_LENGTH,
      'Songs can be up to three hours long.',
    )
    const { n, used } = get(
      'SELECT count(*) AS n,coalesce(sum(size),0) AS used FROM music_tracks WHERE serverId=?',
      sid,
    )
    requireValue(n < MAX_TRACKS, `A server library holds up to ${MAX_TRACKS} songs. Delete some first.`, 413)
    const pending = uploading.get(sid) ?? 0
    requireValue(
      used + pending + size <= byteLimit(config.MUSIC_QUOTA_BYTES, 2e9),
      'The music library of this server is full. Delete some songs first.',
      413,
    )
    uploading.set(sid, pending + size)
    let released = false
    const release = () => {
      if (released) return
      released = true
      const left = (uploading.get(sid) ?? 0) - size
      if (left > 0) uploading.set(sid, left)
      else uploading.delete(sid)
    }
    try {
      await mkdir(folder, { recursive: true })
      const { bavail, bsize } = await statfs(folder)
      let total = 0
      for (const bytes of uploading.values()) total += bytes
      requireValue(
        Number(bavail) * Number(bsize) - total >= byteLimit(config.MIN_FREE_BYTES, 2e9),
        'The server is running low on storage space. Try again later.',
        507,
      )
    } catch (e) {
      release()
      throw e
    }
    const storageKey = randomBytes(18).toString('hex')
    return {
      path: join(folder, storageKey),
      release,
      async finish() {
        const file = await open(join(folder, storageKey), 'r')
        const head = Buffer.alloc(16)
        try {
          await file.read(head, 0, 16, 0)
        } finally {
          await file.close()
        }
        requireValue(isAudio(head), 'Choose an MP3, M4A, OGG, Opus, FLAC or WAV file.')
        // The add-on or the membership can be gone by the end of a slow upload.
        requireValue(member(me, sid), 'Join this server first.', 403)
        needAddon(sid, 'music')
        const { lastInsertRowid } = run(
          'INSERT INTO music_tracks(serverId,userId,title,artist,duration,size,storageKey,createdAt) VALUES(?,?,?,?,?,?,?,?)',
          sid,
          me,
          title,
          artist,
          duration,
          size,
          storageKey,
          Date.now(),
        )
        return { trackId: Number(lastInsertRowid) }
      },
    }
  }

  /** Listening needs membership only. The feature decides who controls the bot. */
  function file(me: number, value: unknown) {
    const track = get('SELECT serverId,size,storageKey FROM music_tracks WHERE id=?', id(value))
    requireValue(track && member(me, track.serverId), 'Song not found.', 404)
    return { size: track.size as number, path: join(folder, track.storageKey) }
  }

  // --- Spotify -------------------------------------------------------------

  const clientId = (): string => get("SELECT value FROM app_meta WHERE key='spotify_client_id'")?.value ?? ''
  /** One public Client ID for the whole installation. PKCE needs no secret, and none may be sent here. */
  function setSpotifyApp(me: number, body: Row) {
    requireValue(me === context.owner(), 'Only the Lucid owner can set up Spotify.', 403)
    const value = text(body.clientId, 32, 0)
    requireValue(!value || /^[0-9a-f]{32}$/i.test(value), 'A Spotify Client ID has 32 letters and digits.')
    run("INSERT OR REPLACE INTO app_meta(key,value) VALUES('spotify_client_id',?)", value.toLowerCase())
  }

  /** What a member is listening to, or undefined. Kept in memory with their connection only. */
  function listening(uid: number, value: any): Listening | undefined {
    if (!value || !entitlements.allowed(uid, ADDON_FEATURES.spotify)) return
    const track = readSpotifyTrack(value)
    if (!track) return
    const position = Number.isSafeInteger(value.position) ? value.position : 0
    return { ...track, startedAt: Date.now() - Math.max(0, Math.min(position, track.duration)) }
  }

  // --- State and housekeeping ----------------------------------------------

  function decorate(me: number, state: Row) {
    for (const server of state.servers) {
      server.addons = all(
        'SELECT addon AS id,installedBy,installedAt FROM server_addons WHERE serverId=? ORDER BY installedAt',
        server.id,
      )
      for (const channel of server.channels) {
        const player = publicPlayer(channel.id)
        if (player) channel.player = player
      }
    }
    for (const user of state.users)
      if (user.listening && !entitlements.allowed(user.id, ADDON_FEATURES.spotify)) delete user.listening
    if (me === state.ownerId || entitlements.allowed(me, ADDON_FEATURES.spotify))
      state.spotifyClientId = clientId()
    return state
  }

  /** Ends players in empty rooms and shared Spotify sessions whose leader has left. */
  function sweep(occupants: (cid: number) => number[], now = Date.now()) {
    let ended = false
    for (const [cid, player] of players) {
      const people = occupants(cid)
      const alive = player.source === 'spotify' ? people.includes(player.leader) : people.length > 0
      if (alive) player.emptySince = 0
      else if (!player.emptySince) player.emptySince = now
      else if (now - player.emptySince >= EMPTY_MS) ended = end(cid) || ended
    }
    return ended
  }

  return {
    install,
    library,
    deleteTrack,
    control,
    reserve,
    file,
    setSpotifyApp,
    listening,
    decorate,
    sweep,
    player: publicPlayer,
    /** Call before the server's rows are deleted. The returned function removes the files afterwards. */
    leaving(sid: number) {
      const keys = keysOf(sid)
      return () => {
        endWhere((p) => p.serverId === sid)
        return removeFiles(keys)
      }
    },
    closeRoom: end,
    close() {
      for (const cid of [...players.keys()]) end(cid)
    },
  }
}
