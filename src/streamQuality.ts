import type { StreamQuality } from './model'
import type { TrackPublishOptions } from 'livekit-client'

export const sharpHD = { height: 1080, fps: 60, mbps: 16, priority: 'detail' } as const
export const streamPresets = {
  'Data saver': { height: 720, fps: 30, mbps: 4, priority: 'motion' },
  'Sharp HD': sharpHD,
  Smooth: { height: 1080, fps: 60, mbps: 12, priority: 'motion' },
  'High detail': { height: 1440, fps: 60, mbps: 24, priority: 'detail' },
} as const

// Only these four values belong to the server. Devices and loopback stay on the PC.
export function streamValues({ height, fps, mbps, priority }: StreamQuality): StreamQuality {
  return { height, fps, mbps, priority }
}

export function sameStream(a: StreamQuality | null, b: StreamQuality | null) {
  return (
    a === b ||
    (!!a && !!b && a.height === b.height && a.fps === b.fps && a.mbps === b.mbps && a.priority === b.priority)
  )
}

export function personalQuality(saved: Partial<StreamQuality> & { streamVersion?: number }) {
  // Older clients saved all four defaults even after a microphone-only change.
  const previous = { height: 720, fps: 60, mbps: 6, priority: 'detail' } as const
  const quality = streamValues({ ...sharpHD, ...saved })
  return !saved.streamVersion && sameStream(quality, previous) ? sharpHD : quality
}

/**
 * Safe initial publish bitrate for screen shares.
 *
 * LiveKit seeds SDP `x-google-start-bitrate` at 90% of `screenShareEncoding.maxBitrate`
 * without capping screen shares to 1 Mbps, and also advertises this value to the SFU
 * StreamAllocator. Publishing straight at 16–24 Mbps on a 200+ ms RTT or constrained
 * uplink causes Frame-0 keyframe drops, PLI storms, GCC collapse to 1 FPS, or SFU pauses
 * on friends. Starting at a clean 2.5–4.5 Mbps ensures crisp Frame 0 decode, and
 * `motionController` ramps smoothly up to the user's chosen ceiling whenever real uplink
 * headroom (`availableOutgoingBitrate`) allows.
 */
export type ScreenVideoCodec = 'h264' | 'vp9' | 'vp8'
export type CodecProbeResult = { supported: boolean; powerEfficient?: boolean; smooth?: boolean }

/**
 * Picks the best available screen-share codec across AMD, NVIDIA, and Intel GPUs:
 * 1. Hardware-accelerated H.264 (universal decode, lowest CPU usage)
 * 2. Hardware-accelerated VP9 (universal decode, high efficiency)
 * 3. VP9 software fallback on >=1080p when H.264 falls back to CPU OpenH264
 * 4. H.264 / VP8 default when capability probes are unavailable.
 * Never AV1: LiveKit cannot encrypt it end to end and would drop every frame.
 */
export function chooseScreenCodec(
  quality: Pick<StreamQuality, 'height' | 'fps' | 'mbps'>,
  availableMimeTypes: readonly string[],
  probes?: Partial<Record<ScreenVideoCodec, CodecProbeResult>>,
): ScreenVideoCodec {
  const mimes = new Set(availableMimeTypes.map((m) => m.toLowerCase()))
  const has = (mime: string) => mimes.has(mime)
  if (has('video/h264') && probes?.h264?.supported && probes.h264.powerEfficient) return 'h264'
  if (has('video/vp9') && probes?.vp9?.supported && probes.vp9.powerEfficient) return 'vp9'
  if (has('video/h264')) {
    if (!probes?.h264) return 'h264'
    if (quality.height >= 1080 && has('video/vp9') && (!probes.vp9 || probes.vp9.supported)) return 'vp9'
    return 'h264'
  }
  if (quality.height >= 1080 && has('video/vp9')) return 'vp9'
  return 'vp8'
}

