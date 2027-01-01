import { Clearwave } from './Clearwave'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ConnectionQuality,
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  type Participant,
  type RemoteAudioTrack,
  type LocalAudioTrack,
  type LocalParticipant,
  type LocalVideoTrack,
  type RemoteVideoTrack,
} from 'livekit-client'
import {
  Activity,
  ArrowLeftToLine,
  Ban,
  Camera,
  CameraOff,
  Check,
  CircleAlert,
  ExternalLink,
  ListMusic,
  Headphones,
  LayoutGrid,
  Lock,
  LockKeyhole,
  ShieldAlert,
  LogOut,
  Maximize,
  HeadphoneOff,
  MicOff,
  Monitor,
  MonitorUp,
  PanelTop,
  PenTool,
  PhoneOff,
  PictureInPicture2,
  Pin,
  Play,
  ScreenShareOff,
  Signal,
  Volume2,
  VolumeX,
  Users,
  X,
} from 'lucide-react'
import { voicePing } from './voicePing'
import { createCallEncryption, encryptEverything } from './callEncryption'
import { createCallKeys, securityText, type CallSecurity } from './callKeys'
import { contact, myIdentity, peer, requireIdentity } from './secure/identity'
import { callCue, type CallSnapshot } from './cues'
import { playCue } from './sounds'
import { enhance } from './enhance'
import { applyMicEncoding, keyName, micOptions, setInputVolume, syncMicMode } from './microphone'
import {
  SmartAudioController,
  VideoYieldController,
  formatSmartAudioDetail,
  publishSmartAudioState,
  type LiveKitQuality,
  type SmartAudioSnapshot,
  type StatsReportLike,
} from './smartAudio'
import { VoiceSettingsForm } from './VoiceSettings'
import Soundboard from './Soundboard'
import RoomMusic, { useMusicButton } from './RoomMusic'
import { StreamPopout } from './StreamPopout'
import { StreamDock } from './StreamDock'
import {
  AUDIENCE_COLORS,
  AUDIENCE_TOPIC,
  AudienceStore,
  createRate,
  DEFAULT_AUDIENCE_PERMISSIONS,
  decodeAudiencePacket,
  publishAudiencePacket,
  sanitizeAuthorName,
  type AudiencePacket,
  type AudiencePermissions,
  type AudienceTool,
  type TextSize,
  type TextStyle,
} from './audienceTools'
import { AudienceCanvas } from './AudienceCanvas'
import { AudiencePalette, HostAudiencePopover } from './AudienceToolbar'
import { setCameraBackground } from './cameraBackground'
import { Avatar, DisplayName, personColor } from './Avatar'
import { ProfileBanner } from './ProfileArt'
import type { RoomPlayer, Server, User, StreamQuality } from './model'
import { StreamQualityFields, clampStreamQuality, streamPresetState } from './StreamQualityFields'
import { FeatureBadge, useFeature, useFeatures } from './FeatureGate'
import { featureMessage } from '../server/features.mjs'
import {
  chooseScreenCodec,
  extractStreamMetrics,
  initialScreenBitrate,
  motionController,
  sameStream,
  screenEncoding,
  streamPresets,
  streamValues,
  type CodecProbeResult,
  type ScreenVideoCodec,
  type StreamMetricsState,
} from './streamQuality'
import {
  diagnostics,
  extractTransportStats,
  type DiagInboundScreenSample,
  type DiagOutboundScreenSample,
} from './diagnostics'
import {
  talkKey,
  getPreferences,
  savePreferences,
  subscribePreferences,
  type Preferences,
} from './preferences'
import { forgetWatchedStreams, rememberWatchedStreams, restoreWatchedStreams } from './watchedStreams'
export { localStreamQuality } from './preferences'
import './voice.css'

// phase drives the Lucid Status Line around the dock. A failed join and a dropped call are both failed.
type VoicePhase = 'connecting' | 'connected' | 'reconnecting' | 'failed'
type VoiceStatus = {
  muted: boolean
  deafened: boolean
  sharing: boolean
  connected: boolean
  phase: VoicePhase
}
type AudioControl = [boolean, React.Dispatch<React.SetStateAction<boolean>>]
type Props = {
  toggleMembers?: () => void
  master: number
  micControl: AudioControl
  speakerControl: AudioControl
  users: User[]
  me: number
  // The server of this room with its add-ons. A direct call has none.
  server?: Server
  player?: RoomPlayer
  spotifyClientId?: string
  volumes: Record<string, number>
  onVolume: (identity: string, volume: number) => void
  url: string
  token: string
  channelId: number
  channelName: string
  // The other person of a direct call.
  partner?: number
  // Hands a key message for this call to the chat socket.
  sendCallKey: (data: string, to?: number) => void
  outgoing: boolean
  topic?: string
  audioBitrate?: number
  serverStream?: StreamQuality | null
  onSpeakers: (ids: string[]) => void
  onLeave: () => void
  onStatus: (status: VoiceStatus) => void
  onPing: (ms: number | null) => void
  // Fetches a fresh LiveKit token for this channel. The join token expires after five minutes.
  turn?: VoiceRelay
  onRouteFailure?: () => void
  onReconnect?: () => void
}
type Source = Awaited<ReturnType<typeof window.drift.sources>>[number]
type VideoTrack = LocalVideoTrack | RemoteVideoTrack

const unsecured: CallSecurity = { phase: 'starting', waiting: [], slow: [], failed: [] }

function message(e: unknown) {
  return e instanceof Error ? e.message : String(e)
}

function mapConnectionQuality(quality: ConnectionQuality): LiveKitQuality {
  if (quality === ConnectionQuality.Excellent) return 'excellent'
  if (quality === ConnectionQuality.Good) return 'good'
  if (quality === ConnectionQuality.Poor) return 'poor'
  if (quality === ConnectionQuality.Lost) return 'lost'
  return 'unknown'
}

function sameSmartDisplay(a: SmartAudioSnapshot | null, b: SmartAudioSnapshot | null) {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.enabled === b.enabled &&
    a.adapted === b.adapted &&
    a.health === b.health &&
    a.targetKbps === b.targetKbps &&
    a.ceilingKbps === b.ceilingKbps &&
    a.adaptivePtime === b.adaptivePtime &&
    a.videoYield === b.videoYield &&
    a.reason === b.reason &&
    a.rttMs === b.rttMs &&
    a.queuingDelayMs === b.queuingDelayMs &&
    a.packetLossPct === b.packetLossPct &&
    a.jitterMs === b.jitterMs
  )
}

function localVideoSenders(client: Room | undefined): RTCRtpSender[] {
  const self = client?.localParticipant
  if (!self) return []
  const senders: RTCRtpSender[] = []
  for (const source of [Track.Source.Camera, Track.Source.ScreenShare]) {
    const sender = self.getTrackPublication(source)?.videoTrack?.sender
    if (sender) senders.push(sender)
  }
  return senders
}

function localCameraSenders(client: Room | undefined): RTCRtpSender[] {
  const sender = client?.localParticipant?.getTrackPublication(Track.Source.Camera)?.videoTrack?.sender
  return sender ? [sender] : []
}

function Sound({
  context,
  enhancement,
  track,
  volume,
  output,
  muted,
  blocked,
}: {
  track: RemoteAudioTrack
  context?: AudioContext
  enhancement: string
  volume: number
  output: string
  muted: boolean
  blocked: (reason: string) => void
}) {
  const ref = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const audio = ref.current!
    if (context) {
      audio.muted = true
      track.setWebAudioPlugins(enhance(context, enhancement))
      track.attach(audio)
      return () => {
        track.detach(audio)
        track.setWebAudioPlugins([])
      }
    }
    track.setWebAudioPlugins([])
    track.attach(audio)
    return () => {
      track.detach(audio)
    }
  }, [track, context, enhancement])
  useEffect(() => {
    const el = ref.current!
    if (context) {
      track.setVolume(muted ? 0 : volume / 100)
      el.muted = true
    } else {
      el.muted = muted
      el.volume = Math.min(1, Math.max(0, volume / 100))
    }
    const ensurePlay = () => {
      if (muted || document.hidden) return
      if (!context && el.paused) {
        el.play().catch((e) => {
          if (e.name === 'NotAllowedError') blocked('Tap Enable sound to resume voice playback.')
        })
      } else if (context) {
        el.play().catch((e) => {
          if (e.name === 'NotAllowedError') blocked('Click to enable voice playback.')
        })
      }
    }
    ensurePlay()
    document.addEventListener('visibilitychange', ensurePlay)
    window.addEventListener('pageshow', ensurePlay)
    window.addEventListener('focus', ensurePlay)
    return () => {
      document.removeEventListener('visibilitychange', ensurePlay)
      window.removeEventListener('pageshow', ensurePlay)
      window.removeEventListener('focus', ensurePlay)
    }
  }, [track, context, volume, muted, blocked, enhancement])
  useEffect(() => {
    let active = true
    const audio = ref.current!
    if (audio.setSinkId)
      audio.setSinkId(output).catch(() => {
        if (!active) return
        blocked('Selected speakers unavailable. Check your audio settings.')
      })
    return () => {
      active = false
    }
  }, [track, output, blocked])
  return <audio ref={ref} autoPlay playsInline muted={context ? true : muted} />
}

function isWindowPaused() {
  return document.hidden || document.documentElement.hasAttribute('data-art-paused')
}

function isWindowInactive() {
  return document.documentElement.hasAttribute('data-inactive')
}

function wantsSubscription(pub: { isDesired?: boolean; isSubscribed?: boolean }) {
  return typeof pub.isDesired === 'boolean' ? pub.isDesired : !!pub.isSubscribed
}

function Video({
  track,
  screen,
  local,
  streamPaused,
  videoRef,
  onStats,
}: {
  track: VideoTrack
  screen: boolean
  local: boolean
  streamPaused?: boolean
  videoRef?: React.RefObject<HTMLVideoElement | null>
  onStats?: (stats: string) => void
}) {
  const internalRef = useRef<HTMLVideoElement>(null)
  const ref = videoRef ?? internalRef
  const [stats, showStats] = useState('')
  const onStatsRef = useRef(onStats)
  onStatsRef.current = onStats
  useEffect(() => {
    const el = ref.current!
    track.attach(el)
    const ensurePlay = () => {
      if (document.hidden) return
      if (el.paused) void el.play().catch(() => {})
    }
    ensurePlay()
    el.addEventListener('loadedmetadata', ensurePlay)
    document.addEventListener('visibilitychange', ensurePlay)
    window.addEventListener('pageshow', ensurePlay)
    window.addEventListener('focus', ensurePlay)
    const mediaTrack = track.mediaStreamTrack
    mediaTrack?.addEventListener?.('unmute', ensurePlay)
    let active = true
    let ticks = 0
    let previous: { bytes: number; time: number } | undefined
    async function read() {
      if (!active || !screen) return
      const paused = isWindowPaused()
      if (paused) return
      if (!local && isWindowInactive() && ++ticks % 3 !== 0) return
      const report = await track.getRTCStatsReport().catch(() => undefined)
      if (!active || !report) return
      report.forEach((r) => {
        if (r.type !== (local ? 'outbound-rtp' : 'inbound-rtp') || r.kind !== 'video') return
        const bytes = local ? r.bytesSent : r.bytesReceived
        const rate =
          previous && r.timestamp > previous.time
            ? ((bytes - previous.bytes) * 8) / (r.timestamp - previous.time) / 1000
            : undefined
        previous = { bytes, time: r.timestamp }
        const width = r.frameWidth
        const height = r.frameHeight
        const next = [
          local ? 'Sending' : 'Receiving',
          width && height && width + ' × ' + height,
          r.framesPerSecond != null && Math.round(r.framesPerSecond) + ' FPS',
          rate != null && rate >= 0 && rate.toFixed(1) + ' Mbps',
          streamPaused && !local && 'Paused by network',
          r.qualityLimitationReason === 'bandwidth' && 'Network limited',
          r.qualityLimitationReason === 'cpu' && 'CPU limited',
        ]
          .filter(Boolean)
          .join(' · ')
        showStats((prev) => {
          if (prev !== next) onStatsRef.current?.(next)
          return prev === next ? prev : next
        })
      })
    }
    const timer = screen ? window.setInterval(read, 1400) : undefined
    return () => {
      active = false
      clearInterval(timer)
      el.removeEventListener('loadedmetadata', ensurePlay)
      document.removeEventListener('visibilitychange', ensurePlay)
      window.removeEventListener('pageshow', ensurePlay)
      window.removeEventListener('focus', ensurePlay)
      mediaTrack?.removeEventListener?.('unmute', ensurePlay)
      track.detach(el)
    }
  }, [track, screen, local, streamPaused, ref])
  useEffect(() => {
    if (!streamPaused && ref.current?.paused) void ref.current.play().catch(() => {})
  }, [streamPaused, ref])
  return (
    <>
      <video
        ref={ref}
        autoPlay
        playsInline
        muted
        disablePictureInPicture={false}
        className={screen ? 'vc-display' : local ? 'vc-mirror' : ''}
      />
      {screen && !local && streamPaused && (
        <span className="vc-stream-paused">Stream paused — waiting for bandwidth…</span>
      )}
      {screen && stats && <span className="vc-stats">{stats}</span>}
    </>
  )
}

/** What a member is doing in the call, in the order that matters to the others. */
function memberState(user: User, speaking: boolean, micOn: boolean, live: boolean) {
  if (live) return 'Sharing screen'
  if (user.deafened) return 'Deafened'
  if (!micOn) return 'Muted'
  if (speaking) return 'Speaking'
  return user.listening?.title || user.game?.name || 'In voice'
}

