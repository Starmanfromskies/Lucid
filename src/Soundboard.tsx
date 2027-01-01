import { useEffect, useMemo, useRef, useState } from 'react'
import { AudioLines, Headphones, Music2, Search, Trash2, Upload, X } from 'lucide-react'
import type { Room } from 'livekit-client'
import { FeatureGuard, useFeature } from './FeatureGate'
import { builtinSounds, findBuiltinSound, soundGenres, type SoundGenre } from './soundLibrary'
import { getBuiltinAudioBuffer } from './soundPlayer'
import { createRate } from './audienceTools'
import { claimCallClip, entersRoom, leaveRoom } from './entrances'
import { entranceSoundGain, soundboardSoundScale, subscribeSoundSettings } from './sounds'

// Each built-in sound sends a single byte index (0..255). User clips are mono PCM samples
// so the receiving client never needs to open a shared file or URL.
const topic = 'driftcall.sounds.v1'
const sampleRate = 16000
const clipSeconds = 5

type Clip = {
  id: string
  name: string
  genre?: SoundGenre
  description?: string
  bytes: Uint8Array
  added?: number
}

const factory: Clip[] = builtinSounds.map(({ id, index, name, genre, description }) => ({
  id,
  name,
  genre,
  description,
  bytes: new Uint8Array([index]),
}))

const genreFilters: ('All' | 'Custom' | SoundGenre)[] = ['All', 'Custom', ...soundGenres]

type Output = { deafened: boolean; output: string; outputVolume: number; volumes: Record<string, number> }

async function audioBuffer(ctx: AudioContext, bytes: Uint8Array): Promise<AudioBuffer> {
  if (bytes.length === 1) return getBuiltinAudioBuffer(ctx, bytes[0])
  const samples = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2)
  const buffer = ctx.createBuffer(1, samples.length, sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = samples[i] / 32768
  return buffer
}

async function importClip(file: File): Promise<Clip> {
  const ctx = new OfflineAudioContext(1, 1, sampleRate)
  const decoded = await ctx.decodeAudioData(await file.arrayBuffer())
  const mono = new Int16Array(Math.min(decoded.length, clipSeconds * sampleRate))
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i))
  for (let i = 0; i < mono.length; i++) {
    const sample = channels.reduce((total, x) => total + x[i], 0) / channels.length
    const fade = Math.min(1, (mono.length - i) / 300)
    mono[i] = 32767 * Math.max(-1, Math.min(1, sample)) * fade
  }
  return {
    id: crypto.randomUUID(),
    name: file.name.replace(/\.[^.]+$/, '') || 'My sound',
    added: Date.now(),
    bytes: new Uint8Array(mono.buffer),
  }
}

async function library(user: string, change?: Clip | string): Promise<Clip[]> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('driftcall.sounds.' + user, 1)
    req.onerror = () => reject(req.error)
    req.onupgradeneeded = () => req.result.createObjectStore('clips', { keyPath: 'id' })
    req.onsuccess = () => {
      const db = req.result
      const tx = db.transaction('clips', change ? 'readwrite' : 'readonly')
      const store = tx.objectStore('clips')
      if (typeof change === 'string') store.delete(change)
      else if (change) store.put(change)
      const items = store.getAll()
      // Keep newly imported clips in view when the board is scrollable.
      tx.oncomplete = () => resolve([...items.result.sort((a, b) => b.added - a.added), ...factory])
      tx.onabort = () => reject(tx.error)
      db.close()
    }
  })
}