export function initialScreenBitrate(
  { height, mbps }: Pick<StreamQuality, 'height' | 'mbps'>,
  rttMs?: number | null,
): number {
  const target = mbps * 1_000_000
  let safeStart = height >= 1440 ? 4_500_000 : height >= 1080 ? 3_500_000 : 2_500_000
  if (typeof rttMs === 'number' && Number.isFinite(rttMs) && rttMs > 0) {
    if (rttMs >= 350) safeStart = Math.min(safeStart, 2_000_000)
    else if (rttMs >= 220) safeStart = Math.min(safeStart, 2_800_000)
    else if (rttMs <= 80) safeStart = height >= 1440 ? 6_000_000 : height >= 1080 ? 5_000_000 : 3_000_000
  }
  return Math.min(target, safeStart)
}

export function screenEncoding(
  quality: StreamQuality,
  codecOrH264: boolean | ScreenVideoCodec,
  rttMs?: number | null,
): TrackPublishOptions {
  const { fps, priority } = quality
  const videoCodec: ScreenVideoCodec =
    typeof codecOrH264 === 'boolean' ? (codecOrH264 ? 'h264' : 'vp8') : codecOrH264
  return {
    // Keep single-layer hardware H.264 active on Windows (simulcast causes Chromium to fall back to software OpenH264).
    simulcast: false,
    // Every Lucid client is Chromium/Electron with identical codec support; never spawn a second VP8 software backup encoder.
    backupCodec: false,
    videoCodec,
    // Start at a congestion-safe bitrate; motionController ramps smoothly up to quality.mbps when BWE confirms headroom.
    screenShareEncoding: {
      maxBitrate: initialScreenBitrate(quality, rttMs),
      maxFramerate: fps,
      priority: 'high',
    },
    // Motion uses balanced so WebRTC never collapses to 1 FPS. Detail starts at maintain-resolution
    // for crisp text, while motionController dynamically switches it to balanced if FPS collapses.
    degradationPreference: priority === 'motion' ? 'balanced' : 'maintain-resolution',
  }
}

export type StreamAdaptExtras = {
  packetLossPct?: number
  pliDelta?: number
  availableKbps?: number
  voiceYielded?: boolean
  voiceYield?: 'none' | 'moderate' | 'severe'
}

export type StreamAdaptEvent = {
  kind: 'stepDown' | 'stepUp' | 'rampUp' | 'voiceYield' | 'clamp'
  reason: string
  scale: number
  maxBitrate?: number
  degradationPreference?: RTCDegradationPreference
  priority?: RTCPriorityType
  fps: number
  sourceFps: number
  availableKbps?: number
}

export type MotionControllerOptions = {
  targetMaxBitrate?: number
  warmupTicks?: number
  onAdapt?: (event: StreamAdaptEvent) => void
}

export type StreamMetricsState = {
  pliCount?: number
  packetsLost?: number
  packetsSent?: number
}

export type ExtractedStreamMetrics = {
  outbound: RTCOutboundRtpStreamStats
  sourceFps: number
  extras: StreamAdaptExtras
  nextState: StreamMetricsState
}

/**
 * Extracts outbound video metrics (capture FPS, PLI keyframe storm count,
 * receiver packet loss, and available uplink bandwidth) from WebRTC stats reports.
 */
