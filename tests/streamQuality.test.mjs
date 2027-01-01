import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  chooseScreenCodec,
  extractStreamMetrics,
  initialScreenBitrate,
  motionController,
  personalQuality,
  screenEncoding,
  sharpHD,
  streamPresets,
  streamValues,
} from '../src/streamQuality.ts'

test('new profiles and the old personal default use Sharp HD, including saved audio-only settings', () => {
  const previous = { height: 720, fps: 60, mbps: 6, priority: 'detail' }
  assert.deepEqual(personalQuality({}), sharpHD)
  assert.deepEqual(personalQuality({ ...previous, systemAudio: true }), sharpHD)
  assert.deepEqual(personalQuality({ ...previous, streamVersion: 1 }), previous)
  assert.deepEqual(personalQuality({ ...previous, mbps: 8 }), { ...previous, mbps: 8 })
  assert.deepEqual(streamValues({ ...previous, input: 'default' }), previous)
})

test('screen encoding uses congestion-safe start bitrates, single-layer H.264 and content preference', () => {
  assert.equal(initialScreenBitrate(sharpHD), 3_500_000)
  assert.equal(initialScreenBitrate(streamPresets['High detail']), 4_500_000)
  assert.equal(initialScreenBitrate(streamPresets['Data saver']), 2_500_000)
  assert.equal(initialScreenBitrate({ height: 1080, mbps: 2 }), 2_000_000)

  assert.deepEqual(screenEncoding(sharpHD, true), {
    simulcast: false,
    backupCodec: false,
    videoCodec: 'h264',
    screenShareEncoding: { maxBitrate: 3_500_000, maxFramerate: 60, priority: 'high' },
    degradationPreference: 'maintain-resolution',
  })
  const smooth = screenEncoding(streamPresets.Smooth, true)
  assert.equal(smooth.simulcast, false)
  assert.equal(smooth.backupCodec, false)
  assert.equal(smooth.degradationPreference, 'balanced')
  assert.equal(smooth.screenShareEncoding.maxBitrate, 3_500_000)
  const saver = screenEncoding(streamPresets['Data saver'], false)
  assert.equal(saver.backupCodec, false)
  assert.equal(saver.degradationPreference, 'balanced')
  assert.equal(saver.videoCodec, 'vp8')
  assert.equal(saver.screenShareEncoding.maxBitrate, 2_500_000)
  assert.equal(saver.screenShareEncoding.maxFramerate, 30)
})

test('motion adapts sustained pressure down to 720p and restores quality after recovery', async () => {
  const adapt = motionController()
  const changes = []
  let height = 1080
  const sender = {
    track: { readyState: 'live', contentHint: 'motion', getSettings: () => ({ height }) },
    getParameters: () => ({ encodings: [{ maxFramerate: 60, scaleResolutionDownBy: changes.at(-1) ?? 1 }] }),
    setParameters: async (params) => changes.push(params.encodings[0].scaleResolutionDownBy),
  }
  async function sample(n, framesPerSecond, qualityLimitationReason, sourceFps) {
    for (let i = 0; i < n; i++) await adapt(sender, { framesPerSecond, qualityLimitationReason }, sourceFps)
  }
  await sample(8, 2, 'none')
  await sample(2, 20, 'bandwidth')
  assert.deepEqual(changes, [])
  await sample(10, 20, 'bandwidth')
  assert.deepEqual(changes, [1.5])
  await sample(7, 59, 'none')
  assert.deepEqual(changes, [1.5])
  await sample(1, 59, 'none')
  assert.deepEqual(changes, [1.5, 1])
  await sample(3, 25, 'cpu')
  height = 640
  await sample(1, 25, 'cpu')
  sender.track.contentHint = 'detail'
  height = 1080
  await sample(9, 25, 'cpu')
  assert.deepEqual(changes, [1.5, 1, 1.5, 1])
  sender.track.contentHint = 'motion'
  await sample(5, 10, 'none', 10)
  assert.equal(changes.at(-1), 1)
  await sample(3, 10, 'none', 60)
  assert.equal(changes.at(-1), 1.5)
})