export default function Soundboard({
  room,
  output,
  profileEntrance,
  close,
  open,
  onError,
}: {
  room: Room
  output: Output
  profileEntrance?: string
  close: () => void
  open: boolean
  onError: (err: string) => void
}) {
  const me = room.localParticipant.identity
  const soundboardState = useFeature('audio.soundboard')
  const customSoundsState = useFeature('audio.customSounds')
  const allowEntrance = soundboardState === 'enabled' && customSoundsState === 'enabled'
  const key = 'driftcall.entrance.' + me
  const [entrance, select] = useState(() => localStorage.getItem(key) || '')
  const [sounds, setSounds] = useState(factory)
  const [genre, setGenre] = useState<'All' | 'Custom' | SoundGenre>('All')
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [notice, announce] = useState<{ label: string }>()
  const picker = useRef<HTMLInputElement>(null)
  // Reuse one idle-closing AudioContext instead of creating/destroying a context per clip.
  const audioRef = useRef<{
    ctx?: AudioContext
    ready?: Promise<void>
    idleTimer: number
    active: Map<string, { source: AudioBufferSourceNode; gain: GainNode; entrance: boolean }>
    seq: Map<string, number>
  }>({ idleTimer: 0, active: new Map(), seq: new Map() })
  const mix = useRef(output)
  mix.current = output
  const profileEntranceRef = useRef(profileEntrance)
  profileEntranceRef.current = profileEntrance

  const volume = (id: string, entrance = false) => {
    if (mix.current.deafened) return 0
    const member = mix.current.volumes[id] ?? 100
    const scale = entrance ? entranceSoundGain(member) : (member / 100) * soundboardSoundScale()
    return Math.min(2, (mix.current.outputVolume / 100) * scale)
  }

  function closeAudio() {
    const engine = audioRef.current
    window.clearTimeout(engine.idleTimer)
    engine.active.forEach(({ source }) => {
      try {
        source.stop()
      } catch {}
    })
    engine.active.clear()
    engine.seq.clear()
    if (engine.ctx) void engine.ctx.close().catch(() => {})
    engine.ctx = undefined
    engine.ready = undefined
  }

  useEffect(() => {
    const sync = () => {
      audioRef.current.active.forEach(({ gain, entrance }, id) => {
        gain.gain.value = volume(id, entrance)
      })
    }
    sync()
    return subscribeSoundSettings(sync)
  }, [output.outputVolume, output.volumes, output.deafened])

  useEffect(() => () => closeAudio(), [room, output.output])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => announce(undefined), 2400)
    return () => clearTimeout(timer)
  }, [notice])

  async function play(id: string, bytes: Uint8Array, entrance = false) {
    if (!volume(id, entrance)) return
    const engine = audioRef.current
    window.clearTimeout(engine.idleTimer)
    try {
      if (!engine.ctx || engine.ctx.state === 'closed') {
        const ctx = new AudioContext()
        engine.ctx = ctx
        const sink = mix.current.output
        engine.ready = (async () => {
          const sinkCtx = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }
          if (sink && sinkCtx.setSinkId) await sinkCtx.setSinkId(sink)
          if (ctx.state === 'suspended') await ctx.resume()
        })()
      }
      const ctx = engine.ctx
      const nextSeq = (engine.seq.get(id) ?? 0) + 1
      engine.seq.set(id, nextSeq)
      const [buffer] = await Promise.all([audioBuffer(ctx, bytes), engine.ready])
      if (ctx !== engine.ctx || ctx.state === 'closed' || engine.seq.get(id) !== nextSeq) return
      if (ctx.state === 'suspended') await ctx.resume()
      if (ctx !== engine.ctx || engine.seq.get(id) !== nextSeq) return

      const previous = engine.active.get(id)
      if (previous) {
        try {
          previous.source.stop()
        } catch {}
        engine.active.delete(id)
      }
      const source = ctx.createBufferSource()
      source.buffer = buffer
      const gain = ctx.createGain()
      gain.gain.value = volume(id, entrance)
      source.connect(gain).connect(ctx.destination)
      engine.active.set(id, { source, gain, entrance })
      source.onended = () => {
        if (engine.active.get(id)?.source === source) engine.active.delete(id)
        if (engine.active.size === 0) {
          window.clearTimeout(engine.idleTimer)
          engine.idleTimer = window.setTimeout(closeAudio, 12000)
        }
      }
      source.start()
    } catch {
      onError('Could not play a sound. Check your selected speakers.')
    }
  }

  async function share(clip: Clip, entrance = false) {
    const send = room.localParticipant.sendBytes(clip.bytes, {
      topic,
      name: clip.name,
      ...(entrance ? { attributes: { entrance: 'true' } } : {}),
    })
    void play(me, clip.bytes, entrance)
    await send
    announce({ label: 'You played ' + clip.name })
  }

  useEffect(() => {
    let active = true
    let entered = false
    const fresh = entersRoom(room.name)
    const allowed = createRate(3, 10)
    room.registerByteStreamHandler(topic, async (reader, { identity }) => {
      if (!allowed(identity)) return
      try {
        const chunks: Uint8Array[] = []
        let length = 0
        for await (const part of reader) {
          length += part.length
          if (!active || length > sampleRate * clipSeconds * 2) return
          chunks.push(part)
        }
        if (!active || !length || (length !== 1 && length % 2 !== 0)) return
        const sender = room.remoteParticipants.get(identity)
        const entrance = reader.info.attributes?.entrance === 'true'
        const bytes = new Uint8Array(length)
        let offset = 0
        for (const part of chunks) {
          bytes.set(part, offset)
          offset += part.length
        }
        // The chat server may already have played this member's entrance.
        const sound = bytes.length === 1 ? findBuiltinSound(bytes[0])?.id : undefined
        if (sound && !claimCallClip(identity, sound, entrance)) return
        if (!sender || !volume(identity, entrance)) return
        announce({ label: (sender.name || identity) + ' played ' + String(reader.info.name).slice(0, 60) })
        await play(identity, bytes, entrance)
      } catch {
        if (active) onError('Sound interrupted during transfer.')
      }
    })
    library(me)
      .then((items) => {
        if (!active) return
        entered = true
        setSounds(items)
        // Prefer profile entrance sound (server/global), falling back to local custom entrance clip.
        const chosenId =
          allowEntrance && fresh ? profileEntranceRef.current || localStorage.getItem(key) || '' : ''
        const sound = chosenId ? items.find((c) => c.id === chosenId) : undefined
        if (sound) {
          // If it's a profile built-in sound, the server broadcasts it to the server;
          // still send over LiveKit for direct calls or older servers (deduped on receiver).
          void share(sound, true).catch(() => onError('Could not send your entrance sound.'))
        }
      })
      .catch(() => {
        if (active) setError('Could not load custom sounds on this PC.')
      })
    return () => {
      active = false
      if (entered) leaveRoom(room.name)
      room.unregisterByteStreamHandler(topic)
    }
  }, [room, me, key])

  function choose(id: string) {
    localStorage.setItem(key, id)
    select(id)
  }

  async function change(input: File | string) {
    setPending(true)
    setError('')
    try {
      const updated = await library(me, typeof input === 'string' ? input : await importClip(input))
      setSounds(updated)
      if (input === entrance) choose('')
    } catch {
      setError('Could not update your soundboard. Try another audio file.')
    } finally {
      setPending(false)
    }
  }

  const hasCustom = useMemo(() => sounds.some((s) => !!s.added), [sounds])
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return sounds.filter((clip) => {
      if (genre === 'Custom' && !clip.added) return false
      if (genre !== 'All' && genre !== 'Custom' && clip.genre !== genre) return false
      if (!q) return true
      return (
        clip.name.toLowerCase().includes(q) ||
        (clip.genre && clip.genre.toLowerCase().includes(q)) ||
        (clip.description && clip.description.toLowerCase().includes(q))
      )
    })
  }, [sounds, genre, query])

  const profileSoundName = profileEntrance ? findBuiltinSound(profileEntrance)?.name : undefined

  return (
    <>
      {notice && (
        <span className="vc-sound-notice" role="status">
          <AudioLines size={17} />
          {notice.label}
        </span>
      )}
      {open && (
        <div
          className="vc-shade"
          onClick={(e) => {
            if (e.target === e.currentTarget) close()
          }}
        >
          <div role="dialog" aria-modal="true" aria-label="Soundboard" className="vc-panel vc-soundboard">
            <div className="vc-line">
              <h2>Soundboard</h2>
              <button title="Close" onClick={close}>
                <X />
              </button>
            </div>
            <p className="vc-help">
              Play for everyone in this call, or use the headphones to preview privately.
            </p>
            <div className="vc-sound-search">
              <Search size={14} aria-hidden />
              <input
                type="search"
                aria-label="Search sounds"
                placeholder={'Search ' + sounds.length + ' sounds (V12, Jet, Metal, Trap, Lamborghini…)'}
                value={query}
                onChange={(e) => setQuery(e.currentTarget.value)}
              />
            </div>
            <div className="vc-sound-genres" role="group" aria-label="Sound genres">
              {genreFilters
                .filter((g) => g !== 'Custom' || hasCustom)
                .map((g) => (
                  <button key={g} type="button" aria-pressed={genre === g} onClick={() => setGenre(g)}>
                    {g}
                  </button>
                ))}
            </div>
            <div className="vc-clips">
              {visible.map((clip) => (
                <div key={clip.id}>
                  <button
                    title={
                      'Play ' +
                      clip.name +
                      (clip.description ? ' · ' + clip.description : '') +
                      ' for everyone'
                    }
                    onClick={() => {
                      setError('')
                      void share(clip).catch(() => setError('Could not send this sound.'))
                    }}
                  >
                    {clip.added ? <Music2 /> : <AudioLines />}
                    <span className="vc-clip-meta">
                      <span>{clip.name}</span>
                      {clip.genre && genre === 'All' && <small>{clip.genre}</small>}
                    </span>
                  </button>
                  <button title={'Preview ' + clip.name} onClick={() => void play(me, clip.bytes)}>
                    <Headphones />
                  </button>
                  {clip.added && (
                    <button title={'Remove ' + clip.name} disabled={pending} onClick={() => change(clip.id)}>
                      <Trash2 />
                    </button>
                  )}
                </div>
              ))}
              {visible.length === 0 && <p className="vc-help">No sounds match your search.</p>}
            </div>
            <input
              hidden
              type="file"
              ref={picker}
              accept="audio/*"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void change(file)
                e.target.value = ''
              }}
            />
            <FeatureGuard state={customSoundsState} label="Custom soundboard and entrance sounds">
              <div className="vc-line">
                <button className="vc-add-sound" disabled={pending} onClick={() => picker.current?.click()}>
                  <Upload />
                  {pending ? 'Saving…' : 'Add sound'}
                </button>
                <span className="vc-help">Uses the first {clipSeconds} seconds of your audio file.</span>
              </div>
              <label>
                Call entrance sound (this PC)
                <select aria-label="Entrance sound" value={entrance} onChange={(e) => choose(e.target.value)}>
                  <option value="">
                    {profileSoundName ? 'Use profile sound (' + profileSoundName + ')' : 'None'}
                  </option>
                  {sounds.map((clip) => (
                    <option key={clip.id} value={clip.id}>
                      {clip.genre ? clip.genre + ' · ' + clip.name : clip.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="vc-help">Set your server-wide entrance sound in Edit profile → Entrance.</p>
            </FeatureGuard>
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
