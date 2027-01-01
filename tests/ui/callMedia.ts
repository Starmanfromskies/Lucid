// Real sound and video between two connections of this page, through the same key exchange, the same
// media worker and the same LiveKit code as a call. `watch` receives like a call server, without a key.
import { Room } from 'livekit-client'
import { createCallEncryption, encryptEverything } from '../../src/callEncryption'
import { createCallKeys } from '../../src/callKeys'
import { identityFrom, newSecret, readBundle, type Identity } from '../../src/secure/crypto'

const accounts = new Map<number, Identity>()
const calls = new Map<number, Member>()
type Member = Awaited<ReturnType<typeof join>>

async function join(id: number, { exchange = true } = {}) {
  const identity = await identityFrom(newSecret(), id)
  accounts.set(id, identity)
  const encryption = createCallEncryption()
  const room = new Room({ encryption: encryption.options })
  ;(room.localParticipant as any).identity = String(id)
  let phase = ''
  const keys = createCallKeys({
    me: id,
    channelId: 5,
    identity: async () => identity,
    peer: async (other) => readBundle(other, accounts.get(other)!.bundle),
    allowed: () => true,
    send: (data, to) => {
      if (exchange)
        for (const [other, call] of calls)
          if (other !== id && (!to || to === other)) queueMicrotask(() => call.keys.receive(id, data))
    },
    setKey: encryption.setKey,
    retireKey: encryption.retireKey,
    onChange: (state) => (phase = state.phase),
    times: { rotate: 50, change: 400, retire: 500 },
  })
  const call = { id, room, keys, manager: (room as any).engine.e2eeManager, phase: () => phase }
  calls.set(id, call)
  await keys.start()
  await encryptEverything(room)
  return call
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(check: () => boolean | Promise<boolean>, ms = 10000) {
  const late = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > late) return false
    await wait(50)
  }
  return true
}

type Frame = { bytes: Uint8Array; time: number; key: boolean; width?: number; height?: number }
function tap(streams: { readable: ReadableStream; writable: WritableStream }, frames: Frame[]) {
  const copy = new TransformStream({
    transform(frame, controller) {
      if (frames.length < 400) {
        const { width, height } = frame.getMetadata()
        const key = frame.type === 'key'
        frames.push({ bytes: new Uint8Array(frame.data.slice(0)), time: frame.timestamp, key, width, height })
      }
      controller.enqueue(frame)
    },
  })
  return { readable: streams.readable.pipeThrough(copy), writable: streams.writable }
}

function picture() {
  const canvas = document.createElement('canvas')
  canvas.width = 640
  canvas.height = 360
  const draw = canvas.getContext('2d')!
  let n = 0
  const timer = setInterval(() => {
    draw.fillStyle = 'rgb(220, 40, 40)'
    draw.fillRect(0, 0, 640, 360)
    draw.fillStyle = '#fff'
    draw.fillRect((n = (n + 7) % 600), 320, 40, 40)
  }, 40)
  return { track: canvas.captureStream(25).getVideoTracks()[0], stop: () => clearInterval(timer) }
}
function tone() {
  const context = new AudioContext({ sampleRate: 48000 })
  const source = new OscillatorNode(context, { frequency: 440 })
  const out = context.createMediaStreamDestination()
  source.connect(out)
  source.start()
  void context.resume()
  return { track: out.stream.getAudioTracks()[0], stop: () => void context.close() }
}