test('detail (Sharp HD 1080p60) protects against 1 FPS collapse, preserves static text, and restores on recovery', async () => {
  const adapt = motionController()
  let params = {
    degradationPreference: 'maintain-resolution',
    encodings: [{ maxFramerate: 60, maxBitrate: 16_000_000, scaleResolutionDownBy: 1 }],
  }
  const history = []
  const sender = {
    track: { readyState: 'live', contentHint: 'detail', getSettings: () => ({ height: 1080 }) },
    getParameters: () => structuredClone(params),
    setParameters: async (next) => {
      params = structuredClone(next)
      history.push({
        deg: params.degradationPreference,
        scale: params.encodings[0].scaleResolutionDownBy,
        bitrate: params.encodings[0].maxBitrate,
      })
    },
  }

  // Static desktop (2 FPS capture, 2 FPS sent) must stay crystal-clear 1080p even when BWE < 16 Mbps
  for (let i = 0; i < 6; i++) {
    await adapt(sender, { framesPerSecond: 2, qualityLimitationReason: 'bandwidth' }, 2, {
      availableKbps: 4000,
    })
  }
  assert.deepEqual(history, [])

  // Active 60 FPS screen collapsing to 1 FPS under 2.5 Mbps uplink triggers anti-1-FPS protection in 2 ticks
  await adapt(sender, { framesPerSecond: 1, qualityLimitationReason: 'bandwidth' }, 60, {
    availableKbps: 2500,
  })
  assert.equal(history.length, 0)
  await adapt(sender, { framesPerSecond: 1, qualityLimitationReason: 'bandwidth' }, 60, {
    availableKbps: 2500,
  })
  assert.equal(history.length, 1)
  assert.equal(params.degradationPreference, 'balanced')
  assert.equal(params.encodings[0].scaleResolutionDownBy, 1.5)
  assert.equal(params.encodings[0].maxBitrate, 2_125_000)

  // Continued 1 FPS under PLI storm steps further down to 540p (scale 2)
  await adapt(sender, { framesPerSecond: 1, qualityLimitationReason: 'bandwidth' }, 60, {
    pliDelta: 6,
    availableKbps: 1500,
  })
  await adapt(sender, { framesPerSecond: 1, qualityLimitationReason: 'bandwidth' }, 60, {
    pliDelta: 6,
    availableKbps: 1500,
  })
  assert.equal(params.encodings[0].scaleResolutionDownBy, 2)
  assert.equal(params.encodings[0].maxBitrate, 1_275_000)

  // Sustained healthy recovery smoothly restores 1080p, 16 Mbps and maintain-resolution
  for (let i = 0; i < 24; i++) {
    await adapt(sender, { framesPerSecond: 58, qualityLimitationReason: 'none' }, 60, {
      availableKbps: 20_000,
    })
  }
  assert.equal(params.encodings[0].scaleResolutionDownBy, 1)
  assert.equal(params.encodings[0].maxBitrate, 16_000_000)
  assert.equal(params.degradationPreference, 'maintain-resolution')
})

test('0 FPS stall, 30 FPS game lag in 60 FPS stream, and voiceYielded coordination behave safely', async () => {
  const adapt = motionController()
  let params = {
    degradationPreference: 'balanced',
    encodings: [{ maxFramerate: 60, maxBitrate: 12_000_000, scaleResolutionDownBy: 1 }],
  }
  const sender = {
    track: { readyState: 'live', contentHint: 'motion', getSettings: () => ({ height: 1080 }) },
    getParameters: () => structuredClone(params),
    setParameters: async (next) => {
      params = structuredClone(next)
    },
  }

  // 0 FPS encoder stall while capture feeds 30 FPS recovers in 2 ticks without overwriting yielded bitrate
  await adapt(sender, { framesPerSecond: 0, qualityLimitationReason: 'none' }, 30, { voiceYielded: true })
  await adapt(sender, { framesPerSecond: 0, qualityLimitationReason: 'none' }, 30, { voiceYielded: true })
  assert.equal(params.encodings[0].scaleResolutionDownBy, 1.5)
  assert.equal(params.encodings[0].maxBitrate, 12_000_000)

  // 30 FPS game recovering cleanly at 30/30 FPS restores 1080p after 8 healthy ticks
  for (let i = 0; i < 8; i++) {
    await adapt(sender, { framesPerSecond: 30, qualityLimitationReason: 'none' }, 30)
  }
  assert.equal(params.encodings[0].scaleResolutionDownBy, 1)
})