const Tile = memo(function Tile({
  id,
  person,
  user,
  speaking,
  micOn,
  videoTrack,
  compact,
  screen,
  local,
  focused,
  onPin,
  volume,
  onVolume,
  joined = true,
  poppedOut = false,
  streamPaused = false,
  streamVolume = 100,
  streamMuted = false,
  onJoinStream,
  onLeaveStream,
  onStopSharing,
  onStreamVolume,
  onToggleStreamMute,
  onPopout,
  onFocusPopout,
  onReturnFromPopout,
  popoutState = 'enabled',
  selfId = '',
  selfName = '',
  audienceStore,
  audiencePermissions,
  audienceState = 'enabled',
  audienceCount = 0,
  audienceTool = 'pen',
  audienceColor = AUDIENCE_COLORS[0],
  audienceWidth = 2,
  audienceTextStyle = 'pill',
  audienceTextSize = 'md',
  onAudienceTool,
  onAudienceColor,
  onAudienceWidth,
  onAudienceTextStyle,
  onAudienceTextSize,
  onSendAudiencePacket,
  onUpdateHostPermissions,
  showDesktopOverlayToggle = false,
  hostAnnotateToken = 0,
  isLive = false,
}: {
  id: string
  person: Participant
  user?: User
  speaking: boolean
  micOn: boolean
  videoTrack?: VideoTrack
  compact: boolean
  screen: boolean
  local: boolean
  focused: boolean
  onPin?: (id: string) => void
  volume: number
  onVolume: (identity: string, value: number) => void
  joined?: boolean
  poppedOut?: boolean
  streamPaused?: boolean
  streamVolume?: number
  streamMuted?: boolean
  onJoinStream?: (person: Participant) => void
  onLeaveStream?: (person: Participant) => void
  onStopSharing?: () => void
  onStreamVolume?: (identity: string, value: number) => void
  onToggleStreamMute?: (identity: string) => void
  onPopout?: (identity: string, autoAudience?: boolean) => void
  onFocusPopout?: () => void
  onReturnFromPopout?: () => void
  popoutState?: 'enabled' | 'locked' | 'disabled' | 'hidden'
  selfId?: string
  selfName?: string
  audienceStore?: AudienceStore
  audiencePermissions?: AudiencePermissions
  audienceState?: 'enabled' | 'locked' | 'disabled' | 'hidden'
  audienceCount?: number
  audienceTool?: AudienceTool
  audienceColor?: string
  audienceWidth?: number
  audienceTextStyle?: TextStyle
  audienceTextSize?: TextSize
  onAudienceTool?: (tool: AudienceTool) => void
  onAudienceColor?: (color: string) => void
  onAudienceWidth?: (width: number) => void
  onAudienceTextStyle?: (style: TextStyle) => void
  onAudienceTextSize?: (size: TextSize) => void
  onSendAudiencePacket?: (packet: AudiencePacket) => void
  onUpdateHostPermissions?: (next: AudiencePermissions) => void
  showDesktopOverlayToggle?: boolean
  hostAnnotateToken?: number
  isLive?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [mix, setMix] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [statsText, setStatsText] = useState('')
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [hostMenuOpen, setHostMenuOpen] = useState(false)
  const pendingAudienceModeRef = useRef<'auto' | 'palette' | null>(null)
  const localRef = useRef(local)
  localRef.current = local
  const audienceStateRef = useRef(audienceState)
  audienceStateRef.current = audienceState
  const video = videoTrack
  const name = user?.displayName || person.name || person.identity
  const watchingStream = !screen || local || joined
  const perms = audiencePermissions ?? DEFAULT_AUDIENCE_PERMISSIONS
  // A member without a camera shows the profile card: the banner, the picture and what they are doing.
  const card = !screen && !video ? user : undefined
  const canAnnotate =
    screen && watchingStream && !poppedOut && isFullscreen && audienceState === 'enabled' && paletteOpen

  useEffect(() => {
    const syncFull = () => {
      const nowFull = document.fullscreenElement === ref.current
      setIsFullscreen(nowFull)
      if (nowFull && pendingAudienceModeRef.current) {
        const mode = pendingAudienceModeRef.current
        pendingAudienceModeRef.current = null
        if (audienceStateRef.current === 'enabled') {
          if (mode === 'palette') {
            setHostMenuOpen(false)
            setPaletteOpen(true)
          } else if (localRef.current) {
            setHostMenuOpen(true)
          } else {
            setPaletteOpen(true)
          }
        }
      }
    }
    document.addEventListener('fullscreenchange', syncFull)
    return () => document.removeEventListener('fullscreenchange', syncFull)
  }, [])

  useEffect(() => {
    if (!watchingStream || poppedOut || audienceState !== 'enabled' || !isFullscreen) {
      setPaletteOpen(false)
      setHostMenuOpen(false)
    }
  }, [watchingStream, poppedOut, audienceState, isFullscreen])

  const lastAnnotateToken = useRef(hostAnnotateToken)
  useEffect(() => {
    if (hostAnnotateToken === lastAnnotateToken.current) return
    lastAnnotateToken.current = hostAnnotateToken
    if (!screen || !local || !watchingStream || poppedOut || audienceState !== 'enabled') return
    if (document.fullscreenElement === ref.current) {
      setHostMenuOpen(false)
      setPaletteOpen(true)
      return
    }
    pendingAudienceModeRef.current = 'palette'
    void Promise.resolve(ref.current?.requestFullscreen?.()).catch(() => {
      pendingAudienceModeRef.current = null
      if (popoutState === 'enabled') onPopout?.(person.identity, true)
    })
  }, [
    hostAnnotateToken,
    screen,
    local,
    watchingStream,
    poppedOut,
    audienceState,
    popoutState,
    onPopout,
    person.identity,
  ])

  const profile = () => {
    if (user) {
      if (document.fullscreenElement) void document.exitFullscreen()
      window.dispatchEvent(new CustomEvent('drift-profile', { detail: user.id }))
    }
  }
  const hue = Array.from(person.identity).reduce((a, b) => (a * 31 + b.charCodeAt(0)) % 360, 20)
  const full = () => {
    if (!watchingStream || poppedOut) return
    const change = document.fullscreenElement ? document.exitFullscreen() : ref.current?.requestFullscreen()
    void change?.catch(() => {})
  }
  const handleToggleAudience = () => {
    if (audienceState !== 'enabled' || !isFullscreen) return
    if (local) setHostMenuOpen((v) => !v)
    else setPaletteOpen((v) => !v)
  }
  const handleExpandForAudience = (mode: 'fullscreen' | 'popout') => {
    if (mode === 'popout') {
      onPopout?.(person.identity, true)
      return
    }
    if (!watchingStream || poppedOut) return
    pendingAudienceModeRef.current = 'auto'
    if (document.fullscreenElement === ref.current) {
      pendingAudienceModeRef.current = null
      if (audienceState === 'enabled') {
        if (local) setHostMenuOpen(true)
        else setPaletteOpen(true)
      }
      return
    }
    void Promise.resolve(ref.current?.requestFullscreen?.()).catch(() => {
      pendingAudienceModeRef.current = null
    })
  }
  return (
    <div
      ref={ref}
      className={
        'vc-tile' +
        (card ? ' vc-card' : '') +
        (speaking && !screen ? ' speaking' : '') +
        (screen && !watchingStream ? ' vc-stream-unjoined' : '') +
        (screen && poppedOut ? ' vc-stream-popped' : '')
      }
      style={
        card &&
        ({
          '--vc-person': personColor(card),
          '--pc-base': card.color ?? '#2a2c35',
          '--pc-accent': card.accent ?? personColor(card),
        } as React.CSSProperties)
      }
      data-member-id={user?.id}
      data-stream-id={screen ? person.identity : undefined}
      onDoubleClick={() => {
        if (!canAnnotate) full()
      }}
      onMouseLeave={() => setMix(false)}
    >
      {screen && !watchingStream ? (
        <div className="vc-stream-card">
          <div className="vc-stream-card-avatar">
            {user ? (
              <Avatar user={user} size={compact ? 30 : 64} />
            ) : (
              <div
                className="vc-avatar"
                style={{
                  width: compact ? 30 : 64,
                  fontSize: compact ? 14 : 24,
                  background: 'hsl(' + hue + ' 38% 30%)',
                  color: 'hsl(' + hue + ' 96% 87%)',
                }}
              >
                {Array.from(name)[0]?.toUpperCase()}
              </div>
            )}
          </div>
          <div className="vc-stream-card-text">
            <span className="vc-live">LIVE</span>
            <strong>{name} is streaming</strong>
            {!compact && <small>Join to watch the screen and control stream audio separately.</small>}
          </div>
          <button
            type="button"
            className="vc-stream-join"
            onClick={(e) => {
              e.stopPropagation()
              onJoinStream?.(person)
            }}
          >
            <Play size={15} fill="currentColor" />
            Watch stream
          </button>
        </div>
      ) : screen && poppedOut ? (
        <div className="vc-stream-card">
          <PictureInPicture2 size={compact ? 22 : 32} className="vc-stream-pop-icon" />
          <div className="vc-stream-card-text">
            <strong>Opened in another window</strong>
            {!compact && <small>{name} · Screen</small>}
          </div>
          <div className="vc-stream-card-actions">
            {onFocusPopout && (
              <button type="button" className="vc-stream-btn" onClick={onFocusPopout}>
                <ExternalLink size={14} />
                Focus window
              </button>
            )}
            {onReturnFromPopout && (
              <button type="button" className="vc-stream-join" onClick={onReturnFromPopout}>
                <ArrowLeftToLine size={14} />
                Return to stage
              </button>
            )}
            {!local && onLeaveStream && (
              <button type="button" className="vc-stream-btn danger" onClick={() => onLeaveStream(person)}>
                <LogOut size={14} />
                Leave stream
              </button>
            )}
          </div>
        </div>
      ) : video ? (
        <Video
          track={video}
          local={local}
          screen={screen}
          streamPaused={streamPaused}
          videoRef={screen ? videoRef : undefined}
          onStats={screen ? setStatsText : undefined}
        />
      ) : screen ? (
        <span className="vc-help">Waiting for stream…</span>
      ) : card ? (
        <>
          <div className="vc-cover pc-cover" aria-hidden>
            <ProfileBanner user={card} />
          </div>
          <div className="vc-card-info">
            <button
              className="vc-profile"
              title={'View profile · ' + name}
              onClick={profile}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <Avatar user={card} size={compact ? 36 : 88} />
            </button>
            <div className="vc-card-text">
              <span className="vc-card-name">
                <button
                  className="vc-profile-name"
                  title={'View profile · ' + name}
                  onClick={profile}
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  <DisplayName user={card} />
                </button>
                {local && <small>you</small>}
              </span>
              <span className="vc-card-state" dir="auto">
                {memberState(card, speaking, micOn, isLive)}
              </span>
            </div>
            {card.deafened ? (
              <HeadphoneOff size={16} className="vc-card-off" aria-label="Deafened" />
            ) : !micOn ? (
              <MicOff size={16} className="vc-card-off" aria-label="Muted" />
            ) : (
              speaking && <Clearwave speaking size={19} />
            )}
          </div>
        </>
      ) : (
        <div
          className="vc-avatar"
          style={{ background: 'hsl(' + hue + ' 38% 30%)', color: 'hsl(' + hue + ' 96% 87%)' }}
        >
          {Array.from(name)[0]?.toUpperCase()}
        </div>
      )}
      {screen && watchingStream && !poppedOut && video && audienceStore && onSendAudiencePacket && (
        <AudienceCanvas
          hostId={person.identity}
          isHost={local}
          selfId={selfId}
          selfName={selfName}
          store={audienceStore}
          permissions={perms}
          active={canAnnotate}
          tool={audienceTool}
          color={audienceColor}
          width={audienceWidth}
          textStyle={audienceTextStyle}
          textSize={audienceTextSize}
          videoRef={videoRef}
          onSendPacket={onSendAudiencePacket}
        />
      )}
      {!card && (!screen || watchingStream) && (
        <div className="vc-tag">
          {screen || isLive ? (
            <span className="vc-live">LIVE</span>
          ) : !micOn ? (
            <MicOff size={13} />
          ) : (
            speaking && <Clearwave speaking size={17} />
          )}
          <span>
            {user ? (
              <button
                className="vc-profile-name"
                title={'View profile · ' + name}
                onClick={profile}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <DisplayName user={user} />
              </button>
            ) : (
              name
            )}
            {local ? ' (you)' : ''}
            {screen ? ' · Screen' : ''}
          </span>
        </div>
      )}
      {screen && watchingStream && !poppedOut ? (
        <>
          <StreamDock
            name={name}
            local={local}
            isFullscreen={isFullscreen}
            isExpanded={isFullscreen}
            stats={statsText}
            streamVolume={streamVolume}
            streamMuted={streamMuted}
            onStreamVolume={onStreamVolume ? (v) => onStreamVolume(person.identity, v) : undefined}
            onToggleStreamMute={onToggleStreamMute ? () => onToggleStreamMute(person.identity) : undefined}
            popoutState={popoutState}
            canPopout={popoutState === 'enabled' && !!onPopout}
            onPopout={onPopout ? () => onPopout(person.identity) : undefined}
            onExpandForAudience={handleExpandForAudience}
            focused={focused}
            onPin={onPin ? () => onPin(id) : undefined}
            onToggleFullscreen={full}
            onLeaveStream={!local && onLeaveStream ? () => onLeaveStream(person) : undefined}
            onStopSharing={local ? onStopSharing : undefined}
            audienceState={audienceState}
            audienceEnabledByHost={perms.enabled}
            audienceOpen={isFullscreen && (local ? hostMenuOpen || paletteOpen : paletteOpen)}
            activeAnnotationCount={audienceCount}
            onToggleAudience={handleToggleAudience}
            keepOpen={isFullscreen && hostMenuOpen}
            popover={
              isFullscreen &&
              local &&
              hostMenuOpen &&
              onUpdateHostPermissions &&
              audienceStore &&
              onSendAudiencePacket ? (
                <HostAudiencePopover
                  permissions={perms}
                  onChange={onUpdateHostPermissions}
                  onOpenPalette={() => {
                    setHostMenuOpen(false)
                    setPaletteOpen((v) => !v)
                  }}
                  onClearAll={() => {
                    audienceStore.applyPacket({ t: 'c', h: person.identity }, selfId)
                    onSendAudiencePacket({ t: 'c', h: person.identity })
                  }}
                  paletteOpen={paletteOpen}
                  activeCount={audienceCount}
                  showOverlayOption={showDesktopOverlayToggle}
                  onClose={() => setHostMenuOpen(false)}
                />
              ) : null
            }
          />
          {canAnnotate && audienceStore && onSendAudiencePacket && (
            <AudiencePalette
              isHost={local}
              permissions={perms}
              tool={audienceTool}
              color={audienceColor}
              width={audienceWidth}
              textStyle={audienceTextStyle}
              textSize={audienceTextSize}
              canUndo={audienceStore.getActiveItems(person.identity).some((item) => item.authorId === selfId)}
              onToolChange={(t) => onAudienceTool?.(t)}
              onColorChange={(c) => onAudienceColor?.(c)}
              onWidthChange={(w) => onAudienceWidth?.(w)}
              onTextStyleChange={(s) => onAudienceTextStyle?.(s)}
              onTextSizeChange={(sz) => onAudienceTextSize?.(sz)}
              onUndo={() => {
                const removedId = audienceStore.undoLast(person.identity, selfId)
                if (removedId) onSendAudiencePacket({ t: 'd', h: person.identity, id: removedId })
              }}
              onClear={() => {
                const packet: AudiencePacket = local
                  ? { t: 'c', h: person.identity }
                  : { t: 'c', h: person.identity, own: true }
                audienceStore.applyPacket(packet, selfId)
                onSendAudiencePacket(packet)
              }}
              onClose={() => setPaletteOpen(false)}
            />
          )}
        </>
      ) : (
        watchingStream &&
        !poppedOut && (
          <div className="vc-tile-tools" onDoubleClick={(e) => e.stopPropagation()}>
            {!local && (
              <button title="Adjust participant volume" onClick={() => setMix(!mix)}>
                <Volume2 />
              </button>
            )}
            {onPin && (
              <button title={focused ? 'Back to grid' : 'Focus'} onClick={() => onPin(id)}>
                {focused ? <LayoutGrid /> : <Pin />}
              </button>
            )}
            <button title="Toggle full screen" onClick={full}>
              <Maximize />
            </button>
          </div>
        )
      )}
      {mix && !local && !screen && (
        <div className="vc-mix" onDoubleClick={(e) => e.stopPropagation()}>
          <label className="vc-mix-inner">
            <Volume2 size={15} />
            <input
              type="range"
              min="0"
              max="200"
              value={volume}
              onChange={(e) => onVolume(person.identity, Number(e.currentTarget.value))}
              aria-label="Participant volume"
            />
            <span>{volume}%</span>
          </label>
        </div>
      )}
    </div>
  )
})

function Picker({
  values,
  serverStream: initialStream,
  close,
  share,
}: {
  values: Preferences
  serverStream?: StreamQuality | null
  close: () => void
  share: (source: Source, prefs: Preferences, temporary: boolean) => Promise<void>
}) {
  // Snapshot the initial defaults so a server edit never replaces an open selection.
  const features = useFeatures()
  const systemAudioState = useFeature('stream.systemAudio')
  const [serverStream] = useState(initialStream)
  const [prefs, setPrefs] = useState(() => ({
    ...values,
    ...clampStreamQuality({ ...values, ...serverStream }, features),
    systemAudio: systemAudioState === 'enabled' ? values.systemAudio : false,
  }))
  const matchesServer = !!serverStream && sameStream(clampStreamQuality(serverStream, features), prefs)
  const [sources, setSources] = useState<Source[] | null>(null)
  const [selection, select] = useState<Source>()
  const [windows, showWindows] = useState(true)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [seq, reload] = useState(0)
  useEffect(() => {
    let disposed = false
    setSources(null)
    setError('')
    select(undefined)
    window.drift
      .sources()
      .then((result) => {
        if (!disposed) {
          setSources(result)
          if (!result.find((s) => s.id.startsWith('window:'))) showWindows(false)
          // The Linux portal shows its own picker after this one.
          if (window.drift.platform === 'linux' && result.length === 1) {
            select(result[0])
            showWindows(result[0].id.startsWith('window:'))
          }
        }
      })
      .catch((e) => {
        if (!disposed) setError(message(e))
      })
    return () => {
      disposed = true
    }
  }, [seq])
  async function start() {
    if (!selection || pending) return
    setPending(true)
    setError('')
    try {
      await share(selection, prefs, !!serverStream)
    } catch (e) {
      setError(message(e))
      setPending(false)
    }
  }
  const visible = sources?.filter((s) => s.id.startsWith(windows ? 'window:' : 'screen:'))
  return (
    <div
      className="vc-shade"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) close()
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Share your screen" className="vc-panel">
        <div className="vc-line">
          <h2>Share your screen</h2>
          <button disabled={pending} title="Close" onClick={close}>
            <X />
          </button>
        </div>
        <div className="vc-line">
          <div className="vc-segment">
            <button
              disabled={pending}
              className={windows ? 'active' : ''}
              onClick={() => {
                showWindows(true)
                select(undefined)
              }}
            >
              <PanelTop /> Windows
            </button>
            <button
              disabled={pending}
              className={!windows ? 'active' : ''}
              onClick={() => {
                showWindows(false)
                select(undefined)
              }}
            >
              <Monitor /> Displays
            </button>
          </div>
          <button disabled={pending} onClick={() => reload(seq + 1)}>
            Refresh
          </button>
        </div>
        <div className="vc-sources">
          {!visible?.length && (
            <span className="vc-help">
              {sources
                ? 'No matching sources. Restore minimized windows and refresh.'
                : error || 'Finding screens…'}
            </span>
          )}
          {visible?.map((s) => (
            <button
              key={s.id}
              disabled={pending}
              title={s.name}
              className={selection?.id === s.id ? 'chosen' : ''}
              onClick={() => select(s)}
            >
              <div className="vc-thumb">{s.thumbnail && <img alt="" src={s.thumbnail} />}</div>
              <span>{s.name}</span>
              {selection?.id === s.id && <Check size={18} />}
            </button>
          ))}
        </div>
        {serverStream && (
          <div className="vc-stream-default">
            <span>
              {matchesServer ? 'Server defaults' : 'Custom quality'} · Changes apply to this share only.
            </span>
            <button
              type="button"
              disabled={pending}
              onClick={() => setPrefs({ ...prefs, ...streamValues(matchesServer ? values : serverStream) })}
            >
              {matchesServer ? 'Use my settings' : 'Use server defaults'}
            </button>
          </div>
        )}
        <div className="vc-segment vc-presets" role="group" aria-label="Stream presets">
          {Object.entries(streamPresets).map(([name, value]) => {
            const pst = streamPresetState(features, value)
            if (pst === 'hidden') return null
            const blocked = pst !== 'enabled'
            return (
              <button
                key={name}
                type="button"
                disabled={pending || blocked}
                title={blocked ? featureMessage(pst, name) : undefined}
                aria-pressed={sameStream(value, prefs)}
                className={sameStream(value, prefs) ? 'active' : ''}
                onClick={() => setPrefs({ ...prefs, ...value })}
              >
                {pst === 'locked' && <LockKeyhole size={12} />}
                {pst === 'disabled' && <Ban size={12} />}
                {name}
                <small>
                  {value.height}p · {value.fps} FPS
                </small>
              </button>
            )
          })}
        </div>
        <StreamQualityFields
          disabled={pending}
          value={prefs}
          change={(next) => setPrefs({ ...prefs, ...next })}
        />
        {window.drift.platform === 'linux' ? (
          <p className="vc-help">Screen sharing on Linux sends video only.</p>
        ) : (
          systemAudioState !== 'hidden' && (
            <label className="vc-check">
              <input
                type="checkbox"
                disabled={pending || systemAudioState !== 'enabled'}
                checked={systemAudioState === 'enabled' && prefs.systemAudio}
                onChange={(e) => setPrefs({ ...prefs, systemAudio: e.target.checked })}
              />{' '}
              Share system audio from all apps
              <FeatureBadge state={systemAudioState} compact />
            </label>
          )
        )}
        <p className="vc-help">
          {prefs.systemAudio
            ? 'System audio can include this call. Turn it off if listeners hear an echo.'
            : prefs.priority === 'motion'
              ? 'Motion scales resolution automatically so fast movement stays smooth.'
              : 'Detail keeps text sharp and automatically prevents 1 FPS drops when bandwidth is tight.'}
        </p>
        {error && sources && <p className="vc-error">{error}</p>}
        <button className="vc-primary" disabled={pending || !selection} onClick={start}>
          <MonitorUp />
          {pending ? 'Starting…' : 'Start streaming'}
        </button>
      </div>
    </div>
  )
}