export function extractStreamMetrics(
  trackReport: ReadonlyMap<string, any> | undefined,
  transportReport?: ReadonlyMap<string, any> | undefined,
  prev?: StreamMetricsState,
): ExtractedStreamMetrics | null {
  if (!trackReport) return null
  let outbound: any
  let remoteInbound: any
  let availableBps: number | undefined

  const scanCandidate = (r: any) => {
    if (
      r?.type === 'candidate-pair' &&
      (r.nominated || r.state === 'succeeded') &&
      typeof r.availableOutgoingBitrate === 'number' &&
      r.availableOutgoingBitrate > 0
    ) {
      availableBps = r.availableOutgoingBitrate
    }
  }

  trackReport.forEach((r) => {
    if (!r) return
    if (r.type === 'outbound-rtp' && r.kind === 'video') {
      // Pick the active video outbound stream with the highest bytes/frame activity.
      if (!outbound || (r.bytesSent ?? 0) >= (outbound.bytesSent ?? 0)) outbound = r
    } else if (r.type === 'remote-inbound-rtp' && r.kind === 'video') {
      remoteInbound = r
    } else {
      scanCandidate(r)
    }
  })

  if (!outbound) return null

  if (outbound.remoteId) {
    const linked = trackReport.get(outbound.remoteId)
    if (linked?.type === 'remote-inbound-rtp') remoteInbound = linked
  }

  if (availableBps === undefined && transportReport) {
    transportReport.forEach((r) => {
      if (!r) return
      if (
        !remoteInbound &&
        r.type === 'remote-inbound-rtp' &&
        r.kind === 'video' &&
        r.ssrc === outbound.ssrc
      ) {
        remoteInbound = r
      }
      scanCandidate(r)
    })
  }

  const mediaSource = outbound.mediaSourceId ? trackReport.get(outbound.mediaSourceId) : undefined
  const sourceFps = typeof mediaSource?.framesPerSecond === 'number' ? mediaSource.framesPerSecond : 0

  const pliCount = typeof outbound.pliCount === 'number' ? outbound.pliCount : undefined
  const pliDelta =
    pliCount !== undefined && prev?.pliCount !== undefined && pliCount >= prev.pliCount
      ? pliCount - prev.pliCount
      : 0

  const packetsSent = typeof outbound.packetsSent === 'number' ? outbound.packetsSent : undefined
  const packetsLost = typeof remoteInbound?.packetsLost === 'number' ? remoteInbound.packetsLost : undefined

  let packetLossPct: number | undefined
  if (typeof remoteInbound?.fractionLost === 'number' && remoteInbound.fractionLost >= 0) {
    packetLossPct = remoteInbound.fractionLost * 100
  } else if (
    packetsLost !== undefined &&
    packetsSent !== undefined &&
    prev?.packetsLost !== undefined &&
    prev?.packetsSent !== undefined
  ) {
    const lostDelta = Math.max(0, packetsLost - prev.packetsLost)
    const sentDelta = Math.max(0, packetsSent - prev.packetsSent)
    const total = lostDelta + sentDelta
    if (total > 0) packetLossPct = (lostDelta / total) * 100
  }

  const extras: StreamAdaptExtras = {
    pliDelta,
    ...(packetLossPct !== undefined ? { packetLossPct } : {}),
    ...(availableBps !== undefined ? { availableKbps: Math.round(availableBps / 1000) } : {}),
  }

  return {
    outbound: outbound as RTCOutboundRtpStreamStats,
    sourceFps,
    extras,
    nextState: { pliCount, packetsLost, packetsSent },
  }
}

const BITRATE_FACTORS = [1, 0.65, 0.4, 0.25] as const
const MIN_VIDEO_BITRATE = 800_000

/**
 * Adaptive screen-share controller protecting both Motion and Detail streams
 * against 1 FPS slideshows, 0 FPS encoder stalls, CPU/GPU overload, bandwidth
 * drops and PLI keyframe storms — smoothly ramping up from the safe initial
 * start bitrate to the user's chosen ceiling when uplink headroom permits,
 * and coordinating cleanly with voice-first yield on a single RTCRtpSender.
 */