test('motionController ramps smoothly from safe start bitrate to user ceiling when BWE allows and handles unified voiceYield', async () => {
  const events = []
  const adapt = motionController({
    targetMaxBitrate: 16_000_000,
    onAdapt: (e) => events.push(e),
  })
  let params = {
    degradationPreference: 'maintain-resolution',
    encodings: [{ maxFramerate: 60, maxBitrate: 3_500_000, scaleResolutionDownBy: 1, priority: 'high' }],
  }
  const sender = {
    track: { readyState: 'live', contentHint: 'detail', getSettings: () => ({ height: 1080 }) },
    getParameters: () => structuredClone(params),
    setParameters: async (next) => {
      params = structuredClone(next)
    },
  }

  // On a 20 Mbps link, ramps smoothly upward toward the 16 Mbps ceiling
  for (let i = 0; i < 16; i++) {
    await adapt(sender, { framesPerSecond: 60, qualityLimitationReason: 'none' }, 60, {
      availableKbps: 20_000,
      voiceYield: 'none',
    })
  }
  assert.equal(params.encodings[0].maxBitrate, 16_000_000)
  assert.ok(events.some((e) => e.kind === 'rampUp'))

  // Unified voiceYield lowers priority & bitrate gently and switches to balanced, then restores cleanly
  await adapt(sender, { framesPerSecond: 58, qualityLimitationReason: 'none' }, 60, {
    availableKbps: 10_000,
    voiceYield: 'moderate',
  })
  assert.equal(params.encodings[0].priority, 'low')
  assert.equal(params.degradationPreference, 'balanced')
  assert.equal(params.encodings[0].maxBitrate, 10_400_000)

  await adapt(sender, { framesPerSecond: 58, qualityLimitationReason: 'none' }, 60, {
    availableKbps: 10_000,
    voiceYield: 'none',
  })
  assert.equal(params.encodings[0].priority, 'high')
  assert.equal(params.degradationPreference, 'maintain-resolution')
  assert.equal(params.encodings[0].maxBitrate, 16_000_000)
})

test('extractStreamMetrics reads outbound FPS, capture FPS, PLI delta, packet loss and BWE', () => {
  const trackReport1 = new Map([
    [
      'out1',
      {
        type: 'outbound-rtp',
        kind: 'video',
        ssrc: 42,
        bytesSent: 500_000,
        packetsSent: 1000,
        framesPerSecond: 60,
        pliCount: 2,
        mediaSourceId: 'src1',
        remoteId: 'rem1',
      },
    ],
    ['src1', { type: 'media-source', framesPerSecond: 60 }],
    ['rem1', { type: 'remote-inbound-rtp', kind: 'video', packetsLost: 10 }],
  ])
  const transport1 = new Map([
    [
      'cp1',
      { type: 'candidate-pair', state: 'succeeded', nominated: true, availableOutgoingBitrate: 8_400_000 },
    ],
  ])
  const first = extractStreamMetrics(trackReport1, transport1)
  assert.ok(first)
  assert.equal(first.sourceFps, 60)
  assert.equal(first.extras.pliDelta, 0)
  assert.equal(first.extras.availableKbps, 8400)

  const trackReport2 = new Map([
    [
      'out1',
      {
        type: 'outbound-rtp',
        kind: 'video',
        ssrc: 42,
        bytesSent: 900_000,
        packetsSent: 1180,
        framesPerSecond: 2,
        pliCount: 8,
        mediaSourceId: 'src1',
        remoteId: 'rem1',
      },
    ],
    ['src1', { type: 'media-source', framesPerSecond: 60 }],
    ['rem1', { type: 'remote-inbound-rtp', kind: 'video', packetsLost: 30 }],
  ])
  const second = extractStreamMetrics(trackReport2, transport1, first.nextState)
  assert.ok(second)
  assert.equal(second.extras.pliDelta, 6)
  assert.equal(Math.round(second.extras.packetLossPct), 10)
})

