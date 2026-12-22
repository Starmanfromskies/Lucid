import { getPreferences, subscribePreferences } from './preferences'
import { builtinSoundUrl, findBuiltinSound } from './soundLibrary'

const rawCache = new Map<string, Promise<ArrayBuffer>>()
const bufferCache = new WeakMap<AudioContext, Map<string, Promise<AudioBuffer>>>()

function loadRawSound(id: string, url: string): Promise<ArrayBuffer> {
  const cached = rawCache.get(id)
  if (cached) return cached
  const req = fetch(url)
    .then((res) => {
      if (!res.ok) throw Error('Could not load sound ' + id)
      return res.arrayBuffer()
    })
    .catch((err) => {
      rawCache.delete(id)
      throw err
    })
  rawCache.set(id, req)
  return req
}

export function getBuiltinAudioBuffer(ctx: AudioContext, idOrIndex: string | number): Promise<AudioBuffer> {
  const entry = findBuiltinSound(idOrIndex)
  if (!entry) return Promise.reject(Error('Unknown sound.'))
  let map = bufferCache.get(ctx)
  if (!map) {
    map = new Map()
    bufferCache.set(ctx, map)
  }
  const existing = map.get(entry.id)
  if (existing) return existing
  const decoded = loadRawSound(entry.id, builtinSoundUrl(entry))
    .then((raw) => ctx.decodeAudioData(raw.slice(0)))
    .catch((err) => {
      map!.delete(entry.id)
      throw err
    })
  map.set(entry.id, decoded)
  return decoded
}

// Shared, idle-closing playback engine for Profile previews & Server entrance sounds.
let sharedCtx: AudioContext | undefined
let sharedReady: Promise<void> = Promise.resolve()
let sharedIdleTimer = 0
let activeSource: AudioBufferSourceNode | undefined
let previewSeq = 0

function closeShared() {
  window.clearTimeout(sharedIdleTimer)
  activeSource = undefined
  if (sharedCtx) void sharedCtx.close().catch(() => {})
  sharedCtx = undefined
}

subscribePreferences((next, old) => {
  if (old.output !== next.output) closeShared()
})

export function stopPreviewSound() {
  previewSeq++
  if (activeSource) {
    try {
      activeSource.stop()
    } catch {}
    activeSource = undefined
  }
}

export async function playBuiltinSound(id: string, volumeMultiplier = 1): Promise<void> {
  if (!findBuiltinSound(id)) return
  const prefs = getPreferences()
  const gainLevel = Math.min(1.5, Math.max(0, (prefs.outputVolume / 100) * volumeMultiplier))
  if (gainLevel <= 0) return

  stopPreviewSound()
  const seq = previewSeq

  window.clearTimeout(sharedIdleTimer)
  if (!sharedCtx || sharedCtx.state === 'closed') {
    const ctx = new AudioContext()
    sharedCtx = ctx
    const sink = prefs.output
    sharedReady = (async () => {
      if (sink && 'setSinkId' in ctx)
        await (ctx as AudioContext & { setSinkId(id: string): Promise<void> }).setSinkId(sink)
      await ctx.resume()
    })()
  }
  const ctx = sharedCtx
  const [buffer] = await Promise.all([getBuiltinAudioBuffer(ctx, id), sharedReady])
  if (seq !== previewSeq || ctx !== sharedCtx || ctx.state === 'closed') return
  if (ctx.state === 'suspended') await ctx.resume()
  if (seq !== previewSeq || ctx !== sharedCtx) return

  const source = ctx.createBufferSource()
  source.buffer = buffer
  const gain = ctx.createGain()
  gain.gain.value = gainLevel
  source.connect(gain).connect(ctx.destination)
  activeSource = source
  source.onended = () => {
    if (activeSource === source) activeSource = undefined
    window.clearTimeout(sharedIdleTimer)
    sharedIdleTimer = window.setTimeout(closeShared, 12000)
  }
  source.start()
}
