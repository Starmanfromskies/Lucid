// Observe real Web Audio nodes in the local fixture. No live call, camera or microphone.
import {
  ConnectionQuality,
  LocalAudioTrack,
  RemoteAudioTrack,
  Room,
  ConnectionState,
  RoomEvent,
  Track,
} from 'livekit-client'
import { micOptions, setInputVolume, syncMicMode } from '../../src/microphone'
import { enhance } from '../../src/enhance'
const harness = (window as any).__harness
const starts: AudioBufferSourceNode[] = (harness.starts = [])
harness.ended = 0
const start = AudioBufferSourceNode.prototype.start
AudioBufferSourceNode.prototype.start = function (...args) {
  starts.push(this)
  if (this.loop)
    this.addEventListener('ended', () => {
      harness.ended++
    })
  return start.apply(this, args)
}
async function connect(this: Room) {
  const room = this
  harness.roomOptions = { dynacast: room.options.dynacast, adaptiveStream: room.options.adaptiveStream }
  harness.subCalls = []
  harness.answer = () => {
    let screenPub: any
    const peer = {
      identity: '2',
      sid: 'peer',
      isScreenShareEnabled: false,
      audioTrackPublications: new Map(),
      getTrackPublication: (source: Track.Source) =>
        source === Track.Source.ScreenShare ? screenPub : undefined,
    }
    room.remoteParticipants.set(peer.identity, peer as any)
    room.emit(RoomEvent.ActiveSpeakersChanged, [])
    harness.stream = (enabled: boolean) => {
      peer.isScreenShareEnabled = enabled
      if (enabled) {
        let desired = true
        let subscribed = false
        const fakeTrack = { mediaStreamID: 'mock-screen', kind: Track.Kind.Video }
        screenPub = {
          source: Track.Source.ScreenShare,
          isMuted: false,
          videoTrack: undefined,
          get isDesired() {
            return desired
          },
          get isSubscribed() {
            return subscribed
          },
          setSubscribed(next: boolean) {
            harness.subCalls.push(next)
            const wasSubscribed = subscribed
            desired = next
            subscribed = next
            if (next) {
              // Emit TrackSubscribed synchronously to guard against stale watchedRef races.
              room.emit(RoomEvent.TrackSubscribed, fakeTrack as any, screenPub, peer as any)
            } else if (wasSubscribed) {
              room.emit(RoomEvent.TrackUnsubscribed, fakeTrack as any, screenPub, peer as any)
            }
          },
        }
        room.emit(RoomEvent.TrackPublished, screenPub, peer as any)
      } else {
        const old = screenPub
        screenPub = undefined
        if (old) room.emit(RoomEvent.TrackUnpublished, old, peer as any)
      }
      room.emit(RoomEvent.ActiveSpeakersChanged, [])
    }
    harness.streamPaused = (paused: boolean) => {
      if (!screenPub) return
      room.emit(
        RoomEvent.TrackStreamStateChanged,
        screenPub,
        paused ? Track.StreamState.Paused : Track.StreamState.Active,
        peer as any,
      )
    }
    harness.bumpSpeakers = () => {
      room.emit(RoomEvent.ActiveSpeakersChanged, [peer as any])
    }
  }
  // Members with a microphone. `talking` moves the speaking state to the listed ones.
  harness.enter = (ids: number[], mics: number[]) => {
    room.localParticipant.identity = '1'
    room.localParticipant.sid = 'peer1'
    for (const id of ids)
      room.remoteParticipants.set(String(id), {
        identity: String(id),
        sid: 'peer' + id,
        isSpeaking: false,
        isScreenShareEnabled: false,
        isMicrophoneEnabled: mics.includes(id),
        audioTrackPublications: new Map(),
        getTrackPublication: () => undefined,
      } as any)
    room.emit(RoomEvent.ActiveSpeakersChanged, [])
  }
  harness.talking = (ids: number[]) => {
    const all = [...room.remoteParticipants.values()] as any[]
    for (const p of all) p.isSpeaking = ids.includes(Number(p.identity))
    room.emit(
      RoomEvent.ActiveSpeakersChanged,
      all.filter((p) => p.isSpeaking),
    )
  }
  harness.drop = () => room.emit(RoomEvent.ConnectionStateChanged, ConnectionState.Disconnected)
  harness.quality = (level: 'excellent' | 'good' | 'poor' | 'lost') => {
    const map = {
      excellent: ConnectionQuality.Excellent,
      good: ConnectionQuality.Good,
      poor: ConnectionQuality.Poor,
      lost: ConnectionQuality.Lost,
    }
    room.emit(RoomEvent.ConnectionQualityChanged, map[level], room.localParticipant)
  }
  room.emit(RoomEvent.ConnectionStateChanged, ConnectionState.Connected)
}
// LiveKit defines connect on each instance. Replace it before the UI starts that instance.
const listen = Room.prototype.on
Room.prototype.on = function (event, listener) {
  if (event === RoomEvent.ConnectionStateChanged) this.connect = connect
  return listen.call(this, event, listener)
}