test('initialScreenBitrate and screenEncoding adapt startup bitrate gently on high-RTT links', () => {
  // Omitted / low RTT preserves baseline safe start bitrates
  assert.equal(initialScreenBitrate(streamPresets.Smooth), 3_500_000)
  assert.equal(initialScreenBitrate(streamPresets.Smooth, null), 3_500_000)
  assert.equal(initialScreenBitrate(streamPresets.Smooth, 116), 3_500_000)
  // Moderate high RTT (>= 220 ms) caps safe start at 2.8 Mbps for 1080p/1440p
  assert.equal(initialScreenBitrate(streamPresets.Smooth, 240), 2_800_000)
  assert.equal(initialScreenBitrate(streamPresets['High detail'], 250), 2_800_000)
  assert.equal(initialScreenBitrate(streamPresets['Data saver'], 250), 2_500_000)
  // High RTT (>= 350 ms, e.g. 590 ms relay) caps safe start at 2.0 Mbps (1.8 Mbps x-google-start-bitrate)
  assert.equal(initialScreenBitrate(streamPresets.Smooth, 590), 2_000_000)
  assert.equal(initialScreenBitrate(streamPresets['High detail'], 590), 2_000_000)
  assert.equal(initialScreenBitrate({ height: 1080, mbps: 1.5 }, 590), 1_500_000)

  const highRttEnc = screenEncoding(streamPresets.Smooth, true, 590)
  assert.equal(highRttEnc.screenShareEncoding.maxBitrate, 2_000_000)
})

test('regression: static 10 FPS desktop capture never oscillates or triggers spurious stepDowns', async () => {
  const events = []
  const adapt = motionController({
    targetMaxBitrate: 12_000_000,
    onAdapt: (e) => events.push(e),
  })
  let setCalls = 0
  let params = {
    degradationPreference: 'balanced',
    encodings: [{ maxFramerate: 60, maxBitrate: 3_500_000, scaleResolutionDownBy: 1, priority: 'high' }],
  }
  const sender = {
    track: { readyState: 'live', contentHint: 'motion', getSettings: () => ({ height: 1080 }) },
    getParameters: () => structuredClone(params),
    setParameters: async (next) => {
      setCalls++
      params = structuredClone(next)
    },
  }

  // Replay 20 ticks of Windows static desktop capture (9-11 FPS capture, encoder keeping up 100%,
  // sticky qLim='bandwidth' and low BWE from an earlier dip)
  for (let i = 0; i < 20; i++) {
    const fps = i % 2 === 0 ? 10 : 11
    await adapt(
      sender,
      { framesPerSecond: fps, frameHeight: 1080, qualityLimitationReason: 'bandwidth' },
      fps,
      { availableKbps: 600, voiceYield: 'none' },
    )
  }
  assert.equal(setCalls, 0, 'Static 10-11 FPS desktop must trigger ZERO setParameters calls')
  assert.equal(params.encodings[0].scaleResolutionDownBy, 1)
  assert.equal(params.encodings[0].maxBitrate, 3_500_000)
  assert.deepEqual(events, [])
})

