import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ListMusic,
  LoaderCircle,
  Pause,
  Play,
  Plus,
  Repeat,
  Search,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import type { RoomPlayer, Server, Song, User } from './model'
import { api } from './api'
import { sendSong } from './transfers'
import { featureMessage } from '../server/features.mjs'
import { FeatureNotice, useFeature } from './FeatureGate'
import { changed, clockText, follow, positionAt, roomKey, songName } from './roomPlayer'
import { serverNow } from './serverClock'
import { createRoomMusic, type MusicState } from './musicEngine'
import {
  spotifyNext,
  spotifyPause,
  spotifyPlay,
  spotifyPrevious,
  spotifySeek,
  useListeningTogether,
  useSpotify,
} from './spotify'
import { Cover, OpenInSpotify, usePosition } from './SongLine'
import { SpotifyAccount } from './SpotifyAccount'
import { SpotifyIcon } from './SpotifyIcon'
import './addons.css'

type Output = { deafened: boolean; output: string; outputVolume: number }
type Props = {
  server: Server
  channelId: number
  player?: RoomPlayer
  me: number
  users: User[]
  clientId?: string
  output: Output
  /** This member's own volume for the bot, 0 to 100. */
  volume: number
  onVolume: (value: number) => void
  open: boolean
  show: () => void
  close: () => void
}
type Act = (op: string, fields?: Record<string, unknown>) => Promise<boolean>

// A reconnect draws the call again. Someone who listens along keeps doing so.
let followed = 0