export function motionController(options?: MotionControllerOptions) {
  let slow = 0
  let stable = 0
  let rampTicks = 0
  let stepDownCooldown = 0
  let scaleResetGuard = 0
  let ticks = 0
  const warmupTicks = options?.warmupTicks ?? 0
  let prevHeight: number | undefined
  let pending = false
  let ceilingBitrate: number | undefined = options?.targetMaxBitrate
  let bitrateStep = 0
  let detailFallback = false
  let lastYield: 'none' | 'moderate' | 'severe' = 'none'
  let preYieldBitrate: number | undefined
  let preYieldDeg: RTCDegradationPreference | undefined

  return async (
    sender: RTCRtpSender,
    stats: RTCOutboundRtpStreamStats,
    sourceFps = 0,
    extras?: StreamAdaptExtras,
  ) => {
    const track = sender.track
    if (pending || !track || track.readyState !== 'live') return
    const isMotion = track.contentHint === 'motion'
    const isDetail = track.contentHint === 'detail'
    if (!isMotion && !isDetail) return

    const params = sender.getParameters()
    const encoding = params.encodings[0]
    const height = track.getSettings().height
    const limit = encoding?.maxFramerate
    if (!height || !limit || params.encodings.length !== 1) return

    const heightShrank = prevHeight !== undefined && height < prevHeight
    prevHeight = height

    const yieldLevel: 'none' | 'moderate' | 'severe' =
      extras?.voiceYield ?? (extras?.voiceYielded ? 'moderate' : 'none')
    const voiceYielded = yieldLevel !== 'none'

    if (ceilingBitrate === undefined && encoding.maxBitrate && !voiceYielded) {
      ceilingBitrate = encoding.maxBitrate
    }

    // Unified voice-first yield handling on the screen-share sender (avoids fighting a separate controller).
    if (extras?.voiceYield !== undefined && yieldLevel !== lastYield) {
      if (yieldLevel !== 'none') {
        if (lastYield === 'none') {
          preYieldBitrate = encoding.maxBitrate
          preYieldDeg = params.degradationPreference
        }
        const base = preYieldBitrate ?? encoding.maxBitrate ?? ceilingBitrate ?? 3_500_000
        const yieldFloor = yieldLevel === 'severe' ? 1_000_000 : 1_500_000
        const scaled = Math.round(base * (yieldLevel === 'severe' ? 0.45 : 0.65))
        // Never raise maxBitrate above the current/pre-yield cap when entering or tightening voice yield.
        const targetBitrate = Math.min(base, Math.max(Math.min(base, yieldFloor), scaled))
        encoding.maxBitrate =
          yieldLevel === 'severe' && encoding.maxBitrate !== undefined
            ? Math.min(encoding.maxBitrate, targetBitrate)
            : targetBitrate
        encoding.priority = yieldLevel === 'severe' ? 'very-low' : 'low'
        params.degradationPreference = 'balanced'
      } else {
        encoding.priority = 'high'
        if (preYieldBitrate !== undefined) encoding.maxBitrate = preYieldBitrate
        if (preYieldDeg !== undefined && !detailFallback) params.degradationPreference = preYieldDeg
        preYieldBitrate = undefined
        preYieldDeg = undefined
      }
      lastYield = yieldLevel
      slow = 0
      stable = 0
      rampTicks = 0
      stepDownCooldown = Math.max(stepDownCooldown, 3)
      pending = true
      try {
        await sender.setParameters(params)
        options?.onAdapt?.({
          kind: 'voiceYield',
          reason: yieldLevel === 'none' ? 'voice-yield-released' : 'voice-yield-' + yieldLevel,
          scale: encoding.scaleResolutionDownBy ?? 1,
          maxBitrate: encoding.maxBitrate,
          degradationPreference: params.degradationPreference,
          priority: encoding.priority,
          fps: stats.framesPerSecond ?? 0,
          sourceFps,
          availableKbps: extras?.availableKbps,
        })
      } finally {
        pending = false
      }
      return
    }

    ticks += 1
    if (stepDownCooldown > 0) stepDownCooldown -= 1
    const inScaleReset = scaleResetGuard > 0
    if (scaleResetGuard > 0) scaleResetGuard -= 1

    // Allow initial BWE probing and Frame-0 encoding to settle before triggering stepDowns.
    if (warmupTicks > 0 && ticks <= warmupTicks && (extras?.pliDelta ?? 0) < 8) return

    const actual = stats.framesPerSecond ?? 0
    const pliStorm = (extras?.pliDelta ?? 0) >= 4
    const highLoss = (extras?.packetLossPct ?? 0) >= 5
    // When OS capture produces fewer frames than the stream cap (static desktop at 2-12 FPS or a
    // 30 FPS game) and the encoder delivers >= 85% of captured frames without PLI storms or heavy
    // loss, the encoder is keeping up 100% with the source — never treat it as lag or collapse.
    const sourcePaced = sourceFps > 0 && actual >= Math.max(1, sourceFps * 0.85) && !pliStorm && !highLoss
    const encoderBehindSource = sourceFps > 0 ? actual < sourceFps * 0.75 : actual < limit * 0.75
    const reasonLimited =
      stats.qualityLimitationReason === 'cpu' || stats.qualityLimitationReason === 'bandwidth'
    const bweConstrained =
      !sourcePaced &&
      extras?.availableKbps !== undefined &&
      extras.availableKbps > 0 &&
      encoding.maxBitrate !== undefined &&
      encoderBehindSource &&
      (encoding.maxBitrate > extras.availableKbps * 1350 ||
        (stats.qualityLimitationReason === 'bandwidth' && encoding.maxBitrate > extras.availableKbps * 1000))
    // OpenH264 and hardware encoders can also drop frames while reporting no limitation,
    // including when capturing 24-30 FPS games/videos inside a 60 FPS stream.
    const fpsLag =
      !sourcePaced &&
      ((sourceFps >= limit * 0.75 && actual < sourceFps * 0.6) ||
        (sourceFps >= 12 && actual < sourceFps * 0.55))
    const limited = !sourcePaced && (reasonLimited || fpsLag || pliStorm || highLoss || bweConstrained)

    const severeCollapse =
      !sourcePaced &&
      ((actual <= 10 && (sourceFps >= 5 || reasonLimited || pliStorm || highLoss)) ||
        (actual === 0 && (sourceFps >= 5 || reasonLimited || pliStorm)))

    const emergency = pliStorm || (!inScaleReset && !sourcePaced && actual <= 2 && sourceFps >= 8)

    const scale = encoding.scaleResolutionDownBy ?? 1
    const encodedHeight =
      typeof stats.frameHeight === 'number' && stats.frameHeight > 0 ? stats.frameHeight : undefined

    const currentCapKbps = encoding.maxBitrate ? encoding.maxBitrate / 1000 : 1500
    const recoverBweFloorKbps = Math.min(1500, Math.max(600, Math.round(currentCapKbps * 0.75)))

    // Smoothly ramp maxBitrate upward from safe start rate toward user ceiling when link proves real headroom.
    const currentMax = encoding.maxBitrate
    const canRampBitrate =
      !limited &&
      (!reasonLimited ||
        (extras?.availableKbps !== undefined && extras.availableKbps >= recoverBweFloorKbps)) &&
      !voiceYielded &&
      scale <= 1.001 &&
      bitrateStep === 0 &&
      !detailFallback &&
      ceilingBitrate !== undefined &&
      currentMax !== undefined &&
      currentMax < ceilingBitrate &&
      (extras?.pliDelta ?? 0) < 2 &&
      (extras?.packetLossPct ?? 0) < 2
    if (canRampBitrate && ceilingBitrate !== undefined && currentMax !== undefined) {
      const availBps = extras?.availableKbps ? extras.availableKbps * 1000 : undefined
      const safeCap =
        availBps !== undefined ? Math.min(ceilingBitrate, Math.round(availBps * 0.85)) : ceilingBitrate
      const minRampDelta = currentMax < 1_500_000 ? 100_000 : 150_000
      const headroomReady =
        safeCap >= currentMax * 1.15 || (safeCap > currentMax + minRampDelta && safeCap >= ceilingBitrate)
      const proactiveProbeReady =
        availBps !== undefined &&
        (!reasonLimited || (sourcePaced && currentMax <= 1_800_000)) &&
        (extras?.pliDelta ?? 0) === 0 &&
        (extras?.packetLossPct ?? 0) < 1 &&
        availBps >= currentMax * 0.85
      if (headroomReady) {
        rampTicks += 1
        if (rampTicks >= (availBps !== undefined ? 3 : 4)) {
          const stepped = Math.round(currentMax * 1.45)
          const nextMax = stepped >= safeCap * 0.94 ? safeCap : Math.min(safeCap, stepped)
          if (nextMax > currentMax + minRampDelta) {
            rampTicks = 0
            encoding.maxBitrate = nextMax
            pending = true
            try {
              await sender.setParameters(params)
              options?.onAdapt?.({
                kind: 'rampUp',
                reason: availBps !== undefined ? 'bwe-headroom' : 'clean-ramp',
                scale,
                maxBitrate: nextMax,
                degradationPreference: params.degradationPreference,
                priority: encoding.priority,
                fps: actual,
                sourceFps,
                availableKbps: extras?.availableKbps,
              })
            } finally {
              pending = false
            }
            return
          }
        }
      } else if (proactiveProbeReady) {
        rampTicks += 1
        if (rampTicks >= 3) {
          const probeCap = Math.min(ceilingBitrate, Math.round(currentMax * 1.35))
          if (probeCap > currentMax + 150_000) {
            rampTicks = 0
            encoding.maxBitrate = probeCap
            pending = true
            try {
              await sender.setParameters(params)
              options?.onAdapt?.({
                kind: 'rampUp',
                reason: 'proactive-probe',
                scale,
                maxBitrate: probeCap,
                degradationPreference: params.degradationPreference,
                priority: encoding.priority,
                fps: actual,
                sourceFps,
                availableKbps: extras?.availableKbps,
              })
            } finally {
              pending = false
            }
            return
          }
        }
      } else {
        rampTicks = 0
      }
    } else {
      rampTicks = 0
    }

    const causeLabel = pliStorm
      ? 'pli-storm'
      : highLoss
        ? 'packet-loss'
        : bweConstrained || stats.qualityLimitationReason === 'bandwidth'
          ? 'bandwidth'
          : stats.qualityLimitationReason === 'cpu'
            ? 'cpu'
            : 'fps-lag'

    const computeNextBitrate = (direction: 'down' | 'up', nextBitrateStep: number): number | undefined => {
      if (ceilingBitrate === undefined || voiceYielded) return undefined
      const currentCap = encoding.maxBitrate ?? ceilingBitrate
      if (direction === 'down') {
        const minFloor = Math.min(currentCap, MIN_VIDEO_BITRATE)
        const stepped = Math.min(
          Math.round(ceilingBitrate * BITRATE_FACTORS[nextBitrateStep]),
          Math.round(currentCap * 0.65),
        )
        const rawBweCap =
          (bweConstrained || stats.qualityLimitationReason === 'bandwidth') &&
          extras?.availableKbps &&
          extras.availableKbps > 0
            ? Math.round(extras.availableKbps * 850)
            : stepped
        // Avoid slamming straight to 800 kbps on the very first transient BWE dip without real loss/PLI.
        const bweCap =
          nextBitrateStep <= 1 &&
          !pliStorm &&
          !highLoss &&
          (encodedHeight === undefined || encodedHeight > 360)
            ? Math.max(Math.min(currentCap, 1_500_000), rawBweCap)
            : rawBweCap
        // Never increase maxBitrate during stepDown / protect.
        return Math.max(minFloor, Math.min(currentCap, ceilingBitrate, stepped, bweCap))
      }
      const stepped = Math.round(ceilingBitrate * BITRATE_FACTORS[nextBitrateStep])
      const bweHeadroom =
        extras?.availableKbps && extras.availableKbps > 0
          ? Math.max(MIN_VIDEO_BITRATE, Math.round(currentCap * 1.45), Math.round(extras.availableKbps * 850))
          : ceilingBitrate
      return Math.max(currentCap, Math.min(ceilingBitrate, stepped, bweHeadroom))
    }

    if (isMotion) {
      // Motion prioritizes smoothness: step down on sustained drops (including 0 FPS freezes).
      // Normal pressure stops at 720p; severe collapse or heavy loss can step down to 540p so it never hits 1 FPS.
      const lagging = limited && ((actual > 0 && actual < limit * 0.75) || severeCollapse)
      const staticDesktopRecoverable =
        sourcePaced &&
        actual >= sourceFps * 0.9 &&
        (stats.qualityLimitationReason !== 'bandwidth' ||
          (extras?.availableKbps !== undefined && extras.availableKbps >= recoverBweFloorKbps))
      const motionHealthy =
        !limited &&
        (actual >= limit * 0.9 ||
          (sourceFps > 0 && sourceFps < limit && actual >= sourceFps * 0.9 && staticDesktopRecoverable))
      slow = lagging ? slow + 1 : 0
      stable = motionHealthy ? stable + 1 : 0

      const normalMaxScale = Math.max(1, height / 720)
      const severeMaxScale = Math.max(normalMaxScale, height / 540)
      const isSevere = severeCollapse || pliStorm || highLoss
      const maxScale = isSevere ? severeMaxScale : normalMaxScale
      const targetFloorHeight = isSevere ? 540 : 720
      const webrtcAlreadyScaled =
        encodedHeight !== undefined &&
        (encodedHeight <= targetFloorHeight ||
          (encodedHeight <= 720 && encodedHeight < (height / scale) * 0.9))
      const triggerTicks = pliStorm || (severeCollapse && actual <= 3) ? 2 : 3

      const needStepDown = slow >= triggerTicks && (stepDownCooldown === 0 || emergency)
      const needStepUp = stable >= 8 && (scale > 1 || bitrateStep > 0)
      // Only clamp scale immediately when the capture source height itself shrank (e.g. resized window),
      // never when maxScale toggles between severeMaxScale and normalMaxScale (which causes 1.5 <-> 2.0 oscillation).
      const needClampScale = heightShrank && scale > normalMaxScale

      if (!needStepDown && !needStepUp && !needClampScale) return

      let nextScale = scale
      let nextBitrateStep = bitrateStep
      let nextMaxBitrate: number | undefined
      if (needStepDown) {
        if (!webrtcAlreadyScaled) {
          nextScale = Math.min(maxScale, scale * 1.5)
        }
        if (
          (pliStorm || highLoss || bweConstrained || stats.qualityLimitationReason === 'bandwidth') &&
          !voiceYielded
        ) {
          nextBitrateStep = Math.min(BITRATE_FACTORS.length - 1, bitrateStep + 1)
          if (nextBitrateStep !== bitrateStep) {
            nextMaxBitrate = computeNextBitrate('down', nextBitrateStep)
          }
        }
      } else if (needStepUp) {
        nextScale =
          scale > normalMaxScale + 0.001 ? Math.max(normalMaxScale, scale / 1.5) : Math.max(1, scale / 1.5)
        if (nextScale <= 1.05) nextScale = 1
        if (!voiceYielded && bitrateStep > 0) {
          nextBitrateStep = bitrateStep - 1
          nextMaxBitrate = computeNextBitrate('up', nextBitrateStep)
        }
      } else if (needClampScale) {
        nextScale = normalMaxScale
      }

      const scaleChanged = Math.abs(nextScale - scale) >= 0.001
      const bitrateChanged =
        nextMaxBitrate !== undefined &&
        (encoding.maxBitrate === undefined || Math.abs(nextMaxBitrate - encoding.maxBitrate) >= 50_000)
      if (!scaleChanged && !bitrateChanged) {
        if (needStepUp && nextBitrateStep !== bitrateStep) bitrateStep = nextBitrateStep
        return
      }

      slow = stable = 0
      if (needStepDown) stepDownCooldown = 4
      if (scaleChanged) scaleResetGuard = 2
      encoding.scaleResolutionDownBy = nextScale
      if (bitrateChanged && nextMaxBitrate !== undefined) {
        bitrateStep = nextBitrateStep
        encoding.maxBitrate = nextMaxBitrate
      } else if (needStepUp && nextBitrateStep !== bitrateStep) {
        bitrateStep = nextBitrateStep
      }
      pending = true
      try {
        await sender.setParameters(params)
        options?.onAdapt?.({
          kind: needStepDown ? 'stepDown' : needStepUp ? 'stepUp' : 'clamp',
          reason: needStepDown ? causeLabel : needStepUp ? 'recovered' : 'clamp-scale',
          scale: nextScale,
          maxBitrate: encoding.maxBitrate,
          degradationPreference: params.degradationPreference,
          priority: encoding.priority,
          fps: actual,
          sourceFps,
          availableKbps: extras?.availableKbps,
        })
      } finally {
        pending = false
      }
      return
    }

    // Detail mode (e.g. Sharp HD 1080p60): preserve crisp native resolution under normal conditions,
    // but engage anti-1-FPS protection whenever bandwidth/CPU/PLI storms crush FPS below 15 FPS.
    const detailCollapsed =
      limited &&
      (actual < 15 || pliStorm || highLoss) &&
      (actual > 0 || sourceFps >= 5 || reasonLimited || pliStorm)
    const detailHealthy =
      !limited &&
      (!reasonLimited ||
        (sourcePaced &&
          extras?.availableKbps !== undefined &&
          extras.availableKbps >= recoverBweFloorKbps)) &&
      (actual >= Math.min(limit, 30) * 0.85 || (sourceFps > 0 && actual >= sourceFps * 0.85))
    slow = detailCollapsed ? slow + 1 : 0
    stable = detailHealthy ? stable + 1 : 0

    const detailNormalMaxScale = Math.max(1, height / 720)
    const detailSevere = actual <= 6 || pliStorm
    const detailMaxScale = Math.max(1, height / (detailSevere ? 540 : 720))
    const detailTargetFloorHeight = detailSevere ? 540 : 720
    const webrtcAlreadyScaled =
      encodedHeight !== undefined &&
      (encodedHeight <= detailTargetFloorHeight ||
        (encodedHeight <= 720 && encodedHeight < (height / scale) * 0.9))
    const needProtect = slow >= (actual <= 4 || pliStorm ? 2 : 3) && (stepDownCooldown === 0 || emergency)
    const needRecover = stable >= 8 && (scale > 1 || bitrateStep > 0 || detailFallback)
    const needClampScale = heightShrank && scale > detailNormalMaxScale

    if (!needProtect && !needRecover && !needClampScale) return

    let nextScale = scale
    let nextBitrateStep = bitrateStep
    let nextMaxBitrate: number | undefined
    let nextDeg = params.degradationPreference

    if (needProtect) {
      if (!webrtcAlreadyScaled) {
        nextScale = Math.min(detailMaxScale, scale * 1.5)
      }
      detailFallback = true
      nextDeg = 'balanced'
      if (!voiceYielded && ceilingBitrate !== undefined) {
        nextBitrateStep = Math.min(BITRATE_FACTORS.length - 1, bitrateStep + 1)
        if (nextBitrateStep !== bitrateStep) {
          nextMaxBitrate = computeNextBitrate('down', nextBitrateStep)
        }
      }
    } else if (needRecover) {
      nextScale =
        scale > detailNormalMaxScale + 0.001
          ? Math.max(detailNormalMaxScale, scale / 1.5)
          : Math.max(1, scale / 1.5)
      if (nextScale <= 1.05) nextScale = 1
      if (!voiceYielded && bitrateStep > 0) {
        nextBitrateStep = bitrateStep - 1
        nextMaxBitrate = computeNextBitrate('up', nextBitrateStep)
      }
      if (nextScale <= 1.001 && nextBitrateStep === 0 && !voiceYielded) {
        nextScale = 1
        detailFallback = false
        nextDeg = 'maintain-resolution'
      }
    } else if (needClampScale) {
      nextScale = detailNormalMaxScale
    }

    const scaleChanged = Math.abs(nextScale - scale) >= 0.001
    const bitrateChanged =
      nextMaxBitrate !== undefined &&
      (encoding.maxBitrate === undefined || Math.abs(nextMaxBitrate - encoding.maxBitrate) >= 50_000)
    const degChanged = nextDeg !== params.degradationPreference
    if (!scaleChanged && !bitrateChanged && !degChanged) {
      if (needRecover && nextBitrateStep !== bitrateStep) bitrateStep = nextBitrateStep
      return
    }

    slow = stable = 0
    if (needProtect) stepDownCooldown = 4
    if (scaleChanged) scaleResetGuard = 2
    encoding.scaleResolutionDownBy = nextScale
    if (nextDeg) params.degradationPreference = nextDeg
    if (bitrateChanged && nextMaxBitrate !== undefined) {
      bitrateStep = nextBitrateStep
      encoding.maxBitrate = nextMaxBitrate
    } else if (needRecover && nextBitrateStep !== bitrateStep) {
      bitrateStep = nextBitrateStep
    }
    pending = true
    try {
      await sender.setParameters(params)
      options?.onAdapt?.({
        kind: needProtect ? 'stepDown' : needRecover ? 'stepUp' : 'clamp',
        reason: needProtect ? causeLabel : needRecover ? 'recovered' : 'clamp-scale',
        scale: nextScale,
        maxBitrate: encoding.maxBitrate,
        degradationPreference: params.degradationPreference,
        priority: encoding.priority,
        fps: actual,
        sourceFps,
        availableKbps: extras?.availableKbps,
      })
    } finally {
      pending = false
    }
  }
}