test('regression: scale never oscillates 1.5 <-> 2.0 on 10 <-> 11 FPS flutter and enforces stepDown cooldown', async () => {
  const events = []
  const adapt = motionController({
    targetMaxBitrate: 12_000_000,
    onAdapt: (e) => events.push(e),
  })
  let setCalls = 0
  let params = {
    degradationPreference: 'balanced',
    encodings: [{ maxFramerate: 60, maxBitrate: 3_500_000, scaleResolutionDownBy: 1, priority: 'high' }],
  }
  const sender = {
    track: { readyState: 'live', contentHint: 'motion', getSettings: () => ({ height: 1080 }) },
    getParameters: () => structuredClone(params),
    setParameters: async (next) => {
      setCalls++
      params = structuredClone(next)
    },
  }

  // Real active 60 FPS scene lagging to 10 FPS steps down once to 720p (scale 1.5) and NEVER increases maxBitrate
  for (let i = 0; i < 3; i++) {
    await adapt(
      sender,
      { framesPerSecond: 10, frameHeight: 1080, qualityLimitationReason: 'bandwidth' },
      60,
      { availableKbps: 2000, voiceYield: 'none' },
    )
  }
  assert.equal(setCalls, 1)
  assert.equal(params.encodings[0].scaleResolutionDownBy, 1.5)
  assert.ok(
    params.encodings[0].maxBitrate <= 3_500_000,
    `stepDown must NEVER raise maxBitrate above 3.5 Mbps (got ${params.encodings[0].maxBitrate})`,
  )
  assert.equal(params.encodings[0].maxBitrate, 1_700_000)

  // Non-emergency cooldown blocks another stepDown for the next 3 ticks even while still at 10 FPS
  for (let i = 0; i < 3; i++) {
    await adapt(sender, { framesPerSecond: 10, frameHeight: 720, qualityLimitationReason: 'bandwidth' }, 60, {
      availableKbps: 1200,
      voiceYield: 'none',
    })
  }
  assert.equal(setCalls, 1, 'Cooldown must prevent spamming setParameters within 4 ticks')

  // Tick 4 after previous stepDown: cooldown expired, can step down to 540p (scale 2.0)
  await adapt(sender, { framesPerSecond: 10, frameHeight: 720, qualityLimitationReason: 'bandwidth' }, 60, {
    availableKbps: 1000,
    voiceYield: 'none',
  })
  assert.equal(setCalls, 2)
  assert.equal(params.encodings[0].scaleResolutionDownBy, 2)
  assert.equal(params.encodings[0].maxBitrate, 850_000)

  // Now flutter between 10 and 11 FPS for 15 ticks: scale MUST stay at 2.0 (NEVER clamp back to 1.5!)
  const callsBeforeFlutter = setCalls
  for (let i = 0; i < 15; i++) {
    const fps = i % 2 === 0 ? 11 : 10
    await adapt(
      sender,
      { framesPerSecond: fps, frameHeight: 540, qualityLimitationReason: 'bandwidth' },
      60,
      { availableKbps: 900, voiceYield: 'none' },
    )
  }
  assert.equal(params.encodings[0].scaleResolutionDownBy, 2, 'Scale must not bounce 2.0 -> 1.5 on 11 FPS')
  assert.ok(
    !events.some((e) => e.kind === 'clamp'),
    'No spurious clamp events should fire during 10 <-> 11 FPS flutter',
  )
  assert.ok(setCalls - callsBeforeFlutter <= 1, 'No keyframe-storm setParameters spam during flutter')
})

test('regression: stepDown from safe start 3.5 Mbps with 12 Mbps ceiling never raises maxBitrate', async () => {
  const adapt = motionController({ targetMaxBitrate: 12_000_000 })
  let params = {
    degradationPreference: 'balanced',
    encodings: [{ maxFramerate: 60, maxBitrate: 3_500_000, scaleResolutionDownBy: 1, priority: 'high' }],
  }
  const sender = {
    track: { readyState: 'live', contentHint: 'motion', getSettings: () => ({ height: 1080 }) },
    getParameters: () => structuredClone(params),
    setParameters: async (next) => {
      params = structuredClone(next)
    },
  }

  // Bandwidth pressure without availableKbps reported: old code computed 12M * 0.65 = 7.8M (raising bitrate!)
  for (let i = 0; i < 3; i++) {
    await adapt(sender, { framesPerSecond: 18, frameHeight: 1080, qualityLimitationReason: 'bandwidth' }, 60)
  }
  assert.equal(params.encodings[0].scaleResolutionDownBy, 1.5)
  assert.ok(
    params.encodings[0].maxBitrate < 3_500_000,
    `Expected maxBitrate < 3_500_000 after stepDown, got ${params.encodings[0].maxBitrate}`,
  )
  assert.equal(params.encodings[0].maxBitrate, 2_275_000)
})

test('regression: already-downscaled 360p stream does not stack scaleResolutionDownBy and avoids 240x135 OpenH264 collapse', async () => {
  const adapt = motionController({ targetMaxBitrate: 12_000_000 })
  let params = {
    degradationPreference: 'balanced',
    encodings: [{ maxFramerate: 60, maxBitrate: 2_000_000, scaleResolutionDownBy: 1, priority: 'high' }],
  }
  const sender = {
    track: { readyState: 'live', contentHint: 'motion', getSettings: () => ({ height: 1080 }) },
    getParameters: () => structuredClone(params),
    setParameters: async (next) => {
      params = structuredClone(next)
    },
  }

  // WebRTC internal balanced adaptation already shrank encoded height to 360p
  for (let i = 0; i < 6; i++) {
    await adapt(sender, { framesPerSecond: 10, frameHeight: 360, qualityLimitationReason: 'bandwidth' }, 60, {
      availableKbps: 300,
      voiceYield: 'none',
    })
  }
  assert.equal(
    params.encodings[0].scaleResolutionDownBy,
    1,
    'Must NOT stack scaleResolutionDownBy on top of WebRTC-downscaled 360p frames',
  )
  assert.equal(params.encodings[0].maxBitrate, 800_000)
})