/** `plain` sends without encryption, as a call server could that invents a track. */
async function connect(from: Member, to: Member, kind: string, { plain = false, watch = false } = {}) {
  const config = { encodedInsertableStreams: true } as RTCConfiguration
  const [out, into] = [new RTCPeerConnection(config), new RTCPeerConnection(config)]
  out.onicecandidate = (e) => void into.addIceCandidate(e.candidate ?? undefined)
  into.onicecandidate = (e) => void out.addIceCandidate(e.candidate ?? undefined)
  const source = kind === 'opus' ? tone() : picture()
  const sent: Frame[] = []
  const seen: Frame[] = []
  const line = out.addTransceiver(source.track, { direction: 'sendonly' })
  if (kind !== 'opus')
    line.setCodecPreferences(
      // With rtx, as in a call.
      RTCRtpReceiver.getCapabilities('video')!.codecs.filter((c) =>
        ['video/' + kind, 'video/rtx'].includes(c.mimeType.toLowerCase()),
      ),
    )
  const sender = line.sender as any
  const streams = tap(sender.createEncodedStreams(), sent)
  if (plain) void streams.readable.pipeTo(streams.writable)
  else {
    sender.createEncodedStreams = () => streams
    from.manager.handleSender(sender, source.track.id, kind === 'opus' ? undefined : kind)
  }
  const video = document.createElement('video')
  // Chromium decodes sound only while something plays it. The test browser itself is muted.
  video.muted = kind !== 'opus'
  let receiver!: any
  into.ontrack = ({ track, receiver: r }) => {
    receiver = r
    // The streams go to the worker untouched in a normal call. Frames that pass through this page first
    // are copied, and the browser loses the order of H.264 pictures with that.
    if (watch) {
      const got = tap(receiver.createEncodedStreams(), seen)
      void got.readable.pipeTo(got.writable)
      return
    }
    const codec = kind === 'opus' ? undefined : kind
    // The call server decides whether a track counts as encrypted. Here it lies for `plain`.
    void to.manager.handleReceiver(receiver, track.id, String(from.id), codec, false, !plain)
    video.srcObject = new MediaStream([track])
    void video.play().catch(() => {})
  }
  await out.setLocalDescription()
  await into.setRemoteDescription(out.localDescription!)
  await into.setLocalDescription()
  await out.setRemoteDescription(into.localDescription!)
  async function stats() {
    let result = { frames: 0, energy: 0, packets: 0 }
    for (const s of (await receiver.getStats()).values())
      if (s.type === 'inbound-rtp')
        result = {
          frames: s.framesDecoded ?? 0,
          energy: s.totalAudioEnergy ?? 0,
          packets: s.packetsReceived,
        }
    return result
  }
  return {
    sent,
    seen,
    works: async () => {
      const before = await stats()
      return until(async () => {
        const now = await stats()
        return kind === 'opus' ? now.energy > before.energy + 0.005 : now.frames > before.frames + 10
      })
    },
    silent: async () => {
      if (!(await until(async () => (await stats()).packets > 40))) return false
      await wait(700)
      const now = await stats()
      return now.frames === 0 && now.energy === 0
    },
    color: () => {
      const canvas = new OffscreenCanvas(64, 36)
      const draw = canvas.getContext('2d')!
      draw.drawImage(video, 0, 0, 64, 36)
      return [...draw.getImageData(32, 10, 1, 1).data.slice(0, 3)]
    },
    close: () => {
      source.stop()
      out.close()
      into.close()
    },
  }
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((n, i) => n === b[i])
/** How many bytes at the start of a frame stay readable, and whether the rest is unreadable. */
function compare(sent: Frame[], seen: Frame[]) {
  const pairs = seen.flatMap((after) => {
    const before = sent.find((f) => f.time === after.time)
    return before && before.bytes.length > 60
      ? [{ before: before.bytes, after: after.bytes, key: after.key }]
      : []
  })
  const readable = ({ before, after }: (typeof pairs)[number]) => {
    let n = 0
    while (n < before.length && before[n] === after[n]) n++
    return n
  }
  const hidden = pairs.every(({ before, after }) => {
    // No piece of 16 bytes from the end of the picture or sound may show up again.
    const piece = before.slice(-24, -8)
    for (let i = 0; i + 16 <= after.length; i++) if (same(after.subarray(i, i + 16), piece)) return false
    return true
  })
  const key = pairs.find((p) => p.key)
  return {
    pairs: pairs.length,
    hidden,
    readable: Math.max(...pairs.map(readable)),
    header: key && [...key.after.slice(0, 64)],
    sizes: seen.filter((f) => f.width).map((f) => [f.width, f.height])[0],
  }
}

async function run(kind: string) {
  calls.clear()
  const [a, b] = [await join(1), await join(2)]
  const c = await join(3, { exchange: false })
  a.keys.setPresent([2])
  b.keys.setPresent([1])
  const exchanged = await until(() => a.phase() === 'secure' && b.phase() === 'secure')
  const line = await connect(a, b, kind)
  const works = await line.works()
  const color = kind === 'opus' ? undefined : line.color()
  const server = await connect(a, b, kind, { watch: true })
  await until(() => server.seen.length > 60)
  const wire = compare(server.sent, server.seen)
  server.close()
  const other = await connect(a, c, kind)
  const closed = await other.silent()
  other.close()
  const injected = await connect(a, b, kind, { plain: true })
  const refused = await injected.silent()
  injected.close()
  line.close()
  const data = await a.manager.encryptData(new TextEncoder().encode('a drawing'))
  const opened = await b.manager.handleEncryptedData(data.payload, data.iv, '1', data.keyIndex)
  const strange = await c.manager.handleEncryptedData(data.payload, data.iv, '1', data.keyIndex).then(
    () => 'opened',
    () => 'closed',
  )
  for (const call of [a, b, c]) {
    call.keys.stop()
    await call.room.dispose()
  }
  return {
    exchanged,
    works,
    color,
    wire,
    closed,
    refused,
    data: new TextDecoder().decode(opened.payload),
    hidden: !new TextDecoder().decode(data.payload).includes('drawing'),
    strange,
  }
}

/** Three people talk, one leaves, and the others go on with new keys without a gap. */
async function departure() {
  calls.clear()
  const [a, b, c] = [await join(1), await join(2), await join(3)]
  const present = () => {
    for (const call of calls.values()) call.keys.setPresent([...calls.keys()])
  }
  present()
  await until(() => [a, b, c].every((m) => m.phase() === 'secure'))
  const near = await connect(a, b, 'vp8')
  const far = await connect(a, c, 'vp8')
  const all = (await near.works()) && (await far.works())
  const server = await connect(a, b, 'vp8', { watch: true })
  await until(() => server.seen.length > 0)
  const slot = () => server.seen.at(-1)!.bytes.at(-1)
  const first = slot()
  calls.delete(3)
  present()
  server.seen.length = 0
  const changed = await until(() => server.seen.length > 0 && slot() !== first)
  const stays = await near.works()
  const gone = await far.works().then((works) => !works)
  near.close()
  server.close()
  far.close()
  for (const call of [a, b, c]) {
    call.keys.stop()
    await call.room.dispose()
  }
  return { all, changed, stays, gone }
}

Object.assign(window, {
  codecs: () => RTCRtpSender.getCapabilities('video')!.codecs.map((c) => c.mimeType.toLowerCase()),
  run,
  departure,
})