// The fields the settings form edits. Stream quality and the push-to-talk key are kept as saved.
export default memo(function Voice({
  master,
  toggleMembers,
  micControl,
  speakerControl,
  users,
  me,
  server,
  player,
  spotifyClientId,
  volumes,
  onVolume,
  url,
  token,
  channelId,
  channelName,
  partner,
  sendCallKey,
  outgoing,
  topic,
  audioBitrate = 64,
  serverStream,
  onSpeakers,
  onLeave,
  onStatus,
  onPing,
  onReconnect,
  turn,
  onRouteFailure,
}: Props) {
  const [room, setRoom] = useState<Room>()
  const [connection, setConnection] = useState(ConnectionState.Connecting)
  const [attempt, retry] = useState(0)
  const [rejoining, setRejoining] = useState(false)
  const [, refresh] = useState(0)
  const [prefs, setPrefs] = useState(getPreferences)
  const features = useFeatures()
  const screenShareState = useFeature('stream.screenShare')
  const popoutState = useFeature('stream.popout')
  const audienceState = useFeature('stream.audienceTools')
  const usersRef = useRef(new Map<string, User>())
  const systemAudioState = useFeature('stream.systemAudio')
  const cameraState = useFeature('stream.camera')
  const cameraBgState = useFeature('stream.cameraBackground')
  const noiseAiState = useFeature('audio.noiseAi')
  const noiseDfn3State = useFeature('audio.noiseDfn3')
  const enhanceState = useFeature('audio.listeningEnhancement')
  const smartUploadState = useFeature('audio.smartUpload')
  const diagnosticsState = useFeature('app.diagnostics')
  const diagAllowedRef = useRef(diagnosticsState === 'enabled')
  diagAllowedRef.current = diagnosticsState === 'enabled'
  const audienceAllowedRef = useRef(audienceState === 'enabled')
  audienceAllowedRef.current = audienceState === 'enabled'
  const audienceStoreRef = useRef<AudienceStore | null>(null)
  if (!audienceStoreRef.current) audienceStoreRef.current = new AudienceStore()
  const sharedDisplayIdRef = useRef<string>('')
  const [audienceTool, setAudienceTool] = useState<AudienceTool>('pen')
  const [audienceColor, setAudienceColor] = useState<string>(AUDIENCE_COLORS[0])
  const [audienceWidth, setAudienceWidth] = useState<number>(2)
  const [audienceTextStyle, setAudienceTextStyle] = useState<TextStyle>('pill')
  const [audienceTextSize, setAudienceTextSize] = useState<TextSize>('md')
  const [hostAnnotating, setHostAnnotating] = useState(false)
  const [hostBarAudOpen, setHostBarAudOpen] = useState(false)
  const hostBarBtnRef = useRef<HTMLButtonElement>(null)
  const hostPopRef = useRef<HTMLDivElement>(null)
  const [hostPopPos, setHostPopPos] = useState<{ left: number; bottom: number; maxHeight: number } | null>(
    null,
  )
  const [audienceRev, setAudienceRev] = useState(0)
  const shareOptionsRef = useRef<StreamQuality | null>(null)
  // Clears what belongs to my own screen share after its track is gone.
  function endShare(participant: LocalParticipant) {
    shareOptionsRef.current = null
    sharedDisplayIdRef.current = ''
    setHostBarAudOpen(false)
    setHostAnnotating(false)
    window.drift.streamOverlay?.stop()
    audienceStoreRef.current?.clearHost(participant.identity)
  }
  const lastSmartTierRef = useRef<number>(audioBitrate)
  const lastSmartYieldRef = useRef<string>('none')
  // A reconnect may use another call server, so the room identifies what was being watched.
  const watchKey = String(channelId)
  const [watchedStreams, setWatchedStreams] = useState<string[]>(() => restoreWatchedStreams(watchKey))
  const [mutedStreams, setMutedStreams] = useState<string[]>([])
  const [pausedStreams, setPausedStreams] = useState<string[]>([])
  const [popoutId, setPopoutId] = useState<string | null>(null)
  const [popoutAutoAudience, setPopoutAutoAudience] = useState(false)
  const [popoutPaletteToken, setPopoutPaletteToken] = useState(0)
  const watchedRef = useRef<string[]>(watchedStreams)
  watchedRef.current = watchedStreams
  useEffect(() => {
    rememberWatchedStreams(watchKey, watchedStreams)
  }, [watchKey, watchedStreams])
  const popoutFocusRef = useRef<(() => void) | null>(null)
  const sanitizePrefs = useCallback(
    (p: Preferences): Preferences => {
      let noiseMode = p.noiseMode
      if (noiseMode === 'dfn3' && noiseDfn3State !== 'enabled') {
        noiseMode = noiseAiState === 'enabled' ? 'rnnoise' : 'system'
      }
      if ((noiseMode === 'rnnoise' || noiseMode === 'gtcrn') && noiseAiState !== 'enabled') {
        noiseMode = 'system'
      }
      return {
        ...p,
        noiseMode,
        denoise: noiseMode !== 'off',
        enhancement: enhanceState === 'enabled' ? p.enhancement : 'off',
        smartAudioUpload: smartUploadState === 'enabled' ? p.smartAudioUpload : false,
        background: cameraBgState === 'enabled' ? p.background : '',
      }
    },
    [noiseAiState, noiseDfn3State, enhanceState, smartUploadState, cameraBgState],
  )
  const activePrefs = sanitizePrefs(prefs)
  const [muted, setMuted] = micControl
  const [deafened, setDeafened] = speakerControl
  const [pressed, setPressed] = useState(false)
  const [cameraBusy, setCameraBusy] = useState(false)
  const [shareBusy, setShareBusy] = useState(false)
  const [panel, setPanel] = useState<'picker' | 'settings' | 'soundboard' | 'music' | null>(null)
  const musicButton = useMusicButton(server)
  const [selectedTile, setFocus] = useState<string>()
  const [problem, setProblem] = useState('')
  const [security, setSecurity] = useState(unsecured)
  // Who may have the keys of this call: the members of the server, or the other person.
  const calleesRef = useRef<(userId: number) => boolean>(() => false)
  calleesRef.current = (userId) =>
    server ? server.members.some((m) => m.userId === userId) : userId === partner
  const sendKeyRef = useRef(sendCallKey)
  sendKeyRef.current = sendCallKey
  const [playBlocked, setPlayBlocked] = useState(false)
  const status = useRef(onStatus)
  status.current = onStatus
  const speakerUpdate = useRef(onSpeakers)
  speakerUpdate.current = onSpeakers
  const bitRate = useRef(audioBitrate)
  bitRate.current = audioBitrate
  const smartUploadEnabled = activePrefs.smartAudioUpload
  const smartControllerRef = useRef<SmartAudioController | null>(null)
  if (!smartControllerRef.current) {
    smartControllerRef.current = new SmartAudioController(audioBitrate, smartUploadEnabled)
  }
  const videoYieldRef = useRef<VideoYieldController | null>(null)
  if (!videoYieldRef.current) {
    videoYieldRef.current = new VideoYieldController()
  }
  const [smartAudio, setSmartAudio] = useState<SmartAudioSnapshot | null>(null)
  const applySmartSnapshot = useCallback((client: Room | undefined, snap: SmartAudioSnapshot) => {
    setSmartAudio((prev) => (sameSmartDisplay(prev, snap) ? prev : snap))
    publishSmartAudioState(snap)
    if (snap.targetKbps !== lastSmartTierRef.current) {
      const lowered = snap.targetKbps < lastSmartTierRef.current
      diagnostics.recordEvent(lowered ? 'smartAudio.stepDown' : 'smartAudio.recover', {
        fromKbps: lastSmartTierRef.current,
        toKbps: snap.targetKbps,
        reason: snap.reason,
        health: snap.health,
        lossPct: snap.packetLossPct,
        rttMs: snap.rttMs,
        queueMs: snap.queuingDelayMs,
        jitterMs: snap.jitterMs,
      })
      lastSmartTierRef.current = snap.targetKbps
    }
    if (snap.videoYield !== lastSmartYieldRef.current) {
      diagnostics.recordEvent('smartAudio.yield', {
        from: lastSmartYieldRef.current,
        to: snap.videoYield,
        reason: snap.reason,
      })
      lastSmartYieldRef.current = snap.videoYield
    }
    const sender = client?.localParticipant?.getTrackPublication(Track.Source.Microphone)?.audioTrack?.sender
    if (sender) {
      void applyMicEncoding(sender, {
        kbps: snap.targetKbps,
        adaptivePtime: snap.adaptivePtime,
        priority: 'high',
      }).catch(() => {})
    }
    // Camera uses VideoYieldController; screen share is coordinated inside its unified motionController.
    void videoYieldRef.current?.apply(localCameraSenders(client), snap.videoYield).catch(() => {})
  }, [])
  const applySmartRef = useRef(applySmartSnapshot)
  applySmartRef.current = applySmartSnapshot
  // `saved` mirrors the stored preferences (also in `prefs`). `live` is what the call's devices use.
  const saved = useRef(prefs)
  const live = useRef(prefs)
  const settingsJob = useRef<Promise<unknown>>(Promise.resolve())
  // An outstanding device prompt must never publish a microphone after mute or leave.
  const pendingMic = useRef<LocalAudioTrack | null>(null)
  const micJob = useRef(Promise.resolve())
  const local = room?.localParticipant
  const connected = connection === ConnectionState.Connected
  const sharing = !!local?.isScreenShareEnabled
  const camera = !!local?.isCameraEnabled
  const enabled = !muted && !deafened && (!prefs.pushToTalk || pressed)
  const micActive = !!local?.isMicrophoneEnabled
  const remotes = room ? Array.from(room.remoteParticipants.values()) : []
  const members = remotes
    .map((p) => p.identity)
    .sort()
    .join(',')
  const streams = remotes
    .filter((p) => p.isScreenShareEnabled)
    .map((p) => p.identity)
    .sort()
    .join(',')
  const lastCall = useRef<CallSnapshot | undefined>(undefined)
  const answered = useRef(false)
  useEffect(() => {
    if (connection === ConnectionState.Disconnected && !deafened) playCue('lost')
  }, [connection])
  // Use the manual mute flag so push-to-talk edges and microphone setup stay silent.
  useEffect(() => {
    if (!connected) {
      lastCall.current = undefined
      return
    }
    if (members) answered.current = true
    const snapshot = {
      muted,
      deafened,
      sharing,
      camera,
      members: members ? members.split(',') : [],
      streams: streams ? streams.split(',') : [],
    }
    if (lastCall.current) {
      const cue = callCue(lastCall.current, snapshot)
      if (cue) playCue(cue)
    } else if (!deafened && (!outgoing || answered.current)) playCue('join')
    lastCall.current = snapshot
  }, [connected, muted, deafened, sharing, camera, members, streams, outgoing])
  useEffect(() => {
    if (connected && outgoing && !deafened && !members && !answered.current)
      return playCue('outgoing', 'ring')
  }, [connected, outgoing, deafened, members])
  const micSender = local?.getTrackPublication(Track.Source.Microphone)?.audioTrack?.sender
  const speakers =
    connected && room
      ? room.activeSpeakers
          .filter((p) => p.isMicrophoneEnabled && (p !== local || enabled))
          .map((p) => p.identity)
          .sort()
          .join(',')
      : ''
  useEffect(() => {
    speakerUpdate.current(speakers ? speakers.split(',') : [])
  }, [speakers])
  useEffect(() => () => speakerUpdate.current([]), [])

  useEffect(() => {
    const controller = smartControllerRef.current!
    controller.setCeiling(audioBitrate)
    const snap = controller.setEnabled(smartUploadEnabled)
    if (!connected) {
      setSmartAudio(null)
      publishSmartAudioState(null)
      return
    }
    setSmartAudio((prev) => (sameSmartDisplay(prev, snap) ? prev : snap))
    publishSmartAudioState(snap)
    if (!micSender) {
      if (!smartUploadEnabled) void videoYieldRef.current?.restoreAll().catch(() => {})
      return
    }
    let active = true
    void applyMicEncoding(micSender, {
      kbps: snap.targetKbps,
      adaptivePtime: snap.adaptivePtime,
      priority: 'high',
    }).catch((e) => {
      if (active) setProblem('Could not update microphone bitrate. ' + message(e))
    })
    if (!smartUploadEnabled) {
      void videoYieldRef.current?.restoreAll().catch(() => {})
    }
    return () => {
      active = false
    }
  }, [micSender, connected, audioBitrate, smartUploadEnabled])

  // Real-time Smart Voice Upload monitor: runs throughout an active call (including in the tray)
  // so packet loss, jitter, bufferbloat and bandwidth drops are handled before speech breaks up.
  useEffect(() => {
    if (!room || !connected || !smartUploadEnabled) return
    let active = true
    let timer: number
    async function poll(client: Room) {
      if (!active) return
      const micTrack = client.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack
      const micStats =
        micTrack && typeof micTrack.getRTCStatsReport === 'function'
          ? await micTrack.getRTCStatsReport().catch(() => undefined)
          : undefined
      const publisher = client.engine?.pcManager?.publisher
      const transportStats =
        publisher && typeof publisher.getStats === 'function'
          ? await publisher.getStats()?.catch(() => undefined)
          : undefined
      if (!active) return
      const videoSenders = localVideoSenders(client)
      const snap = smartControllerRef.current!.updateFromReports(
        micStats as StatsReportLike | undefined,
        transportStats as StatsReportLike | undefined,
        { videoActive: videoSenders.length > 0 },
      )
      applySmartRef.current(client, snap)
      const cadence = !micTrack || micTrack.isMuted ? (videoSenders.length ? 1500 : 2500) : 1500
      timer = window.setTimeout(() => void poll(client), cadence)
    }
    timer = window.setTimeout(() => void poll(room), 1500)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [room, connected, smartUploadEnabled])

  // Always-on adaptive screen-share protection: runs even when Lucid is minimized,
  // behind a fullscreen game, viewing chat, or popped out to another monitor.
  useEffect(() => {
    if (!room || !connected || !sharing) return
    let active = true
    const targetBps = (shareOptionsRef.current?.mbps ?? 16) * 1_000_000
    const adapt = motionController({
      targetMaxBitrate: targetBps,
      warmupTicks: 4,
      onAdapt: (ev) => diagnostics.recordEvent('stream.adapt', ev),
    })
    let prev: StreamMetricsState | undefined
    async function tick() {
      if (!active) return
      const track = room!.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.videoTrack
      const sender = track?.sender
      if (!track || !sender || typeof track.getRTCStatsReport !== 'function') return
      const publisher = room!.engine?.pcManager?.publisher
      const [report, transportReport] = await Promise.all([
        track.getRTCStatsReport().catch(() => undefined),
        publisher && typeof publisher.getStats === 'function'
          ? publisher.getStats()?.catch(() => undefined)
          : undefined,
      ])
      if (!active || !report) return
      const extracted = extractStreamMetrics(report, transportReport, prev)
      if (!extracted) return
      prev = extracted.nextState
      const voiceYield = smartControllerRef.current?.snapshot().videoYield ?? 'none'
      await adapt(sender, extracted.outbound, extracted.sourceFps, {
        ...extracted.extras,
        voiceYield,
      }).catch(() => {})
    }
    const timer = window.setInterval(() => void tick(), 1400)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [room, connected, sharing])

  // Continuous call & stream diagnostics recorder: samples transport, Smart Voice Upload,
  // outbound screen-share encoder/FPS/PLI and inbound watched screen shares every 3s.
  useEffect(() => {
    if (!room || !connected) return
    let active = true
    let prevOut: { bytes: number; time: number; pli: number; nack: number } | undefined
    const prevIn = new Map<
      string,
      { bytes: number; time: number; lost: number; recv: number; nack: number; pli: number }
    >()
    let sampleCounter = 0

    async function captureSample(client: Room) {
      if (!active) return
      const publisher = client.engine?.pcManager?.publisher
      const pubStats =
        publisher && typeof publisher.getStats === 'function'
          ? await publisher.getStats()?.catch(() => undefined)
          : undefined
      if (!active) return

      const transport = extractTransportStats(pubStats)
      const snap = smartControllerRef.current?.snapshot()
      const smartTel = smartControllerRef.current?.getTelemetry()

      let outScreen: DiagOutboundScreenSample | undefined
      const localScreen = client.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.videoTrack
      if (localScreen && typeof localScreen.getRTCStatsReport === 'function') {
        const report = await localScreen.getRTCStatsReport().catch(() => undefined)
        if (!active) return
        if (report) {
          let out: any
          let remoteIn: any
          report.forEach((r: any) => {
            if (r?.type === 'outbound-rtp' && r.kind === 'video') {
              if (!out || (r.bytesSent ?? 0) >= (out.bytesSent ?? 0)) out = r
            } else if (r?.type === 'remote-inbound-rtp' && r.kind === 'video') {
              remoteIn = r
            }
          })
          if (out) {
            const mediaSrc = out.mediaSourceId ? report.get(out.mediaSourceId) : undefined
            const codecObj = out.codecId ? report.get(out.codecId) : undefined
            const params = localScreen.sender?.getParameters?.()
            const enc = params?.encodings?.[0]
            const bytes = typeof out.bytesSent === 'number' ? out.bytesSent : 0
            const ts = typeof out.timestamp === 'number' ? out.timestamp : Date.now()
            const pli = typeof out.pliCount === 'number' ? out.pliCount : 0
            const nack = typeof out.nackCount === 'number' ? out.nackCount : 0
            const sendKbps =
              prevOut && ts > prevOut.time
                ? Math.round(((bytes - prevOut.bytes) * 8) / (ts - prevOut.time))
                : undefined
            const pliDelta = prevOut && pli >= prevOut.pli ? pli - prevOut.pli : 0
            const nackDelta = prevOut && nack >= prevOut.nack ? nack - prevOut.nack : 0
            prevOut = { bytes, time: ts, pli, nack }
            const avgEncMs =
              typeof out.totalEncodeTime === 'number' &&
              typeof out.framesEncoded === 'number' &&
              out.framesEncoded > 0
                ? Math.round((out.totalEncodeTime / out.framesEncoded) * 10000) / 10
                : undefined
            const settings = localScreen.mediaStreamTrack?.getSettings?.()
            outScreen = {
              encoder: out.encoderImplementation,
              hw: typeof out.powerEfficientEncoder === 'boolean' ? out.powerEfficientEncoder : undefined,
              codec: codecObj?.mimeType,
              capW: settings?.width,
              capH: settings?.height,
              srcFps:
                typeof mediaSrc?.framesPerSecond === 'number'
                  ? Math.round(mediaSrc.framesPerSecond)
                  : undefined,
              encW: out.frameWidth,
              encH: out.frameHeight,
              fps: typeof out.framesPerSecond === 'number' ? Math.round(out.framesPerSecond) : undefined,
              sendKbps,
              maxKbps: enc?.maxBitrate ? Math.round(enc.maxBitrate / 1000) : undefined,
              scale: enc?.scaleResolutionDownBy,
              deg: params?.degradationPreference,
              qLim: out.qualityLimitationReason,
              pliDelta,
              nackDelta,
              keyframes: out.keyFramesEncoded,
              hugeFrames: out.hugeFramesSent,
              avgEncMs,
              lossPct:
                typeof remoteIn?.fractionLost === 'number'
                  ? Math.round(remoteIn.fractionLost * 1000) / 10
                  : undefined,
            }
          }
        }
      } else {
        prevOut = undefined
      }

      const inScreens: DiagInboundScreenSample[] = []
      for (const id of watchedRef.current) {
        const remote = client.remoteParticipants.get(id)
        const pub = remote?.getTrackPublication(Track.Source.ScreenShare)
        const vtrack = pub?.videoTrack
        if (!vtrack || typeof vtrack.getRTCStatsReport !== 'function') continue
        const rep = await vtrack.getRTCStatsReport().catch(() => undefined)
        if (!active || !rep) continue
        rep.forEach((r: any) => {
          if (r?.type !== 'inbound-rtp' || r.kind !== 'video') return
          const bytes = typeof r.bytesReceived === 'number' ? r.bytesReceived : 0
          const ts = typeof r.timestamp === 'number' ? r.timestamp : Date.now()
          const lost = typeof r.packetsLost === 'number' ? Math.max(0, r.packetsLost) : 0
          const recv = typeof r.packetsReceived === 'number' ? Math.max(0, r.packetsReceived) : 0
          const nack = typeof r.nackCount === 'number' ? Math.max(0, r.nackCount) : 0
          const pli = typeof r.pliCount === 'number' ? Math.max(0, r.pliCount) : 0
          const p = prevIn.get(id)
          const recvKbps = p && ts > p.time ? Math.round(((bytes - p.bytes) * 8) / (ts - p.time)) : undefined
          const lostDelta = p && lost >= p.lost ? lost - p.lost : 0
          const recvDelta = p && recv >= p.recv ? recv - p.recv : 0
          const lossPct =
            p && lostDelta + recvDelta >= 10
              ? Math.round((lostDelta / (lostDelta + recvDelta)) * 1000) / 10
              : undefined
          const nackDelta = p && nack >= p.nack ? nack - p.nack : 0
          const pliDelta = p && pli >= p.pli ? pli - p.pli : 0
          prevIn.set(id, { bytes, time: ts, lost, recv, nack, pli })
          const codecObj = r.codecId ? rep.get(r.codecId) : undefined
          inScreens.push({
            peer: id,
            codec: codecObj?.mimeType,
            decoder: r.decoderImplementation,
            hwDecode: typeof r.powerEfficientDecoder === 'boolean' ? r.powerEfficientDecoder : undefined,
            w: r.frameWidth,
            h: r.frameHeight,
            fps: typeof r.framesPerSecond === 'number' ? Math.round(r.framesPerSecond) : undefined,
            recvKbps,
            dropped: r.framesDropped,
            freezes: r.freezeCount,
            freezeDurSec:
              typeof r.totalFreezesDuration === 'number'
                ? Math.round(r.totalFreezesDuration * 100) / 100
                : undefined,
            jitterBufMs:
              typeof r.jitterBufferDelay === 'number' &&
              typeof r.jitterBufferEmittedCount === 'number' &&
              r.jitterBufferEmittedCount > 0
                ? Math.round((r.jitterBufferDelay / r.jitterBufferEmittedCount) * 1000)
                : undefined,
            loss: r.packetsLost,
            lossPct,
            nackDelta,
            pliDelta,
            paused: pub?.isSubscribed === true && pub?.track?.streamState === Track.StreamState.Paused,
          })
        })
      }

      diagnostics.updateCall({
        sharing: !!localScreen,
        watchingCount: watchedRef.current.length,
        streamPreset: localScreen ? shareOptionsRef.current : null,
      })

      diagnostics.recordSample(
        {
          t: Date.now(),
          ...(transport ? { transport } : {}),
          ...(snap
            ? {
                audio: {
                  targetKbps: snap.targetKbps,
                  ceilingKbps: snap.ceilingKbps,
                  health: snap.health,
                  reason: snap.reason,
                  adapted: snap.adapted,
                  adaptivePtime: snap.adaptivePtime,
                  videoYield: snap.videoYield,
                  lossPct: snap.packetLossPct,
                  jitterMs: snap.jitterMs,
                  rttMs: snap.rttMs,
                  minRttMs: snap.minRttMs,
                  queueMs: snap.queuingDelayMs,
                  sendKbps: snap.sendKbps,
                  lkQuality: smartTel?.livekitQuality,
                },
              }
            : {}),
          ...(outScreen ? { outScreen } : {}),
          ...(inScreens.length ? { inScreens } : {}),
        },
        smartTel,
      )

      sampleCounter += 1
      if (sampleCounter >= 5 && sampleCounter % 5 === 0) {
        const preview = diagnostics.buildReport('auto-stream-issue')
        if (preview.severity === 'critical') {
          void diagnostics.maybeAutoUpload(
            preview.findings.some((f) => f.code.startsWith('stream.'))
              ? 'auto-stream-issue'
              : 'auto-audio-issue',
            diagAllowedRef.current,
          )
        }
      }
    }

    const timer = window.setInterval(() => void captureSample(room), 3000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [room, connected])

  useEffect(() => {
    let disposed = false
    // A new token or retry starts from a clean call, as if the view had been mounted again.
    // Device, mute and deafen choices carry over.
    const audioContext = new AudioContext({ sampleRate: 48000 })
    // Keep dynacast off for single-layer hardware screen sharing so Windows encoders never
    // stall on pause/resume when friends join opt-in streams (unwatching peers stay unsubscribed).
    const audiencePackets = createRate(90, 300)
    const audienceBytes = createRate(200_000, 800_000)
    let permsSentAt = 0
    let permsTimer = 0
    const encryption = createCallEncryption()
    const keys = createCallKeys({
      me,
      channelId,
      // Waits a moment for a start that is still going on, then says what is missing.
      identity: () =>
        Promise.race([
          myIdentity(),
          new Promise<void>((resolve) => setTimeout(resolve, 10000)).then(() => requireIdentity()),
        ]),
      peer: async (userId) => {
        const found = await peer(userId)
        if (contact(userId)?.stop) throw Error('The key of this member has changed.')
        return found
      },
      allowed: (userId) => calleesRef.current(userId),
      send: (data, to) => sendKeyRef.current(data, to),
      setKey: encryption.setKey,
      retireKey: encryption.retireKey,
      onChange: (state) => {
        if (!disposed) setSecurity(state)
      },
    })
    const onChatEvent = (ev: Event) => {
      const event = (ev as CustomEvent).detail
      if (event?.type === 'callKey' && event.channelId === channelId) keys.receive(event.from, event.data)
      // The room of this socket is announced again first, and key messages need it.
      else if (event?.type === 'ready') window.setTimeout(() => !disposed && keys.announce(), 300)
    }
    window.addEventListener('drift-event', onChatEvent)
    const syncPeople = () => {
      if (!disposed) keys.setPresent([...client.remoteParticipants.keys()].map(Number))
    }
    setSecurity(unsecured)
    const client = new Room({
      // Microphone, camera, screen, system audio and the drawings on a stream.
      encryption: encryption.options,
      adaptiveStream: false,
      dynacast: false,
      webAudioMix: { audioContext },
      // The longest sound has 160 KB. Without these limits one member could fill everyone's memory.
      dataStream: { maxPayloadByteLength: 200_000, maxOpenStreamsPerParticipant: 4 },
    })
    const resumeAudio = () => {
      if (disposed || document.hidden) return
      if (audioContext.state === 'suspended' || (audioContext.state as string) === 'interrupted')
        void audioContext.resume().catch(() => {})
    }
    audioContext.addEventListener('statechange', resumeAudio)
    document.addEventListener('visibilitychange', resumeAudio)
    window.addEventListener('pageshow', resumeAudio)
    window.addEventListener('focus', resumeAudio)
    pendingMic.current = null
    micJob.current = Promise.resolve()
    const resumedWatch = restoreWatchedStreams(watchKey)
    watchedRef.current = resumedWatch
    setRejoining(false)
    setPanel(null)
    setFocus(undefined)
    setWatchedStreams(resumedWatch)
    setMutedStreams([])
    setPausedStreams([])
    setPopoutId(null)
    setPopoutAutoAudience(false)
    const update = () => {
      if (!disposed) refresh((count) => count + 1)
    }
    const playback = () => {
      if (!disposed) setPlayBlocked(!client.canPlaybackAudio)
    }
    const syncRemoteScreen = (pub: unknown, participant: Participant) => {
      const p = pub as {
        source?: Track.Source
        isDesired?: boolean
        isSubscribed?: boolean
        setSubscribed?: (s: boolean) => void
      }
      if (
        (p.source === Track.Source.ScreenShare || p.source === Track.Source.ScreenShareAudio) &&
        typeof p.setSubscribed === 'function'
      ) {
        const want = watchedRef.current.includes(participant.identity)
        if (wantsSubscription(p) !== want) p.setSubscribed(want)
      }
      update()
    }
    client
      .on(RoomEvent.ConnectionStateChanged, (state) => {
        if (disposed) return
        setConnection(state)
        syncPeople()
        diagnostics.recordEvent('call.state', { state })
        if (state === ConnectionState.Disconnected) {
          setPanel(null)
          setPopoutId(null)
          setPopoutAutoAudience(false)
        }
      })
      .on(RoomEvent.ParticipantConnected, () => {
        syncPeople()
        update()
      })
      .on(RoomEvent.ParticipantDisconnected, () => {
        syncPeople()
        update()
      })
      .on(RoomEvent.ParticipantNameChanged, update)
      .on(RoomEvent.TrackSubscribed, (_track, pub, participant) => {
        if (pub.source === Track.Source.ScreenShare) {
          diagnostics.recordEvent('stream.subscribed', { peer: participant.identity })
        }
        syncRemoteScreen(pub, participant)
      })
      .on(RoomEvent.TrackUnsubscribed, update)
      .on(RoomEvent.TrackPublished, syncRemoteScreen)
      .on(RoomEvent.TrackUnpublished, update)
      .on(RoomEvent.TrackStreamStateChanged, (pub, streamState, participant) => {
        if (disposed || pub.source !== Track.Source.ScreenShare) return
        const paused = streamState === Track.StreamState.Paused
        diagnostics.recordEvent(paused ? 'stream.pausedBySfu' : 'stream.resumedBySfu', {
          peer: participant.identity,
        })
        setPausedStreams((prev) => {
          if (paused) return prev.includes(participant.identity) ? prev : [...prev, participant.identity]
          return prev.includes(participant.identity) ? prev.filter((id) => id !== participant.identity) : prev
        })
        update()
      })
      .on(RoomEvent.LocalTrackPublished, update)
      .on(RoomEvent.LocalTrackUnpublished, update)
      .on(RoomEvent.ParticipantPermissionsChanged, (_before, participant) => {
        // The server can end a share too, for example when a subscription runs out.
        const allowed = participant.permissions?.canPublishSources ?? []
        const screen = Track.sourceToProto(Track.Source.ScreenShare)
        if (
          !disposed &&
          participant === client.localParticipant &&
          allowed.length &&
          !allowed.includes(screen)
        )
          endShare(client.localParticipant)
        update()
      })
      .on(RoomEvent.TrackMuted, update)
      .on(RoomEvent.TrackUnmuted, update)
      .on(RoomEvent.ActiveSpeakersChanged, update)
      .on(RoomEvent.AudioPlaybackStatusChanged, playback)
      .on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
        if (disposed || participant !== client.localParticipant) return
        const mapped = mapConnectionQuality(quality)
        const videoActive = localVideoSenders(client).length > 0
        diagnostics.recordEvent('quality.change', { quality: mapped, videoActive })
        const snap = smartControllerRef.current!.setConnectionQuality(mapped, Date.now(), videoActive)
        applySmartRef.current(client, snap)
      })
      .on(RoomEvent.Reconnecting, () => {
        if (disposed) return
        diagnostics.recordEvent('call.reconnecting')
        const snap = smartControllerRef.current!.onReconnect()
        applySmartRef.current(client, snap)
      })
      .on(RoomEvent.Reconnected, () => {
        if (disposed) return
        diagnostics.recordEvent('call.reconnected')
        const snap = smartControllerRef.current!.onReconnect()
        applySmartRef.current(client, snap)
      })
      .on(RoomEvent.DataReceived, (payload, participant, _kind, receivedTopic, encryptionType) => {
        if (disposed || receivedTopic !== AUDIENCE_TOPIC || !participant) return
        // Without encryption it can come from the call server as well.
        if (!encryptionType) return
        const sender = participant.identity
        if (!audiencePackets(sender) || !audienceBytes(sender, payload.byteLength)) return
        const packet = decodeAudiencePacket(payload)
        if (!packet) return
        // Only people in this call have a stream to draw on.
        if (packet.h !== client.localParticipant.identity && !client.remoteParticipants.has(packet.h)) return
        // The name comes from the call, not from the packet.
        if (packet.t === 's' || packet.t === 'x')
          packet.n = sanitizeAuthorName(
            usersRef.current.get(sender)?.displayName || participant.name || sender,
          )
        const store = audienceStoreRef.current!
        const res = store.applyPacket(packet, participant.identity)
        if (
          res.rebroadcastPerms &&
          client.localParticipant &&
          packet.h === client.localParticipant.identity &&
          client.localParticipant.isScreenShareEnabled
        ) {
          // One answer reaches everyone, so several questions share it.
          if (permsTimer) return
          permsTimer = window.setTimeout(
            () => {
              permsTimer = 0
              if (disposed || !client.localParticipant.isScreenShareEnabled) return
              permsSentAt = Date.now()
              const h = client.localParticipant.identity
              void publishAudiencePacket(client, { t: 'm', h, perms: store.getPermissions(h) })
            },
            Math.max(0, permsSentAt + 1000 - Date.now()),
          )
        }
      })
    audienceStoreRef.current!.reset()
    smartControllerRef.current!.reset()
    lastSmartTierRef.current = bitRate.current
    lastSmartYieldRef.current = 'none'
    diagnostics.startCall({
      audioBitrate: bitRate.current,
      turnActive: !!turn,
      route: turn ? 'turn:' + turn.host : url,
    })
    setSmartAudio(null)
    publishSmartAudioState(null)
    setConnection(ConnectionState.Connecting)
    setProblem('')
    setPlayBlocked(false)
    setRoom(client)
    // Defer the network operation through React's development mount/unmount pass.
    const start = window.setTimeout(async () => {
      try {
        const sink = getPreferences().output
        const sinkContext = audioContext as
          (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | undefined
        if (!disposed && sink && sinkContext?.setSinkId)
          await sinkContext.setSinkId(sink).catch(() => {
            if (!disposed) setProblem('Selected speakers unavailable.')
          })
        if (disposed) return
        await keys.start()
        await encryptEverything(client)
        if (disposed) return
        const ice = turn ? 'turn:' + turn.host + ':' + turn.port : undefined
        await client.connect(
          url,
          token,
          turn
            ? {
                rtcConfig: {
                  iceTransportPolicy: 'relay',
                  iceServers: [
                    {
                      urls: [ice + '?transport=udp', ice + '?transport=tcp'],
                      username: turn.username,
                      credential: turn.credential,
                    },
                  ],
                },
              }
            : undefined,
        )
        if (!disposed && sink)
          await client
            .switchActiveDevice('audiooutput', sink)
            .catch(() => setProblem('Selected speakers unavailable.'))
        if (!disposed) {
          update()
          playback()
        }
      } catch (e) {
        if (!disposed) {
          diagnostics.recordEvent('call.error', { message: message(e) })
          setConnection(ConnectionState.Disconnected)
          setProblem('Could not join voice. ' + message(e))
          onRouteFailure?.()
        }
      }
    }, 0)
    return () => {
      disposed = true
      clearTimeout(start)
      window.removeEventListener('drift-event', onChatEvent)
      keys.stop()
      audioContext.removeEventListener('statechange', resumeAudio)
      document.removeEventListener('visibilitychange', resumeAudio)
      window.removeEventListener('pageshow', resumeAudio)
      window.removeEventListener('focus', resumeAudio)
      diagnostics.endCall()
      void diagnostics.maybeAutoUpload('auto-call-end', diagAllowedRef.current)
      void videoYieldRef.current?.restoreAll().catch(() => {})
      window.drift.streamOverlay?.stop()
      audienceStoreRef.current?.reset()
      publishSmartAudioState(null)
      void client.dispose().finally(() => {
        if (audioContext) void audioContext.close()
      })
    }
  }, [url, token, attempt])

  useEffect(() => {
    const phase: VoicePhase = connected
      ? 'connected'
      : connection === ConnectionState.Connecting
        ? 'connecting'
        : connection === ConnectionState.Disconnected
          ? 'failed'
          : 'reconnecting'
    status.current({ muted: !micActive || !enabled, deafened, sharing, connected, phase })
  }, [micActive, enabled, deafened, sharing, connected, connection])

  useEffect(() => {
    onPing(null)
    if (!room || !connected) return
    let active = true
    let timer: number
    async function sample(client: Room) {
      if (!active) return
      const paused = isWindowPaused()
      if (!paused) {
        const ms = await voicePing(client).catch(() => null)
        if (!active) return
        onPing(ms)
      }
      timer = window.setTimeout(() => sample(client), paused ? 10000 : isWindowInactive() ? 6000 : 2000)
    }
    const wake = () => {
      if (!isWindowPaused() && active) {
        window.clearTimeout(timer)
        void sample(room)
      }
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('focus', wake)
    void sample(room)
    return () => {
      active = false
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('focus', wake)
    }
  }, [room, connected, onPing])

  const pushKey = talkKey(prefs)
  useEffect(() => {
    if (!prefs.pushToTalk) return
    const down = (e: KeyboardEvent) => {
      if (e.code === pushKey && !e.defaultPrevented && !document.querySelector('.st-form:focus-within'))
        setPressed(true)
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === pushKey) setPressed(false)
    }
    const blur = () => setPressed(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
      setPressed(false)
    }
  }, [prefs.pushToTalk, pushKey])

  useEffect(() => {
    if (!local || !room) return
    let cancelled = false
    if (!enabled) void pendingMic.current?.mute()
    micJob.current = micJob.current
      .then(async () => {
        if (cancelled) return
        const existing = local.getTrackPublication(Track.Source.Microphone)?.audioTrack
        if (!enabled) {
          await existing?.mute()
          return
        }
        if (!connected) return
        if (existing) {
          // A settings-page save also queues applyDevices. Let it finish
          // before deciding whether this track needs a new processor.
          await settingsJob.current
          if (cancelled) return
          if (existing.isMuted) await syncMicMode(existing, activePrefs)
          if (cancelled) return
          await setInputVolume(existing, activePrefs.inputVolume, activePrefs)
          if (cancelled) return
          await existing.unmute()
          return
        }
        const [track] = await local.createTracks({ audio: micOptions(activePrefs), video: false })
        if (!track) throw new Error('No microphone found.')
        if (cancelled || room.state !== ConnectionState.Connected) {
          track.stop()
          return
        }
        pendingMic.current = track as LocalAudioTrack
        try {
          await syncMicMode(track as LocalAudioTrack, activePrefs)
          if (cancelled || room.state !== ConnectionState.Connected) {
            track.stop()
            return
          }
          await setInputVolume(track as LocalAudioTrack, activePrefs.inputVolume, activePrefs)
          if (cancelled || room.state !== ConnectionState.Connected) {
            track.stop()
            return
          }
          const initialKbps = smartControllerRef.current?.targetKbps ?? bitRate.current
          await local.publishTrack(track, {
            dtx: true,
            // Chromium repeats packets before they are encrypted, which LiveKit cannot combine.
            red: false,
            audioPreset: { maxBitrate: initialKbps * 1000, priority: 'high' },
          })
        } catch (e) {
          track.stop()
          throw e
        } finally {
          pendingMic.current = null
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setMuted(true)
          setProblem('Microphone unavailable. ' + message(e))
        }
      })
    return () => {
      cancelled = true
    }
  }, [
    local,
    room,
    enabled,
    connected,
    activePrefs.input,
    activePrefs.noiseMode,
    activePrefs.inputVolume,
    activePrefs.micThreshold,
  ])

  // Apply step: moves the call's live tracks from `old` to `next`. A microphone or camera that
  // is not running yet starts with the saved values instead. Push to talk and speaker volume
  // follow `prefs` directly.
  async function applyDevices(old: Preferences, nextRaw: Preferences) {
    if (!room) return
    const next = sanitizePrefs(nextRaw)
    const self = room.localParticipant
    const mic = self.getTrackPublication(Track.Source.Microphone)?.audioTrack
    const webcam = self.getTrackPublication(Track.Source.Camera)?.videoTrack
    if (next.output !== old.output) await room.switchActiveDevice('audiooutput', next.output)
    if (mic && next.input !== old.input)
      await room.switchActiveDevice('audioinput', next.input || 'default', !!next.input)
    if (mic && (next.noiseMode !== old.noiseMode || next.input !== old.input) && !mic.isMuted)
      await syncMicMode(mic, next)
    if (
      mic &&
      (next.inputVolume !== old.inputVolume ||
        next.noiseMode !== old.noiseMode ||
        next.micThreshold !== old.micThreshold)
    )
      await setInputVolume(mic, next.inputVolume, next)
    if (webcam && old.camera !== next.camera) await webcam.setDeviceId(next.camera || 'default')
    if (webcam && next.background !== old.background) await setCameraBackground(webcam, next.background)
  }
  const applyLive = useRef(applyDevices)
  applyLive.current = applyDevices
  // Device changes run one at a time, in the order they were saved.
  function queue(job: () => Promise<void>) {
    const run = settingsJob.current.then(job)
    settingsJob.current = run.catch(() => {})
    return run
  }
  // Save step. The change notification for our own save is recognised and ignored.
  function save(next: Preferences) {
    saved.current = next
    setPrefs(next)
    try {
      savePreferences(next)
    } catch {
      setProblem('Settings applied for this call only. Lucid could not save your preferences.')
    }
  }
  // Changes saved elsewhere, such as the settings page, reach this call too.
  useEffect(
    () =>
      subscribePreferences((next) => {
        if (next === saved.current) return
        saved.current = next
        setPrefs(next)
        queue(async () => {
          // Skip to the newest saved values. An earlier failure is retried as part of the diff.
          const target = saved.current
          await applyLive.current(live.current, target)
          live.current = target
        }).catch((e) => setProblem('Could not switch to your new voice settings. ' + message(e)))
      }),
    [],
  )
  function configure(next: Preferences) {
    return queue(async () => {
      await applyLive.current(live.current, next)
      live.current = next
      save(next)
      setPanel(null)
    })
  }
  function reconnect() {
    // The join token expires after five minutes, so a full reconnect needs a new one.
    if (!onReconnect) return retry((n) => n + 1)
    setRejoining(true)
    onReconnect()
  }
  useEffect(() => {
    if (!rejoining) return
    // A new token replaces this room. If fetching it failed, allow another try.
    const timer = window.setTimeout(() => setRejoining(false), 10000)
    return () => clearTimeout(timer)
  }, [rejoining])
  async function toggleCamera() {
    if (!local || !room || cameraBusy) return
    if (!camera && cameraState !== 'enabled') {
      setProblem(featureMessage(cameraState, 'Camera video'))
      return
    }
    setCameraBusy(true)
    try {
      const current = local.getTrackPublication(Track.Source.Camera)?.videoTrack
      if (current) {
        await local.unpublishTrack(current, true)
        if (camera) return
      }
      const [track] = await local.createTracks({
        audio: false,
        video: { deviceId: prefs.camera || undefined },
      })
      if (!track) throw Error('No camera found.')
      try {
        // Start segmentation before publishing so the first frame uses the selected effect.
        await setCameraBackground(track as LocalVideoTrack, activePrefs.background)
        if (room.state !== ConnectionState.Connected) {
          track.stop()
          return
        }
        await local.publishTrack(track)
      } catch (e) {
        track.stop()
        throw e
      }
    } catch (e) {
      setProblem('Camera unavailable. ' + message(e))
    } finally {
      setCameraBusy(false)
    }
  }
  async function share(source: Source, rawOptions: Preferences, temporary: boolean) {
    if (!room || !local || !connected) throw new Error('Connect to voice before streaming.')
    if (screenShareState !== 'enabled') throw new Error(featureMessage(screenShareState, 'Screen sharing'))
    const options = { ...rawOptions, ...clampStreamQuality(rawOptions, features) }
    const { height, fps } = options
    const systemAudio =
      window.drift.platform !== 'linux' && systemAudioState === 'enabled' && options.systemAudio
    const width = Math.round((height * 16) / 9)
    setShareBusy(true)
    try {
      await window.drift.select(source.id, systemAudio)
      if (room.state !== ConnectionState.Connected) throw new Error('Voice connection lost.')
      const mimeTypes = (RTCRtpSender.getCapabilities('video')?.codecs ?? []).map((c) => c.mimeType)
      const currentRttMs = smartControllerRef.current?.snapshot().rttMs ?? null
      const startBitrate = initialScreenBitrate(options, currentRttMs)
      const probes: Partial<Record<ScreenVideoCodec, CodecProbeResult>> = {}
      const probeCodec = async (contentType: string): Promise<CodecProbeResult | undefined> => {
        if (typeof navigator === 'undefined' || !navigator.mediaCapabilities?.encodingInfo) return undefined
        let timer: number | undefined
        try {
          const timeout = new Promise<undefined>((resolve) => {
            timer = window.setTimeout(() => resolve(undefined), 250)
          })
          return await Promise.race([
            navigator.mediaCapabilities
              .encodingInfo({
                type: 'webrtc',
                video: { contentType, width, height, bitrate: startBitrate, framerate: fps },
              })
              .then((info) => ({
                supported: info.supported,
                powerEfficient: info.powerEfficient,
                smooth: info.smooth,
              }))
              .catch(() => undefined),
            timeout,
          ])
        } finally {
          if (timer !== undefined) window.clearTimeout(timer)
        }
      }
      const hasMime = (mime: string) => mimeTypes.some((m) => m.toLowerCase() === mime)
      const [h264Probe, vp9Probe] = await Promise.all([
        hasMime('video/h264')
          ? probeCodec('video/H264; profile-level-id=42e01f; packetization-mode=1')
          : Promise.resolve(undefined),
        hasMime('video/vp9') ? probeCodec('video/VP9; profile-id=0') : Promise.resolve(undefined),
      ])
      if (h264Probe) probes.h264 = h264Probe
      if (vp9Probe) probes.vp9 = vp9Probe
      const videoCodec = chooseScreenCodec(options, mimeTypes, probes)
      const pub = await local.setScreenShareEnabled(
        true,
        {
          resolution: { width, height, frameRate: fps },
          audio: systemAudio ? { restrictOwnAudio: true } : false,
          systemAudio: systemAudio ? 'include' : 'exclude',
          contentHint: options.priority === 'motion' ? 'motion' : 'detail',
        },
        screenEncoding(options, videoCodec, currentRttMs),
      )
      if (!pub?.videoTrack) throw new Error('No video received. Refresh the picker and try again.')
      const screen = pub.videoTrack.mediaStreamTrack
      shareOptionsRef.current = streamValues(options)
      sharedDisplayIdRef.current = source.displayId || ''
      const store = audienceStoreRef.current!
      store.clearHost(local.identity)
      const hostPerms = store.getPermissions(local.identity)
      void publishAudiencePacket(room, { t: 'm', h: local.identity, perms: hostPerms })
      const stopOverlayOnEnd = () => {
        setHostAnnotating(false)
        window.drift.streamOverlay?.stop()
        store.clearHost(local.identity)
      }
      screen.addEventListener('ended', stopOverlayOnEnd, { once: true })
      // LiveKit requests ideal resolution only; cap captures on 1440p/4K displays so the
      // encoder never receives raw >1080p frames when 1080p60 was selected.
      const captured = typeof screen.getSettings === 'function' ? screen.getSettings() : {}
      const exceedsTarget =
        (captured.height && captured.height > height * 1.05) ||
        (captured.width && captured.width > width * 1.05) ||
        (captured.frameRate && captured.frameRate > fps + 5)
      if (exceedsTarget && typeof screen.applyConstraints === 'function') {
        await screen
          .applyConstraints({
            width: { ideal: width, max: width },
            height: { ideal: height, max: height },
            frameRate: { ideal: fps, max: fps },
          })
          .catch(() => {})
      }
      const afterCap = typeof screen.getSettings === 'function' ? screen.getSettings() : captured
      diagnostics.recordEvent('stream.start', {
        preset: streamValues(options),
        videoCodec,
        h264: videoCodec === 'h264',
        h264PowerEfficient: probes.h264?.powerEfficient,
        probes,
        systemAudio,
        captured: { w: captured.width, h: captured.height, fps: captured.frameRate },
        effective: { w: afterCap.width, h: afterCap.height, fps: afterCap.frameRate },
      })
      const loopback = local.getTrackPublication(Track.Source.ScreenShareAudio)?.audioTrack
      // Closing a shared window ends its video. Windows loopback may keep running independently.
      if (loopback) {
        const stopAudio = () => {
          if (local.getTrackPublication(Track.Source.ScreenShareAudio)?.audioTrack !== loopback) return
          loopback.stop()
          void local.unpublishTrack(loopback).catch((e) => setProblem(message(e)))
        }
        screen.addEventListener('ended', stopAudio, { once: true })
        if (screen.readyState === 'ended') stopAudio()
      } else if (systemAudio) {
        setProblem('Sharing video only. Windows did not supply system audio.')
      }
      // Keep device changes saved elsewhere while the picker was open.
      save({ ...saved.current, ...(temporary ? {} : streamValues(options)), systemAudio })
      setPanel(null)
    } finally {
      setShareBusy(false)
    }
  }
  // Tells the member which limit ended the share. The track itself is already gone by then.
  useEffect(() => {
    function stopped(e: Event) {
      const { channelId: room, height, mbps } = (e as CustomEvent).detail
      if (room !== channelId) return
      const limits = [height && height + 'p', mbps && mbps + ' Mbps'].filter(Boolean).join(' and ')
      setProblem(
        `Your stream was stopped. Your role allows up to ${limits}. Try again in a minute with a lower quality.`,
      )
    }
    window.addEventListener('stream-stopped', stopped)
    return () => window.removeEventListener('stream-stopped', stopped)
  }, [channelId])
  const toggleShare = useCallback(async () => {
    if (!local || shareBusy) return
    if (!sharing) {
      if (screenShareState !== 'enabled') {
        if (screenShareState !== 'hidden') setProblem(featureMessage(screenShareState, 'Screen sharing'))
        return
      }
      if (connected) setPanel('picker')
      return
    }
    setShareBusy(true)
    try {
      await local.setScreenShareEnabled(false)
      endShare(local)
      diagnostics.recordEvent('stream.stop')
    } catch (e) {
      diagnostics.recordEvent('stream.error', { message: message(e) })
      setProblem('Could not stop streaming. ' + message(e))
    } finally {
      setShareBusy(false)
    }
  }, [local, shareBusy, sharing, connected, screenShareState])

  const toggleMute = useCallback(() => {
    if (deafened) {
      setDeafened(false)
      setMuted(false)
    } else setMuted((v) => !v)
  }, [deafened])
  const toggleDeafen = useCallback(() => setDeafened((v) => !v), [])
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      // The settings page handles its own Escape.
      if (e.defaultPrevented || document.querySelector('.st-page')) return
      if (e.key === 'Escape' && !document.fullscreenElement && !shareBusy) {
        if (panel) setPanel(null)
        else setFocus('')
      }
    }
    window.addEventListener('voice-mute', toggleMute)
    window.addEventListener('voice-deafen', toggleDeafen)
    window.addEventListener('voice-share', toggleShare)
    const settings = () => {
      if (!shareBusy) setPanel('settings')
    }
    window.addEventListener('voice-settings', settings)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('voice-mute', toggleMute)
      window.removeEventListener('voice-deafen', toggleDeafen)
      window.removeEventListener('voice-share', toggleShare)
      window.removeEventListener('voice-settings', settings)
      window.removeEventListener('keydown', escape)
    }
  }, [toggleMute, toggleDeafen, toggleShare, shareBusy, panel])

  const userById = useMemo(() => new Map(users.map((u) => [String(u.id), u])), [users])
  usersRef.current = userById
  const activeStreamList = useMemo(() => (streams ? streams.split(',') : []), [streams])
  // Streams seen in this connection. A reconnect starts with none, and the people sharing may
  // need a few seconds to publish again, so what was being watched is kept for that long.
  const seenStreams = useRef(new Set<string>())
  const [streamsSettled, settleStreams] = useState(false)
  useEffect(() => {
    if (!connected) return
    const timer = window.setTimeout(() => settleStreams(true), 20000)
    return () => {
      window.clearTimeout(timer)
      settleStreams(false)
      seenStreams.current.clear()
    }
  }, [connected, room])
  useEffect(() => {
    if (!connected) return
    const active = new Set(activeStreamList)
    for (const id of active) seenStreams.current.add(id)
    const keepWatching = (id: string) => active.has(id) || (!streamsSettled && !seenStreams.current.has(id))
    watchedRef.current = watchedRef.current.filter(keepWatching)
    setWatchedStreams((prev) => {
      const next = prev.filter(keepWatching)
      return next.length === prev.length ? prev : next
    })
    setMutedStreams((prev) => {
      const next = prev.filter((id) => active.has(id))
      return next.length === prev.length ? prev : next
    })
    setPausedStreams((prev) => {
      const next = prev.filter((id) => active.has(id))
      return next.length === prev.length ? prev : next
    })
    setPopoutId((prev) => {
      if (!prev) return null
      if (prev === local?.identity) return sharing ? prev : null
      return active.has(prev) ? prev : null
    })
  }, [activeStreamList, local?.identity, sharing, connected, streamsSettled])

  const setStreamSubscription = useCallback(
    (identity: string, subscribed: boolean) => {
      const remote = room?.remoteParticipants.get(identity)
      if (!remote) return
      for (const source of [Track.Source.ScreenShare, Track.Source.ScreenShareAudio]) {
        const pub = remote.getTrackPublication(source) as
          { isDesired?: boolean; isSubscribed?: boolean; setSubscribed?: (s: boolean) => void } | undefined
        if (pub && typeof pub.setSubscribed === 'function' && wantsSubscription(pub) !== subscribed) {
          pub.setSubscribed(subscribed)
        }
      }
    },
    [room],
  )

  useEffect(() => {
    if (!room || !connected) return
    const watched = new Set(watchedStreams)
    for (const p of room.remoteParticipants.values()) {
      setStreamSubscription(p.identity, watched.has(p.identity))
    }
  }, [room, connected, watchedStreams, streams, setStreamSubscription])
  // Ask each watched host for the current audience permissions, also after a reconnect.
  const watchedLive = watchedStreams.filter((id) => activeStreamList.includes(id)).join(',')
  const askedHosts = useRef(new Set<string>())
  useEffect(() => {
    if (!room || !connected) {
      askedHosts.current.clear()
      return
    }
    const hosts = new Set(watchedLive ? watchedLive.split(',') : [])
    for (const id of askedHosts.current) if (!hosts.has(id)) askedHosts.current.delete(id)
    for (const id of hosts) {
      if (askedHosts.current.has(id)) continue
      askedHosts.current.add(id)
      void publishAudiencePacket(room, { t: 'q', h: id })
    }
  }, [room, connected, watchedLive])

  const joinStream = useCallback(
    (person: Participant) => {
      if (!watchedRef.current.includes(person.identity)) {
        watchedRef.current = [...watchedRef.current, person.identity]
      }
      setWatchedStreams((prev) => (prev.includes(person.identity) ? prev : [...prev, person.identity]))
      setStreamSubscription(person.identity, true)
      setFocus(person.sid + '-screen')
    },
    [setStreamSubscription],
  )
  const leaveStream = useCallback(
    (person: Participant) => {
      watchedRef.current = watchedRef.current.filter((id) => id !== person.identity)
      setWatchedStreams((prev) => prev.filter((id) => id !== person.identity))
      setStreamSubscription(person.identity, false)
      setPopoutId((prev) => (prev === person.identity ? null : prev))
      setFocus((prev) => (prev === person.sid + '-screen' ? '' : prev))
    },
    [setStreamSubscription],
  )
  const toggleStreamMute = useCallback((identity: string) => {
    setMutedStreams((prev) =>
      prev.includes(identity) ? prev.filter((id) => id !== identity) : [...prev, identity],
    )
  }, [])
  const handleStreamVolume = useCallback(
    (identity: string, value: number) => onVolume('s:' + identity, value),
    [onVolume],
  )
  const focusRef = useRef<string | undefined>(undefined)
  const handlePin = useCallback((tileId: string) => {
    setFocus(focusRef.current === tileId ? '' : tileId)
  }, [])
  const openPopout = useCallback(
    (identity: string, autoAudience = false) => {
      if (popoutState !== 'enabled') {
        setProblem(featureMessage(popoutState, 'Pop-out stream window'))
        return
      }
      setPopoutAutoAudience(autoAudience)
      setPopoutId(identity)
    },
    [popoutState],
  )
  const focusPopout = useCallback(() => popoutFocusRef.current?.(), [])
  const closePopout = useCallback(() => {
    setPopoutId(null)
    setPopoutAutoAudience(false)
  }, [])
  const sendAudiencePacket = useCallback(
    (packet: AudiencePacket) => {
      if (!room || !connected || !audienceAllowedRef.current) return
      void publishAudiencePacket(room, packet)
    },
    [room, connected],
  )
  const updateHostPermissions = useCallback(
    (next: AudiencePermissions) => {
      const hostId = room?.localParticipant?.identity
      if (!hostId || !audienceStoreRef.current) return
      const applied = audienceStoreRef.current.setPermissions(hostId, next)
      setAudienceRev((r) => r + 1)
      if (room && connected) {
        void publishAudiencePacket(room, { t: 'm', h: hostId, perms: applied })
      }
    },
    [room, connected],
  )

  // Keep UI badges and host permission state synced at a gentle cadence (never re-rendering at 60fps).
  useEffect(() => {
    const store = audienceStoreRef.current!
    let timer = 0
    const bump = () => {
      if (timer) return
      timer = window.setTimeout(() => {
        timer = 0
        setAudienceRev((r) => r + 1)
      }, 140)
    }
    const unsub = store.subscribe(bump)
    const expirySweep = window.setInterval(() => {
      if (store.pruneAll(Date.now())) bump()
    }, 900)
    return () => {
      unsub()
      window.clearTimeout(timer)
      window.clearInterval(expirySweep)
    }
  }, [])

  // Host desktop screen overlay: shows live audience drawings click-through when hostScreenOverlay is on,
  // and becomes an interactive borderless top-of-screen annotation dock when the host enables Annotate.
  const hostPerms = local?.identity
    ? audienceStoreRef.current!.getPermissions(local.identity)
    : DEFAULT_AUDIENCE_PERMISSIONS
  const passiveOverlayEnabled =
    connected && sharing && audienceState === 'enabled' && hostPerms.enabled && hostPerms.hostScreenOverlay
  const hostOverlayAnnotateEnabled = connected && sharing && audienceState === 'enabled' && hostAnnotating
  const overlayNeedsSync = passiveOverlayEnabled || hostOverlayAnnotateEnabled

  useEffect(() => {
    if (!connected || !sharing || audienceState !== 'enabled') {
      setHostAnnotating(false)
    }
  }, [connected, sharing, audienceState])

  useEffect(() => {
    const hostId = local?.identity
    if (!overlayNeedsSync || !hostId) {
      window.drift.streamOverlay?.stop()
      return
    }
    const store = audienceStoreRef.current!
    window.drift.streamOverlay?.start({
      displayId: sharedDisplayIdRef.current,
      enabled: passiveOverlayEnabled,
    })
    let timer = 0
    const push = () => {
      const items = store.getActiveItems(hostId, Date.now())
      window.drift.streamOverlay?.sync({ items, now: Date.now() })
    }
    push()
    const unsub = store.subscribe((changedHost) => {
      if (changedHost !== hostId || timer) return
      timer = window.setTimeout(() => {
        timer = 0
        push()
      }, 28)
    })
    return () => {
      unsub()
      window.clearTimeout(timer)
      if (!passiveOverlayEnabled && !hostOverlayAnnotateEnabled) {
        window.drift.streamOverlay?.stop()
      }
    }
  }, [overlayNeedsSync, passiveOverlayEnabled, hostOverlayAnnotateEnabled, local?.identity])

  useEffect(() => {
    const hostId = local?.identity
    if (!hostId) return
    if (!hostOverlayAnnotateEnabled) {
      window.drift.streamOverlay?.setAnnotate?.({ enabled: false })
      return
    }
    const store = audienceStoreRef.current!
    const hostSelfName = userById.get(hostId)?.displayName || local?.name || hostId || 'You'
    const canUndo = store.getActiveItems(hostId).some((item) => item.authorId === hostId)
    window.drift.streamOverlay?.setAnnotate?.({
      enabled: true,
      displayId: sharedDisplayIdRef.current,
      hostId,
      selfName: hostSelfName,
      tool: audienceTool,
      color: audienceColor,
      width: audienceWidth,
      textStyle: audienceTextStyle,
      textSize: audienceTextSize,
      fadeSeconds: hostPerms.fadeSeconds,
      canUndo,
    })
  }, [
    hostOverlayAnnotateEnabled,
    local?.identity,
    local?.name,
    userById,
    audienceTool,
    audienceColor,
    audienceWidth,
    audienceTextStyle,
    audienceTextSize,
    hostPerms.fadeSeconds,
    audienceRev,
  ])

  useEffect(() => {
    if (!hostOverlayAnnotateEnabled || !local?.identity) return
    const hostId = local.identity
    const store = audienceStoreRef.current!
    const offPacket = window.drift.streamOverlay?.onPacket?.((raw) => {
      const packet = decodeAudiencePacket(JSON.stringify(raw))
      if (!packet || packet.h !== hostId) return
      store.applyPacket(packet, hostId, Date.now())
      sendAudiencePacket(packet)
    })
    const offControl = window.drift.streamOverlay?.onControl?.((action) => {
      if (!action || typeof action !== 'object') return
      if (action.type === 'close') {
        setHostAnnotating(false)
      } else if (action.type === 'undo') {
        const removedId = store.undoLast(hostId, hostId)
        if (removedId) sendAudiencePacket({ t: 'd', h: hostId, id: removedId })
      } else if (action.type === 'clear') {
        store.applyPacket({ t: 'c', h: hostId }, hostId)
        sendAudiencePacket({ t: 'c', h: hostId })
      } else if (action.type === 'state') {
        if (typeof action.tool === 'string') setAudienceTool(action.tool as AudienceTool)
        if (typeof action.color === 'string') setAudienceColor(action.color)
        if (typeof action.width === 'number' && Number.isFinite(action.width)) setAudienceWidth(action.width)
        if (action.textStyle === 'pill' || action.textStyle === 'neon') setAudienceTextStyle(action.textStyle)
        if (action.textSize === 'sm' || action.textSize === 'md' || action.textSize === 'lg')
          setAudienceTextSize(action.textSize)
      }
    })
    return () => {
      offPacket?.()
      offControl?.()
    }
  }, [hostOverlayAnnotateEnabled, local?.identity, sendAudiencePacket])

  useEffect(() => {
    if (!sharing || audienceState !== 'enabled') setHostBarAudOpen(false)
  }, [sharing, audienceState])

  useLayoutEffect(() => {
    if (!hostBarAudOpen) {
      setHostPopPos(null)
      return
    }
    const updatePos = () => {
      const btn = hostBarBtnRef.current
      if (!btn) return
      const rect = btn.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight
      const popWidth = Math.min(304, vw - 24)
      const margin = 12
      const left = Math.max(
        margin,
        Math.min(rect.left + rect.width / 2 - popWidth / 2, vw - margin - popWidth),
      )
      const bottom = Math.max(margin, vh - rect.top + 12)
      const maxHeight = Math.max(180, Math.min(520, rect.top - 24))
      setHostPopPos({ left, bottom, maxHeight })
    }
    updatePos()
    window.addEventListener('resize', updatePos)
    window.addEventListener('scroll', updatePos, true)
    return () => {
      window.removeEventListener('resize', updatePos)
      window.removeEventListener('scroll', updatePos, true)
    }
  }, [hostBarAudOpen])

  useEffect(() => {
    if (!hostBarAudOpen) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (hostPopRef.current?.contains(target) || hostBarBtnRef.current?.contains(target)) return
      setHostBarAudOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setHostBarAudOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [hostBarAudOpen])
  const soundboardOutput = useMemo(
    () => ({
      deafened,
      output: prefs.output,
      outputVolume: (prefs.outputVolume * master) / 100,
      volumes,
    }),
    [deafened, prefs.output, prefs.outputVolume, master, volumes],
  )

  const people = local ? [local, ...remotes] : []
  const selfId = local?.identity ?? ''
  const selfName = (selfId && (userById.get(selfId)?.displayName || local?.name)) || selfId || 'You'
  void audienceRev
  const tiles = [
    ...people
      .filter((p) => p !== local && p.isScreenShareEnabled)
      .map((person) => ({ person, screen: true, id: person.sid + '-screen' })),
    ...people.map((person) => ({ person, screen: false, id: person.sid })),
  ]
  const focus =
    selectedTile ??
    tiles.find(
      (t) =>
        t.screen &&
        t.person !== local &&
        watchedStreams.includes(t.person.identity) &&
        popoutId !== t.person.identity,
    )?.id
  focusRef.current = focus
  const focused = tiles.length > 1 && tiles.some((t) => t.id === focus)
  if (focused) tiles.sort((a, b) => Number(b.id === focus) - Number(a.id === focus))
  const cols = tiles.length === 1 ? 1 : tiles.length <= 4 ? 2 : tiles.length <= 9 ? 3 : 4
  const popoutPerson =
    popoutId && popoutState === 'enabled'
      ? people.find(
          (p) =>
            p !== local &&
            p.identity === popoutId &&
            p.isScreenShareEnabled &&
            watchedStreams.includes(p.identity),
        )
      : undefined
  const popoutMedia = popoutPerson?.getTrackPublication(Track.Source.ScreenShare)
  const popoutVideo =
    popoutMedia && !popoutMedia.isMuted && popoutMedia.isEncrypted ? popoutMedia.videoTrack : undefined
  const popoutUser = popoutPerson ? userById.get(popoutPerson.identity) : undefined
  const popoutName = popoutPerson ? popoutUser?.displayName || popoutPerson.name || popoutPerson.identity : ''
  const disconnected = connection === ConnectionState.Disconnected
  const connecting = connection === ConnectionState.Connecting
  const reconnectRef = useRef(reconnect)
  reconnectRef.current = reconnect
  const onLeaveRef = useRef(onLeave)
  onLeaveRef.current = onLeave
  const handleLeaveClick = useCallback(() => {
    forgetWatchedStreams()
    onLeaveRef.current()
  }, [])
  const label = connected
    ? 'Connected'
    : connecting
      ? 'Connecting'
      : disconnected
        ? 'Disconnected'
        : 'Reconnecting'
  const secured = securityText(
    security,
    (id) =>
      userById.get(String(id))?.displayName ?? room?.remoteParticipants.get(String(id))?.name ?? 'a member',
  )
  const mixOption = room?.options?.webAudioMix
  const roomAudioContext =
    mixOption && typeof mixOption === 'object' && 'audioContext' in mixOption
      ? (mixOption as { audioContext: AudioContext }).audioContext
      : undefined
  return (
    <>
      {remotes.map((p) =>
        Array.from(p.audioTrackPublications.values()).map((pub) => {
          if (!pub.audioTrack || !pub.isEncrypted) return null
          const isStreamAudio = pub.source === Track.Source.ScreenShareAudio
          if (isStreamAudio && !watchedStreams.includes(p.identity)) return null
          const streamMuted = isStreamAudio && mutedStreams.includes(p.identity)
          const rawVolume = isStreamAudio
            ? (volumes['s:' + p.identity] ?? 100)
            : Math.min(200, ((volumes[p.identity] ?? 100) * master) / 100)
          return (
            <Sound
              key={pub.trackSid}
              context={roomAudioContext}
              enhancement={pub.source === Track.Source.Microphone ? activePrefs.enhancement : 'off'}
              track={pub.audioTrack as RemoteAudioTrack}
              muted={deafened || streamMuted}
              volume={(rawVolume * prefs.outputVolume) / 100}
              output={prefs.output}
              blocked={setProblem}
            />
          )
        }),
      )}
      <section className="vc-call" aria-label="Voice room">
        <div className="vc-head">
          <Volume2 size={19} />
          <strong title={topic || channelName}>{channelName}</strong>
          {connected && <span className="vc-help">{people.length} in voice</span>}
          {turn && !disconnected && (
            <span
              className="lucid-route"
              title={'Voice, camera and screen sharing via ' + turn.host + ' to the Iran media server'}
            >
              Media via {turn.host} → Iran
            </span>
          )}
          {topic && (
            <span className="vc-topic" title={topic}>
              {topic}
            </span>
          )}
          <span
            className={'vc-secure' + (security.phase === 'secure' && connected ? '' : ' wait')}
            title={secured.detail}
          >
            <Lock size={13} />
            {connected ? secured.label : 'Securing'}
          </span>
          <span
            className={'vc-status' + (connected ? '' : ' off')}
            title={connected && smartAudio?.enabled ? formatSmartAudioDetail(smartAudio) : undefined}
          >
            <Signal size={15} />
            {label}
          </span>
          {connected && smartAudio?.enabled && smartAudio.adapted && (
            <span
              className={'vc-smart-pill' + (smartAudio.health === 'critical' ? ' critical' : '')}
              title={formatSmartAudioDetail(smartAudio)}
            >
              <Activity size={13} />
              Smart · {smartAudio.targetKbps} kbps
            </span>
          )}
          {toggleMembers && (
            <button title="Toggle members" onClick={toggleMembers}>
              <Users />
            </button>
          )}
        </div>
        {connected && secured.alert && (
          <div role="status" className="vc-alert">
            <ShieldAlert size={16} />
            {secured.alert}
          </div>
        )}
        {problem && (
          <div role="alert" className="vc-alert">
            <CircleAlert size={16} />
            {problem}
            <button title="Dismiss" onClick={() => setProblem('')}>
              <X />
            </button>
          </div>
        )}
        {playBlocked && !deafened && room && (
          <div className="vc-alert">
            Voice playback paused.
            <button onClick={() => room.startAudio().catch((e) => setProblem(message(e)))}>
              Enable sound
            </button>
          </div>
        )}
        {disconnected || connecting ? (
          <div className="vc-center">
            <Headphones size={38} />
            {connecting ? 'Joining voice…' : 'Voice disconnected'}
            {disconnected && (
              <button disabled={rejoining} onClick={reconnect}>
                {rejoining ? 'Reconnecting…' : 'Reconnect'}
              </button>
            )}
          </div>
        ) : (
          <div
            className={'vc-stage' + (focused ? ' focus' : '')}
            style={{ '--vc-cols': cols } as React.CSSProperties}
          >
            {tiles.map((t) => {
              const media = t.person.getTrackPublication(
                t.screen ? Track.Source.ScreenShare : Track.Source.Camera,
              )
              const videoTrack = media && !media.isMuted && media.isEncrypted ? media.videoTrack : undefined
              const isLocal = t.person === local
              return (
                <Tile
                  key={t.id}
                  id={t.id}
                  person={t.person}
                  user={userById.get(t.person.identity)}
                  speaking={t.person.isSpeaking}
                  micOn={t.person.isMicrophoneEnabled}
                  videoTrack={videoTrack}
                  compact={focused && t.id !== focus}
                  screen={t.screen}
                  local={isLocal}
                  focused={focused && t.id === focus}
                  onPin={tiles.length > 1 ? handlePin : undefined}
                  volume={volumes[t.person.identity] ?? 100}
                  onVolume={onVolume}
                  joined={!t.screen || isLocal || watchedStreams.includes(t.person.identity)}
                  poppedOut={t.screen && popoutPerson?.identity === t.person.identity}
                  streamPaused={t.screen && !isLocal && pausedStreams.includes(t.person.identity)}
                  streamVolume={volumes['s:' + t.person.identity] ?? 100}
                  streamMuted={mutedStreams.includes(t.person.identity)}
                  onJoinStream={t.screen && !isLocal ? joinStream : undefined}
                  onLeaveStream={t.screen && !isLocal ? leaveStream : undefined}
                  onStopSharing={t.screen && isLocal ? toggleShare : undefined}
                  onStreamVolume={t.screen && !isLocal ? handleStreamVolume : undefined}
                  onToggleStreamMute={t.screen && !isLocal ? toggleStreamMute : undefined}
                  onPopout={t.screen ? openPopout : undefined}
                  onFocusPopout={focusPopout}
                  onReturnFromPopout={closePopout}
                  popoutState={popoutState}
                  selfId={selfId}
                  selfName={selfName}
                  audienceStore={t.screen ? audienceStoreRef.current! : undefined}
                  audiencePermissions={
                    t.screen ? audienceStoreRef.current!.getPermissions(t.person.identity) : undefined
                  }
                  audienceState={audienceState}
                  audienceCount={
                    t.screen ? audienceStoreRef.current!.getActiveItems(t.person.identity).length : 0
                  }
                  audienceTool={audienceTool}
                  audienceColor={audienceColor}
                  audienceWidth={audienceWidth}
                  audienceTextStyle={audienceTextStyle}
                  audienceTextSize={audienceTextSize}
                  onAudienceTool={setAudienceTool}
                  onAudienceColor={setAudienceColor}
                  onAudienceWidth={setAudienceWidth}
                  onAudienceTextStyle={setAudienceTextStyle}
                  onAudienceTextSize={setAudienceTextSize}
                  onSendAudiencePacket={sendAudiencePacket}
                  onUpdateHostPermissions={isLocal ? updateHostPermissions : undefined}
                  showDesktopOverlayToggle
                  isLive={!t.screen && (isLocal ? sharing : t.person.isScreenShareEnabled)}
                />
              )
            })}
          </div>
        )}
        {server && !disconnected && !connecting && (
          <RoomMusic
            server={server}
            channelId={channelId}
            player={player}
            me={me}
            users={users}
            clientId={spotifyClientId}
            output={soundboardOutput}
            volume={volumes.music ?? 60}
            onVolume={(value) => onVolume('music', value)}
            open={panel === 'music'}
            show={() => setPanel('music')}
            close={() => setPanel(null)}
          />
        )}
        <div className="vc-actions">
          {cameraState !== 'hidden' && (
            <button
              title={
                cameraState !== 'enabled'
                  ? featureMessage(cameraState, 'Camera video')
                  : camera
                    ? 'Turn camera off'
                    : 'Turn camera on'
              }
              className={camera ? 'on' : ''}
              disabled={cameraBusy || (!connected && !camera) || (!camera && cameraState !== 'enabled')}
              onClick={toggleCamera}
            >
              {cameraState === 'locked' && !camera ? (
                <LockKeyhole />
              ) : cameraState === 'disabled' && !camera ? (
                <Ban />
              ) : camera ? (
                <Camera />
              ) : (
                <CameraOff />
              )}
            </button>
          )}
          {musicButton && (
            <button
              title={musicButton.title}
              className={player ? 'on' : ''}
              disabled={!connected}
              onClick={() => setPanel('music')}
            >
              <ListMusic />
            </button>
          )}
          {screenShareState !== 'hidden' && (
            <button
              className={sharing ? 'off vc-share-stop' : 'share'}
              title={
                !sharing && screenShareState !== 'enabled'
                  ? featureMessage(screenShareState, 'Screen sharing')
                  : undefined
              }
              disabled={shareBusy || (!connected && !sharing) || (!sharing && screenShareState !== 'enabled')}
              onClick={toggleShare}
            >
              {!sharing && screenShareState === 'locked' ? (
                <LockKeyhole />
              ) : !sharing && screenShareState === 'disabled' ? (
                <Ban />
              ) : sharing ? (
                <ScreenShareOff />
              ) : (
                <MonitorUp />
              )}
              {sharing ? 'Stop sharing' : screenShareState === 'disabled' ? 'Unavailable' : 'Share screen'}
            </button>
          )}
          {sharing && audienceState !== 'hidden' && (
            <div className="vc-host-aud-wrap">
              <button
                ref={hostBarBtnRef}
                type="button"
                className={
                  'vc-host-aud-btn' +
                  (hostBarAudOpen || hostAnnotating ? ' active' : '') +
                  (!hostPerms.enabled ? ' paused' : '')
                }
                disabled={audienceState !== 'enabled'}
                title={
                  audienceState !== 'enabled'
                    ? featureMessage(audienceState, 'Audience Tools')
                    : hostPerms.enabled
                      ? 'Audience Tools (On) — click to manage mid-stream'
                      : 'Audience Tools (Off) — click to turn on'
                }
                aria-label="Audience Tools"
                aria-expanded={hostBarAudOpen}
                onClick={() => setHostBarAudOpen((v) => !v)}
              >
                <span className="vc-host-aud-circle" aria-hidden="true">
                  {audienceState === 'locked' ? (
                    <LockKeyhole size={14} />
                  ) : audienceState === 'disabled' ? (
                    <Ban size={14} />
                  ) : (
                    <PenTool size={14} />
                  )}
                </span>
                <span className={'vc-host-aud-dot' + (hostPerms.enabled ? ' on' : '')} aria-hidden="true" />
              </button>
            </div>
          )}
          <button className="end" title="Leave voice" onClick={handleLeaveClick}>
            <PhoneOff />
          </button>
        </div>
        {prefs.pushToTalk && (
          <div className={'vc-label' + (enabled && micActive ? ' on' : '')}>
            {muted || deafened
              ? 'Microphone muted'
              : pressed && micActive
                ? 'Speaking'
                : 'Hold ' + keyName(pushKey) + ' to talk'}
          </div>
        )}
        {panel === 'picker' && (
          <Picker values={prefs} serverStream={serverStream} close={() => setPanel(null)} share={share} />
        )}
        {panel === 'settings' && (
          <VoiceSettingsForm values={prefs} close={() => setPanel(null)} apply={configure} />
        )}
        {room && local?.identity && !disconnected && !connecting && (
          <Soundboard
            room={room}
            profileEntrance={userById.get(local.identity)?.entranceSound}
            output={soundboardOutput}
            open={panel === 'soundboard'}
            close={() => setPanel(null)}
            onError={setProblem}
          />
        )}
        {hostBarAudOpen &&
          audienceState === 'enabled' &&
          local?.identity &&
          hostPopPos &&
          createPortal(
            <div
              ref={hostPopRef}
              className="vc-host-aud-portal"
              style={
                {
                  position: 'fixed',
                  left: hostPopPos.left,
                  bottom: hostPopPos.bottom,
                  zIndex: 9999,
                  '--aud-pop-max-h': `${hostPopPos.maxHeight}px`,
                } as React.CSSProperties
              }
            >
              <HostAudiencePopover
                permissions={hostPerms}
                onChange={updateHostPermissions}
                onOpenPalette={() => {
                  setHostBarAudOpen(false)
                  setHostAnnotating((v) => !v)
                }}
                onClearAll={() => {
                  audienceStoreRef.current!.applyPacket({ t: 'c', h: local.identity }, selfId)
                  sendAudiencePacket({ t: 'c', h: local.identity })
                }}
                paletteOpen={hostAnnotating}
                activeCount={audienceStoreRef.current!.getActiveItems(local.identity).length}
                showOverlayOption
                onClose={() => setHostBarAudOpen(false)}
              />
            </div>,
            document.body,
          )}
        {popoutPerson && (
          <StreamPopout
            hostId={popoutPerson.identity}
            selfId={selfId}
            selfName={selfName}
            name={popoutName}
            local={popoutPerson === local}
            track={popoutVideo}
            streamPaused={popoutPerson !== local && pausedStreams.includes(popoutPerson.identity)}
            streamVolume={volumes['s:' + popoutPerson.identity] ?? 100}
            streamMuted={mutedStreams.includes(popoutPerson.identity)}
            onStreamVolume={(value) => onVolume('s:' + popoutPerson.identity, value)}
            onToggleStreamMute={() => toggleStreamMute(popoutPerson.identity)}
            onReturn={closePopout}
            onLeave={popoutPerson !== local ? () => leaveStream(popoutPerson) : undefined}
            onStopSharing={popoutPerson === local ? toggleShare : undefined}
            onError={setProblem}
            focusRef={popoutFocusRef}
            audienceStore={audienceStoreRef.current!}
            audiencePermissions={audienceStoreRef.current!.getPermissions(popoutPerson.identity)}
            audienceState={audienceState}
            audienceCount={audienceStoreRef.current!.getActiveItems(popoutPerson.identity).length}
            audienceTool={audienceTool}
            audienceColor={audienceColor}
            audienceWidth={audienceWidth}
            audienceTextStyle={audienceTextStyle}
            audienceTextSize={audienceTextSize}
            onAudienceTool={setAudienceTool}
            onAudienceColor={setAudienceColor}
            onAudienceWidth={setAudienceWidth}
            onAudienceTextStyle={setAudienceTextStyle}
            onAudienceTextSize={setAudienceTextSize}
            onSendAudiencePacket={sendAudiencePacket}
            onUpdateHostPermissions={popoutPerson === local ? updateHostPermissions : undefined}
            showDesktopOverlayToggle
            autoOpenAudience={popoutAutoAudience}
            openPaletteToken={popoutPaletteToken}
          />
        )}
      </section>
    </>
  )
})