test('regression: voiceYield never increases maxBitrate above current stepped-down cap and static desktop recovers when BWE returns', async () => {
  const adapt = motionController({ targetMaxBitrate: 12_000_000 })
  let params = {
    degradationPreference: 'balanced',
    encodings: [{ maxFramerate: 60, maxBitrate: 800_000, scaleResolutionDownBy: 1.5, priority: 'high' }],
  }
  const sender = {
    track: { readyState: 'live', contentHint: 'motion', getSettings: () => ({ height: 1080 }) },
    getParameters: () => structuredClone(params),
    setParameters: async (next) => {
      params = structuredClone(next)
    },
  }

  // Entering moderate and severe voiceYield from 800 kbps must NEVER jump maxBitrate up to 1.5M / 1.0M
  await adapt(sender, { framesPerSecond: 10, frameHeight: 720, qualityLimitationReason: 'bandwidth' }, 10, {
    availableKbps: 500,
    voiceYield: 'moderate',
  })
  assert.equal(params.encodings[0].maxBitrate, 800_000)
  assert.equal(params.encodings[0].priority, 'low')

  await adapt(sender, { framesPerSecond: 10, frameHeight: 720, qualityLimitationReason: 'bandwidth' }, 10, {
    availableKbps: 400,
    voiceYield: 'severe',
  })
  assert.equal(params.encodings[0].maxBitrate, 800_000)
  assert.equal(params.encodings[0].priority, 'very-low')

  await adapt(sender, { framesPerSecond: 10, frameHeight: 720, qualityLimitationReason: 'bandwidth' }, 10, {
    availableKbps: 1200,
    voiceYield: 'moderate',
  })
  assert.equal(params.encodings[0].maxBitrate, 800_000)

  await adapt(sender, { framesPerSecond: 10, frameHeight: 720, qualityLimitationReason: 'bandwidth' }, 10, {
    availableKbps: 2500,
    voiceYield: 'none',
  })
  assert.equal(params.encodings[0].priority, 'high')
  assert.equal(params.encodings[0].maxBitrate, 800_000)

  // Static 10 FPS desktop with proven BWE headroom (>= 1500 kbps) recovers cleanly back to scale 1 even with sticky qLim='bandwidth'
  for (let i = 0; i < 8; i++) {
    await adapt(sender, { framesPerSecond: 10, frameHeight: 720, qualityLimitationReason: 'bandwidth' }, 10, {
      availableKbps: 4000,
      voiceYield: 'none',
    })
  }
  assert.equal(params.encodings[0].scaleResolutionDownBy, 1)
})

test('chooseScreenCodec prefers hardware H.264, falls back to VP9 >=1080p on software H.264, and handles missing probes', () => {
  const mimes = ['video/VP8', 'video/H264', 'video/VP9', 'video/AV1']
  assert.equal(
    chooseScreenCodec(streamPresets['High detail'], mimes, {
      h264: { supported: true, powerEfficient: true, smooth: true },
    }),
    'h264',
  )
  assert.equal(
    chooseScreenCodec(streamPresets['High detail'], mimes, {
      h264: { supported: true, powerEfficient: false, smooth: true },
      vp9: { supported: true, powerEfficient: false, smooth: true },
    }),
    'vp9',
  )
  assert.equal(
    chooseScreenCodec(streamPresets['Data saver'], mimes, {
      h264: { supported: true, powerEfficient: false, smooth: true },
      vp9: { supported: true, powerEfficient: false, smooth: true },
    }),
    'h264',
  )
  assert.equal(chooseScreenCodec(sharpHD, mimes), 'h264')
  assert.equal(chooseScreenCodec(sharpHD, ['video/VP8', 'video/VP9']), 'vp9')
  assert.equal(chooseScreenCodec(streamPresets['Data saver'], ['video/VP8', 'video/VP9']), 'vp8')
  assert.equal(screenEncoding(streamPresets['High detail'], 'vp9', 30).videoCodec, 'vp9')
  // Hardware VP9 preferred when H.264 is SW-only
  assert.equal(
    chooseScreenCodec(streamPresets['High detail'], mimes, {
      h264: { supported: true, powerEfficient: false },
      vp9: { supported: true, powerEfficient: true },
      av1: { supported: true, powerEfficient: true },
    }),
    'vp9',
  )
  // Never AV1, also where only AV1 has hardware: LiveKit cannot encrypt it end to end
  assert.equal(
    chooseScreenCodec(streamPresets['High detail'], mimes, {
      h264: { supported: true, powerEfficient: false },
      vp9: { supported: true, powerEfficient: false },
      av1: { supported: true, powerEfficient: true },
    }),
    'vp9',
  )
})