harness.audioGraph = async () => {
  const context = new AudioContext({ sampleRate: 48000 })
  const sink = context.createMediaStreamDestination()
  const input = new LocalAudioTrack(sink.stream.getAudioTracks()[0], undefined, true, context)
  const levels = []
  try {
    const listeningOnly = { noiseMode: 'off', enhancement: 'studio' }
    await setInputVolume(input, 100, listeningOnly)
    if (input.getProcessor()) throw Error('Listening enhancement must not affect a dry microphone')
    for (const noiseMode of ['rnnoise', 'gtcrn', 'off']) {
      const settings = { noiseMode, enhancement: 'studio' }
      await setInputVolume(input, 100, settings)
      const previous = input.getProcessor()
      await setInputVolume(input, 100, { noiseMode })
      if (previous !== input.getProcessor()) throw Error('Playback effects replaced the mic processor')
      levels.push(input.getProcessor()?.processedTrack?.readyState)
    }
    const silent = context.createMediaStreamDestination()
    const remote = new RemoteAudioTrack(
      silent.stream.getAudioTracks()[0],
      'fixture',
      {} as RTCRtpReceiver,
      context,
    )
    const el = document.createElement('audio')
    remote.setWebAudioPlugins(enhance(context, 'clarity'))
    remote.attach(el)
    remote.setVolume(2)
    levels.push(remote.getVolume(), el.muted)
    remote.detach(el)
    remote.stop()
    return levels
  } finally {
    input.stop()
    await context.close()
  }
}

// Capture one calibrated tone for filter and gain checks. Further opens use
// Chromium's fake input device, configured by the headless test runner.
harness.installMonitor = () => {
  const Context = window.AudioContext
  const test = new Context({ sampleRate: 48000 })
  const tone = test.createOscillator()
  tone.frequency.value = 3100
  const gain = test.createGain()
  gain.gain.value = 0.2
  const sink = test.createMediaStreamDestination()
  tone.connect(gain).connect(sink)
  tone.start()
  const tracks: MediaStreamTrack[] = []
  const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    const stream = tracks.length ? await open(constraints) : sink.stream
    tracks.push(stream.getAudioTracks()[0])
    return stream
  }
  let output: AnalyserNode
  window.AudioContext = class extends Context {
    get destination() {
      output = this.createAnalyser()
      output.connect(this.createMediaStreamDestination())
      return output as unknown as AudioDestinationNode
    }
  }
  harness.monitor = {
    tracks,
    peak: () => {
      if (!output) return 0
      const samples = new Float32Array(output.fftSize)
      output.getFloatTimeDomainData(samples)
      return Math.max(...samples)
    },
    restore: async () => {
      window.AudioContext = Context
      navigator.mediaDevices.getUserMedia = open
      tone.stop()
      await test.close()
    },
  }
}

harness.captureModes = async () => {
  const context = new AudioContext({ sampleRate: 48000 })
  const prefs = { input: '', noiseMode: 'rnnoise', enhancement: 'off' }
  const opts = micOptions(prefs)
  const stream = await navigator.mediaDevices.getUserMedia({ audio: opts })
  const local = new LocalAudioTrack(stream.getAudioTracks()[0], opts, false, context)
  const actual = []
  try {
    for (const noiseMode of ['rnnoise', 'system', 'gtcrn', 'dfn3']) {
      const settings = { ...prefs, noiseMode }
      await syncMicMode(local, settings)
      await setInputVolume(local, 100, settings)
      actual.push(local.getSourceTrackSettings().noiseSuppression)
    }
    const { autoGainControl, echoCancellation } = local.getSourceTrackSettings()
    return [...actual, autoGainControl, echoCancellation]
  } finally {
    local.stop()
    await context.close()
  }
}