export default function RoomMusic(props: Props) {
  const { server, channelId, player, me, users, output, volume, onVolume, open, show, close } = props
  const musicState = useFeature('addons.musicBot', 'hidden')
  const spotifyState = useFeature('addons.spotify', 'hidden')
  const [error, fail] = useState('')
  const [state, setState] = useState<MusicState>('idle')
  const engine = useRef<ReturnType<typeof createRoomMusic>>(undefined)
  useEffect(() => {
    const created = (engine.current = createRoomMusic(setState))
    return () => {
      engine.current = undefined
      created.close()
    }
  }, [])
  const level = (volume / 100) * (output.outputVolume / 100)
  useEffect(() => {
    engine.current?.setOutput({ deafened: output.deafened, output: output.output, volume: level })
  }, [output.deafened, output.output, level])
  useEffect(() => engine.current?.update(player), [player])

  const act: Act = async (op, fields = {}) => {
    fail('')
    try {
      await api('player', { channelId, op, ...fields })
      return true
    } catch (e) {
      fail((e as Error).message)
      return false
    }
  }
  const spotify = useSharedSpotify(channelId, player, me, spotifyState === 'enabled', act, fail)

  const installed = (id: string) => !!server.addons?.some((a) => a.id === id)
  const tabs = [
    { id: 'music' as const, name: 'Music bot', on: installed('music') && musicState !== 'hidden' },
    { id: 'spotify' as const, name: 'Spotify', on: installed('spotify') && spotifyState !== 'hidden' },
  ].filter((t) => t.on)
  const [chosen, choose] = useState<'music' | 'spotify'>()
  const tab = tabs.find((t) => t.id === (chosen ?? player?.source)) ?? tabs[0]
  const name = (id: number) =>
    id === me ? 'You' : (users.find((u) => u.id === id)?.displayName ?? 'A member')

  return (
    <>
      {player && (
        <NowPlaying
          player={player}
          name={name}
          loading={state === 'loading'}
          failed={state === 'failed'}
          volume={volume}
          onVolume={onVolume}
          canControl={player.source === 'music' && musicState === 'enabled'}
          act={act}
          show={tabs.length ? show : undefined}
          following={spotify.following || (player.source === 'spotify' && player.leader === me)}
        />
      )}
      {open && tab && (
        <div
          className="vc-shade"
          onClick={(e) => {
            if (e.target === e.currentTarget) close()
          }}
        >
          <div role="dialog" aria-modal="true" aria-label="Music" className="vc-panel mb-panel">
            <div className="vc-line">
              <h2>Music</h2>
              {tabs.length > 1 && (
                <div className="vc-segment" role="group" aria-label="Music source">
                  {tabs.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={t === tab ? 'active' : ''}
                      aria-pressed={t === tab}
                      onClick={() => {
                        fail('')
                        choose(t.id)
                      }}
                    >
                      {t.id === 'spotify' && <SpotifyIcon size={14} />}
                      {t.name}
                    </button>
                  ))}
                </div>
              )}
              <button title="Close" onClick={close}>
                <X />
              </button>
            </div>
            {tab.id === 'music' ? (
              <Bot
                {...props}
                name={name}
                allowed={musicState}
                act={act}
                fail={fail}
                failed={state === 'failed'}
              />
            ) : (
              <Together
                {...props}
                name={name}
                allowed={spotifyState}
                act={act}
                fail={fail}
                shared={spotify}
              />
            )}
            {error && (
              <p role="alert" className="vc-error">
                {error}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  )
}

function NowPlaying({
  player,
  name,
  loading,
  failed,
  volume,
  onVolume,
  canControl,
  act,
  show,
  following,
}: {
  player: RoomPlayer
  name: (id: number) => string
  loading: boolean
  failed: boolean
  volume: number
  onVolume: (value: number) => void
  canControl: boolean
  act: Act
  show?: () => void
  following: boolean
}) {
  const song = player.source === 'music' ? player.current : player.track
  const at = usePosition(player, song.duration)
  const paused = player.startedAt === null
  const detail =
    player.source === 'spotify'
      ? following
        ? 'Listening together on Spotify'
        : name(player.leader) + (player.leader ? ' shares Spotify' : '')
      : failed
        ? 'This song could not be loaded'
        : loading
          ? 'Loading…'
          : 'Music bot'
  return (
    <div className="mb-bar" aria-label="Now playing">
      <button type="button" className="mb-song" disabled={!show} onClick={show} title="Open music">
        {player.source === 'spotify' ? (
          <Cover url={player.track.cover} size={34} />
        ) : (
          <span className="song-cover mb-bot">
            <ListMusic size={16} />
          </span>
        )}
        <span>
          <strong dir="auto">{song.title}</strong>
          <small>
            {song.artist && <bdi>{song.artist}</bdi>}
            {song.artist && ' · '}
            {paused ? 'Paused' : detail}
          </small>
        </span>
      </button>
      {canControl && (
        <>
          <button
            type="button"
            title={paused ? 'Resume for everyone' : 'Pause for everyone'}
            onClick={() => void act(paused ? 'resume' : 'pause')}
          >
            {paused ? <Play /> : <Pause />}
          </button>
          <button
            type="button"
            title="Skip for everyone"
            onClick={() => player.source === 'music' && void act('skip', { itemId: player.current.id })}
          >
            <SkipForward />
          </button>
        </>
      )}
      {player.source === 'music' && <Volume value={volume} change={onVolume} />}
      <progress max={song.duration} value={at} aria-label="Song progress" />
    </div>
  )
}

function Volume({ value, change }: { value: number; change: (value: number) => void }) {
  return (
    <label className="mb-volume" title={'Music volume for you: ' + value + '%'}>
      {value ? <Volume2 size={16} /> : <VolumeX size={16} />}
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        aria-label="Music volume for you"
        onChange={(e) => change(Number(e.currentTarget.value))}
      />
    </label>
  )
}

/** Dragging shows the new time at once and tells the room only when it ends. */
function Seek({
  at,
  duration,
  disabled,
  change,
}: {
  at: number
  duration: number
  disabled: boolean
  change: (position: number) => void
}) {
  const [drag, move] = useState<number>()
  const end = () => {
    if (drag === undefined) return
    change(Math.min(drag, duration - 1))
    move(undefined)
  }
  return (
    <div className="mb-seek">
      {clockText(drag ?? at)}
      <input
        type="range"
        min={0}
        max={duration}
        step={1000}
        value={drag ?? at}
        disabled={disabled}
        aria-label="Position in the song"
        aria-valuetext={clockText(drag ?? at) + ' of ' + clockText(duration)}
        onChange={(e) => move(Number(e.currentTarget.value))}
        onPointerUp={end}
        onKeyUp={end}
        onBlur={end}
      />
      {clockText(duration)}
    </div>
  )
}

type Track = {
  id: number
  title: string
  artist: string
  duration: number
  size: number
  userId: number | null
}
type Library = { tracks: Track[]; used: number; quota: number }
const megabytes = (bytes: number) =>
  bytes >= 1e9 ? (bytes / 1e9).toFixed(1) + ' GB' : Math.round(bytes / 1e6) + ' MB'

/** Reads the length without decoding the song. Some files only know it after a jump to their end. */
function songLength(file: File) {
  const url = URL.createObjectURL(file)
  const audio = new Audio()
  audio.preload = 'metadata'
  return new Promise<number>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(Error('timeout')), 15000)
    audio.onerror = () => reject(Error('unreadable'))
    audio.onloadedmetadata = audio.ondurationchange = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        clearTimeout(timer)
        resolve(Math.round(audio.duration * 1000))
      } else audio.currentTime = 1e7
    }
    audio.src = url
  }).finally(() => {
    audio.onerror = audio.onloadedmetadata = audio.ondurationchange = null
    audio.removeAttribute('src')
    audio.load()
    URL.revokeObjectURL(url)
  })
}