test('initialScreenBitrate boosts low-RTT direct links cleanly', () => {
  assert.equal(initialScreenBitrate(streamPresets['High detail'], 30), 6_000_000)
  assert.equal(initialScreenBitrate(sharpHD, 35), 5_000_000)
  assert.equal(initialScreenBitrate(streamPresets['Data saver'], 25), 3_000_000)
  assert.equal(initialScreenBitrate({ height: 1440, mbps: 4 }, 25), 4_000_000)
  // Mid RTT stays on existing defaults
  assert.equal(initialScreenBitrate(streamPresets['High detail'], 120), 4_500_000)
  assert.equal(initialScreenBitrate(sharpHD, 120), 3_500_000)
})

test('regression (Reports #19/#20): warmupTicks ignores startup BWE glitch and step 1 avoids 800 kbps cliff', async () => {
  const adapt = motionController({ targetMaxBitrate: 24_000_000, warmupTicks: 4 })
  let params = {
    degradationPreference: 'maintain-resolution',
    encodings: [{ maxFramerate: 60, maxBitrate: 6_000_000, scaleResolutionDownBy: 1, priority: 'high' }],
  }
  const sender = {
    track: { readyState: 'live', contentHint: 'detail', getSettings: () => ({ height: 1440 }) },
    getParameters: () => structuredClone(params),
    setParameters: async (next) => {
      params = structuredClone(next)
    },
  }

  // First 4 ticks: startup Frame-0 / BWE ramp at 300 kbps and 0-1 FPS must NOT trigger stepDown
  for (let i = 0; i < 4; i++) {
    await adapt(sender, { framesPerSecond: 1, frameHeight: 1440, qualityLimitationReason: 'bandwidth' }, 56, {
      availableKbps: 300,
      voiceYield: 'none',
    })
  }
  assert.equal(params.encodings[0].scaleResolutionDownBy, 1)
  assert.equal(params.encodings[0].maxBitrate, 6_000_000)

  // After warmup, step 1 with 0% loss and 0 PLI steps down gently with a 1.5 Mbps soft floor (never 800 kbps!)
  for (let i = 0; i < 2; i++) {
    await adapt(sender, { framesPerSecond: 1, frameHeight: 1440, qualityLimitationReason: 'bandwidth' }, 56, {
      availableKbps: 366,
      packetLossPct: 0,
      pliDelta: 0,
      voiceYield: 'none',
    })
  }
  assert.equal(params.encodings[0].scaleResolutionDownBy, 1.5)
  assert.equal(params.encodings[0].maxBitrate, 1_500_000)
})

test('regression (Report #24): scaleResetGuard blocks 0-1 FPS reinit cascade after setParameters', async () => {
  const events = []
  const adapt = motionController({
    targetMaxBitrate: 4_000_000,
    onAdapt: (e) => events.push(e),
  })
  let params = {
    degradationPreference: 'maintain-resolution',
    encodings: [{ maxFramerate: 60, maxBitrate: 4_000_000, scaleResolutionDownBy: 1, priority: 'high' }],
  }
  const sender = {
    track: { readyState: 'live', contentHint: 'detail', getSettings: () => ({ height: 1440 }) },
    getParameters: () => structuredClone(params),
    setParameters: async (next) => {
      params = structuredClone(next)
    },
  }

  // Initial real collapse triggers one stepDown to 1.5
  await adapt(sender, { framesPerSecond: 1, frameHeight: 1440, qualityLimitationReason: 'bandwidth' }, 48, {
    availableKbps: 200,
    voiceYield: 'none',
  })
  await adapt(sender, { framesPerSecond: 1, frameHeight: 1440, qualityLimitationReason: 'bandwidth' }, 48, {
    availableKbps: 200,
    voiceYield: 'none',
  })
  assert.equal(params.encodings[0].scaleResolutionDownBy, 1.5)
  assert.equal(events.length, 1)

  // Next 2 ticks: 0 FPS caused by encoder reset after scale change must NOT bypass cooldown
  await adapt(sender, { framesPerSecond: 0, frameHeight: 960, qualityLimitationReason: 'bandwidth' }, 48, {
    availableKbps: 200,
    voiceYield: 'none',
  })
  await adapt(sender, { framesPerSecond: 0, frameHeight: 960, qualityLimitationReason: 'bandwidth' }, 48, {
    availableKbps: 200,
    voiceYield: 'none',
  })
  assert.equal(params.encodings[0].scaleResolutionDownBy, 1.5)
  assert.equal(events.length, 1)
})

test('regression (Reports #25/#26): 540p / 800 kbps trap unlocks and recovers at 900-1300 kbps BWE', async () => {
  const adapt = motionController({ targetMaxBitrate: 4_000_000 })
  let params = {
    degradationPreference: 'balanced',
    encodings: [{ maxFramerate: 60, maxBitrate: 800_000, scaleResolutionDownBy: 2.6667, priority: 'high' }],
  }
  const sender = {
    track: { readyState: 'live', contentHint: 'detail', getSettings: () => ({ height: 1440 }) },
    getParameters: () => structuredClone(params),
    setParameters: async (next) => {
      params = structuredClone(next)
    },
  }

  // Trigger one stepDown so bitrateStep > 0 and detailFallback = true (matching live trapped state)
  for (let i = 0; i < 3; i++) {
    await adapt(sender, { framesPerSecond: 1, frameHeight: 540, qualityLimitationReason: 'bandwidth' }, 21, {
      availableKbps: 500,
      voiceYield: 'none',
    })
  }
  assert.equal(params.encodings[0].maxBitrate, 800_000)

  // Now source-paced 21/21 FPS with 0% loss and BWE hovering at 950-1300 kbps (< 1500 kbps!)
  for (let i = 0; i < 30; i++) {
    await adapt(sender, { framesPerSecond: 21, frameHeight: 540, qualityLimitationReason: 'bandwidth' }, 21, {
      availableKbps: 1100,
      packetLossPct: 0,
      pliDelta: 0,
      voiceYield: 'none',
    })
  }
  assert.equal(params.encodings[0].scaleResolutionDownBy, 1, 'Stream must escape 540p trap back to 1440p')
  assert.ok(
    params.encodings[0].maxBitrate > 800_000,
    `Expected maxBitrate to unlock above 800 kbps (got ${params.encodings[0].maxBitrate})`,
  )
})

test('proactive upward probing ramps 6 Mbps up to 24 Mbps when BWE tracks currentMax cleanly', async () => {
  const events = []
  const adapt = motionController({
    targetMaxBitrate: 24_000_000,
    onAdapt: (e) => events.push(e),
  })
  let params = {
    degradationPreference: 'maintain-resolution',
    encodings: [{ maxFramerate: 60, maxBitrate: 6_000_000, scaleResolutionDownBy: 1, priority: 'high' }],
  }
  const sender = {
    track: { readyState: 'live', contentHint: 'detail', getSettings: () => ({ height: 1440 }) },
    getParameters: () => structuredClone(params),
    setParameters: async (next) => {
      params = structuredClone(next)
    },
  }

  for (let i = 0; i < 20; i++) {
    // GCC reports availableKbps ~1.0x currentMax (caged by cap) with 0% loss and no bandwidth limitation
    await adapt(sender, { framesPerSecond: 60, frameHeight: 1440, qualityLimitationReason: 'none' }, 60, {
      availableKbps: Math.round(params.encodings[0].maxBitrate / 1000),
      packetLossPct: 0,
      pliDelta: 0,
      voiceYield: 'none',
    })
  }
  assert.equal(params.encodings[0].maxBitrate, 24_000_000)
  assert.ok(events.some((e) => e.kind === 'rampUp' && e.reason === 'proactive-probe'))
})