type TabProps = Props & {
  name: (id: number) => string
  allowed: ReturnType<typeof useFeature>
  act: Act
  fail: (text: string) => void
}

function Bot({
  server,
  player,
  me,
  volume,
  onVolume,
  name,
  allowed,
  act,
  fail,
  failed,
}: TabProps & { failed: boolean }) {
  const music = player?.source === 'music' ? player : undefined
  const [library, setLibrary] = useState<Library>()
  const [query, search] = useState('')
  const [upload, setUpload] = useState<{ name: string; percent: number }>()
  const [asking, ask] = useState<number>()
  const picker = useRef<HTMLInputElement>(null)
  const mounted = useRef(true)
  const can = allowed === 'enabled'
  const manager = ['owner', 'admin'].includes(server.members.find((m) => m.userId === me)?.role ?? '')
  async function load() {
    try {
      const next = await api<Library>('musicLibrary', { serverId: server.id })
      if (mounted.current) setLibrary(next)
    } catch (e) {
      if (mounted.current) fail((e as Error).message)
    }
  }
  useEffect(() => {
    mounted.current = true
    void load()
    return () => {
      mounted.current = false
    }
  }, [server.id])
  async function add(files: File[]) {
    fail('')
    const problems: string[] = []
    for (const file of files) {
      setUpload({ name: file.name, percent: 0 })
      try {
        if (file.size > 64 * 1024 * 1024) throw Error('is larger than 64 MB')
        const duration = await songLength(file).catch(() => {
          throw Error('is not an audio file that Lucid can play')
        })
        await sendSong(file, { serverId: server.id, duration, ...songName(file.name) }, (percent) =>
          setUpload({ name: file.name, percent }),
        )
        await load()
      } catch (e) {
        problems.push(file.name + ': ' + (e as Error).message)
      }
    }
    if (!mounted.current) return
    setUpload(undefined)
    if (problems.length) fail(problems.join('\n'))
  }
  async function erase(trackId: number) {
    fail('')
    try {
      await api('musicDelete', { trackId })
      await load()
    } catch (e) {
      fail((e as Error).message)
    }
    ask(undefined)
  }
  const q = query.trim().toLowerCase()
  const found = useMemo(
    () => library?.tracks.filter((t) => !q || (t.title + ' ' + t.artist).toLowerCase().includes(q)),
    [library, q],
  )
  return (
    <>
      <FeatureNotice state={allowed} label="Controlling the Music bot" />
      {music ? (
        <Playing player={music} name={name} can={can} act={act} failed={failed} />
      ) : (
        <p className="vc-help">
          {player
            ? 'This room listens to Spotify together. Stop that first to use the Music bot.'
            : 'Nothing is playing. Add a song from the library and everyone in this room hears it.'}
        </p>
      )}
      <div className="vc-line mb-tools">
        <Volume value={volume} change={onVolume} />
        <span className="vc-help">The volume is only for you.</span>
      </div>
      {!!music?.queue.length && (
        <section aria-label="Queue">
          <h3>Up next · {music.queue.length}</h3>
          <ol className="mb-list">
            {music.queue.map((item) => (
              <li key={item.id}>
                <span>
                  <strong dir="auto">{item.title}</strong>
                  <small>
                    {item.artist && <bdi>{item.artist} · </bdi>}
                    Added by {name(item.userId)}
                  </small>
                </span>
                <time>{clockText(item.duration)}</time>
                {can && (
                  <button
                    type="button"
                    title={'Remove ' + item.title + ' from the queue'}
                    onClick={() => void act('remove', { itemId: item.id })}
                  >
                    <X />
                  </button>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
      <section aria-label="Library">
        <div className="vc-line">
          <h3>Library</h3>
          {library && (
            <span className="vc-help">
              {megabytes(library.used)} of {megabytes(library.quota)}
            </span>
          )}
          {can && (
            <button
              type="button"
              className="vc-add-sound mb-upload"
              disabled={!!upload}
              onClick={() => picker.current?.click()}
            >
              <Upload />
              Add songs
            </button>
          )}
        </div>
        <input
          hidden
          multiple
          type="file"
          ref={picker}
          aria-label="Song files"
          accept="audio/*,.mp3,.m4a,.ogg,.opus,.flac,.wav"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            if (files.length) void add(files)
          }}
        />
        {upload && (
          <div className="mb-uploading" role="status">
            <LoaderCircle className="ad-spin" size={15} />
            <span dir="auto">{upload.name}</span>
            <progress max={100} value={upload.percent} aria-label="Upload progress" />
            {upload.percent}%
          </div>
        )}
        {!!library && library.tracks.length > 6 && (
          <div className="vc-sound-search">
            <Search size={14} aria-hidden />
            <input
              type="search"
              aria-label="Search songs"
              placeholder={'Search ' + library.tracks.length + ' songs'}
              value={query}
              onChange={(e) => search(e.currentTarget.value)}
            />
          </div>
        )}
        <ul className="mb-list mb-library">
          {found?.map((track) => (
            <li key={track.id}>
              {asking === track.id ? (
                <>
                  <span>Delete “{track.title}” for everyone?</span>
                  <button type="button" onClick={() => ask(undefined)}>
                    Cancel
                  </button>
                  <button type="button" className="mb-delete" onClick={() => void erase(track.id)}>
                    Delete
                  </button>
                </>
              ) : (
                <>
                  {can && (
                    <button
                      type="button"
                      title={(music ? 'Add to queue: ' : 'Play: ') + track.title}
                      disabled={player?.source === 'spotify'}
                      onClick={() => void act('add', { trackId: track.id })}
                    >
                      {music ? <Plus /> : <Play />}
                    </button>
                  )}
                  <span>
                    <strong dir="auto">{track.title}</strong>
                    {track.artist && <small dir="auto">{track.artist}</small>}
                  </span>
                  <time>{clockText(track.duration)}</time>
                  {(manager || track.userId === me) && (
                    <button type="button" title={'Delete ' + track.title} onClick={() => ask(track.id)}>
                      <Trash2 />
                    </button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
        {library && !library.tracks.length && !upload && (
          <p className="vc-help">
            {can
              ? 'Add MP3, M4A, OGG, Opus, FLAC or WAV files up to 64 MB. Name them “Artist - Title”.'
              : 'No songs yet.'}
          </p>
        )}
        {!!library?.tracks.length && !found?.length && <p className="vc-help">No songs match your search.</p>}
      </section>
    </>
  )
}

function Playing({
  player,
  name,
  can,
  act,
  failed,
}: {
  player: Extract<RoomPlayer, { source: 'music' }>
  name: (id: number) => string
  can: boolean
  act: Act
  failed: boolean
}) {
  const { current } = player
  const at = usePosition(player, current.duration)
  const paused = player.startedAt === null
  return (
    <div className="mb-now">
      <strong dir="auto">{current.title}</strong>
      <small>
        {current.artist && <bdi>{current.artist} · </bdi>}
        Added by {name(current.userId)}
      </small>
      <Seek
        at={at}
        duration={current.duration}
        disabled={!can}
        change={(position) => void act('seek', { position })}
      />
      {failed && <p className="vc-error">This song could not be loaded on this PC. Lucid tries again.</p>}
      {can && (
        <div className="mb-controls">
          <button
            type="button"
            title="Repeat the queue"
            aria-pressed={player.repeat}
            onClick={() => void act('repeat', { on: !player.repeat })}
          >
            <Repeat />
          </button>
          <button
            type="button"
            className="mb-main"
            title={paused ? 'Resume' : 'Pause'}
            onClick={() => void act(paused ? 'resume' : 'pause')}
          >
            {paused ? <Play /> : <Pause />}
          </button>
          <button type="button" title="Skip" onClick={() => void act('skip', { itemId: current.id })}>
            <SkipForward />
          </button>
          <button type="button" title="Stop and clear the queue" onClick={() => void act('stop')}>
            <Square />
          </button>
        </div>
      )}
    </div>
  )
}

type Shared = ReturnType<typeof useSharedSpotify>

/** Announces the leader's Spotify to the room, or keeps a follower's Spotify in step with it. */
function useSharedSpotify(
  channelId: number,
  player: RoomPlayer | undefined,
  me: number,
  allowed: boolean,
  act: Act,
  fail: (text: string) => void,
) {
  const { status, player: own } = useSpotify()
  const room = player?.source === 'spotify' ? player : undefined
  const leading = room?.leader === me
  const [joined, join] = useState(followed === channelId)
  const connected = status.state === 'connected' && allowed
  const following = joined && !!room && !leading && connected
  useListeningTogether(leading || following)

  const told = useRef<{ id: string; playing: boolean; startedAt: number } | undefined>(undefined)
  const report = (track: Song, from: SpotifyPlayer) => {
    const next = { id: track.id, playing: from.playing, startedAt: from.at - from.position }
    if (!changed(told.current, next)) return
    told.current = next
    const position = from.playing ? Date.now() - next.startedAt : from.position
    void act('spotify', {
      track,
      playing: from.playing,
      position: Math.round(Math.max(0, Math.min(track.duration, position))),
    }).then((ok) => {
      if (!ok) told.current = undefined
    })
  }
  useEffect(() => {
    if (!leading) told.current = undefined
    else if (own?.track) report(own.track, own)
  }, [leading, own])

  // Someone who disconnects their Spotify can no longer lead the room.
  const lost = leading && status.state === 'off'
  useEffect(() => {
    if (lost) void act('stop')
  }, [lost])

  const applied = useRef({ key: '', at: 0, busy: false })
  const leave = () => {
    followed = 0
    join(false)
    applied.current = { key: '', at: 0, busy: false }
  }
  // The room is over. Another one needs a new decision.
  const over = !room
  useEffect(() => {
    if (over) leave()
  }, [over])
  const [, again] = useState(0)
  useEffect(() => {
    if (!following || !room) return
    const memory = applied.current
    if (memory.busy) return
    const step = follow({
      room,
      own,
      now: serverNow(),
      localNow: Date.now(),
      applied: memory.key,
      appliedAt: memory.at,
    })
    if (!step) return
    if (step === 'leave') {
      leave()
      fail('You changed the song or paused in Spotify, so you stopped listening along.')
      return
    }
    memory.busy = true
    // A command takes about this long to be heard.
    const position = Math.round(Math.max(0, positionAt(room, serverNow()) + 350))
    const work =
      step === 'play'
        ? spotifyPlay({ kind: room.track.kind, id: room.track.id, position })
        : step === 'seek'
          ? spotifySeek(position)
          : own && !own.playing
            ? Promise.resolve()
            : spotifyPause()
    void work
      .then(() => {
        memory.key = roomKey(room)
        memory.at = Date.now()
      })
      .catch((e) => {
        leave()
        fail((e as Error).message)
      })
      .finally(() => {
        memory.busy = false
        // The leader may have moved on during the request.
        again((n) => n + 1)
      })
  })

  return {
    room,
    leading,
    following,
    connected,
    own,
    share() {
      if (!own?.track) return fail('Start a song in Spotify first. Lucid sees it within a few seconds.')
      told.current = undefined
      report(own.track, own)
    },
    join() {
      fail('')
      followed = channelId
      join(true)
    },
    leave() {
      leave()
      void spotifyPause().catch(() => {})
    },
  }
}

function Together({
  player,
  clientId,
  name,
  allowed,
  act,
  fail,
  shared,
  server,
  me,
}: TabProps & { shared: Shared }) {
  const { status } = useSpotify()
  const { room, leading, following, connected, own } = shared
  // The song is read often while this panel is open, so sharing starts with the right one.
  useListeningTogether(connected)
  const manager = ['owner', 'admin'].includes(server.members.find((m) => m.userId === me)?.role ?? '')
  const act2 = (work: () => Promise<unknown>) => {
    fail('')
    void work().catch((e) => fail((e as Error).message))
  }
  const song = room?.track ?? own?.track
  return (
    <>
      <FeatureNotice state={allowed} label="Spotify" />
      {room && <Shown room={room} by={name(room.leader)} />}
      {!room && player && (
        <p className="vc-help">The Music bot is playing in this room. Stop it first to share Spotify.</p>
      )}
      {!room && !player && allowed === 'enabled' && connected && (
        <div className="mb-now">
          {song ? (
            <div className="mb-shared">
              <Cover url={song.cover} size={64} />
              <span>
                <strong dir="auto">{song.title}</strong>
                <small dir="auto">{song.artist}</small>
                <OpenInSpotify song={song} />
              </span>
            </div>
          ) : (
            <p className="vc-help">Play something in Spotify. It appears here within a few seconds.</p>
          )}
          <button type="button" className="vc-primary" disabled={!song} onClick={shared.share}>
            Listen together
          </button>
        </div>
      )}
      {room && leading && (
        <div className="mb-controls">
          <button type="button" title="Previous song" onClick={() => act2(spotifyPrevious)}>
            <SkipBack />
          </button>
          <button
            type="button"
            className="mb-main"
            title={room.startedAt === null ? 'Resume' : 'Pause'}
            onClick={() => act2(room.startedAt === null ? () => spotifyPlay() : spotifyPause)}
          >
            {room.startedAt === null ? <Play /> : <Pause />}
          </button>
          <button type="button" title="Next song" onClick={() => act2(spotifyNext)}>
            <SkipForward />
          </button>
        </div>
      )}
      {room && (
        <div className="vc-line">
          {!leading && allowed === 'enabled' && connected && (
            <button
              type="button"
              className={following ? 'vc-add-sound' : 'vc-primary'}
              onClick={following ? shared.leave : shared.join}
            >
              {following ? 'Stop listening along' : 'Listen along on my Spotify'}
            </button>
          )}
          {(leading || manager) && (
            <button type="button" className="vc-add-sound" onClick={() => void act('stop')}>
              {leading ? 'Stop sharing' : 'End for everyone'}
            </button>
          )}
        </div>
      )}
      <p className="vc-help">
        {leading
          ? 'Choose songs in Spotify as usual. Everyone who listens along follows your song, pauses and jumps.'
          : 'Spotify plays on each person’s own account, so listening along needs Spotify Premium.'}
      </p>
      {allowed === 'enabled' && status.state !== 'connected' && (
        <SpotifyAccount clientId={clientId} share={false} />
      )}
    </>
  )
}

function Shown({ room, by }: { room: Extract<RoomPlayer, { source: 'spotify' }>; by: string }) {
  const { track } = room
  const at = usePosition(room, track.duration)
  return (
    <div className="mb-now">
      <div className="mb-shared">
        <Cover url={track.cover} size={64} />
        <span>
          <strong dir="auto">{track.title}</strong>
          <small dir="auto">{track.artist}</small>
          <OpenInSpotify song={track} />
        </span>
      </div>
      <div className="song-time">
        {clockText(at)}
        <progress max={track.duration} value={at} aria-label="Song progress" />
        {clockText(track.duration)}
      </div>
      <small>
        {by === 'You' ? 'You share this' : by + ' shares this'}
        {room.startedAt === null && ' · Paused'}
      </small>
    </div>
  )
}

/** The button in the call. Hidden until a server admin has installed an add-on. */
export function useMusicButton(server?: Server) {
  const music = useFeature('addons.musicBot', 'hidden')
  const spotify = useFeature('addons.spotify', 'hidden')
  const has = (id: string) => server?.addons?.some((a) => a.id === id)
  const states = [...(has('music') ? [music] : []), ...(has('spotify') ? [spotify] : [])].filter(
    (s) => s !== 'hidden',
  )
  if (!states.length) return
  // Members without access can open it to see what plays and set their own volume.
  const usable = states.includes('enabled')
  return { title: usable ? 'Music' : featureMessage(states[0], 'Music'), usable }
}
