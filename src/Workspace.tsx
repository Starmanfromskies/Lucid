import { Activity, useGames } from './activity'
import { Clearwave } from './Clearwave'
import { useLaunchReady } from './Launch'
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  AudioLines,
  Ban,
  Check,
  Copy,
  Crown,
  Gem,
  ChevronRight,
  Hash,
  Headphones,
  HeadphoneOff,
  LockKeyhole,
  Megaphone,
  MessageCircle,
  Mic,
  MicOff,
  MonitorUp,
  PanelLeft,
  PhoneOff,
  Plus,
  Settings,
  Shield,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import Chat from './Chat'
import Voice from './Voice'
import { Avatar, DisplayName } from './Avatar'
import Profile from './Profile'
import MemberMenu, { type MemberAnchor } from './MemberMenu'
import { ChannelMenu, SidebarGrip, useMix, type ChannelAnchor } from './ChannelMenu'
import { ChannelSettings } from './ChannelSettings'
import ServerSettings from './ServerSettings'
import SettingsPage, { type SettingsSection } from './Settings'
import { useAppearance } from './Appearance'
import { useLasting, usePresence } from './presence'
import { StatusLine, type StatusLineState } from './StatusLine'
import { Slot } from './Slot'
import { checkMobileWebNow, useLongPress, useMobileWeb } from './useMobileWeb'
import { currentWebEnv, forgetWatchedStreams, supportsScreenShare } from './webMedia'
import './dock.css'
import core from '../desktop/host.json'
import { api, ws } from './api'
import { setInCall } from './callState'
import { entranceSoundGain, playCue, stopSounds } from './sounds'
import { findBuiltinSound } from './soundLibrary'
import { playBuiltinSound } from './soundPlayer'
import { claimServerEntrance } from './entrances'
import type { Channel, Panel, Server, State, Status, User } from './model'
import { FeatureProvider } from './FeatureGate'
import { RoleBadge } from './RoleBadge'
import {
  avatarColorFor,
  avatarInitialFor,
  detectMessageMention,
  formatMessagePreview,
  getNotificationPrefs,
  type NotificationActionEvent,
  type NotificationPayload,
} from './notifications'
import { cachedPictureDataUrl } from './pictures'
import { featureMessage, getFeatureState, isFeatureEnabled } from '../server/features.mjs'
import {
  dismissAnnouncement,
  extractPortalGames,
  isAnnouncementActive,
  isPortalItemNew,
  parsePortalTimestamp,
  refreshPortal,
  usePortal,
  usePortalDismissalVersion,
} from './portal'
import { diagnostics } from './diagnostics'

// Servers older than 1.0.7 answer new actions with this message.
function friendlyError(e: unknown) {
  const text = e instanceof Error ? e.message : String(e)
  return text === 'Unknown action.'
    ? 'This Lucid server does not support that yet. It needs a server update.'
    : text
}
// Reconnect delays start near one second and double up to 30 seconds, with jitter
// so many clients do not reconnect at the same moment after an outage.
function backoff(attempt: number) {
  const base = Math.min(30000, 1000 * 2 ** attempt)
  return Math.round(Math.min(30000, base * (0.75 + Math.random() * 0.5)))
}

function usersForServer(state: State, server?: Server) {
  if (!server) return state.users
  const overrides = new Map(server.members.map((m) => [m.userId, m.look]))
  return state.users.map((user) => {
    const look = overrides.get(user.id)
    return look ? { ...user, ...look } : user
  })
}

const Person = memo(function Person({
  user,
  children,
  click,
  active,
  speaking,
  showWave,
  muted,
  sub,
  blocked,
}: {
  user: User
  children?: ReactNode
  click: (id: number) => void
  active?: boolean
  speaking?: boolean
  showWave?: boolean
  muted?: boolean
  sub?: string
  blocked?: boolean
}) {
  return (
    <button
      className={'person' + (active ? ' current' : '') + (blocked ? ' blocked' : '')}
      onClick={() => click(user.id)}
      data-member-id={user.id}
      aria-haspopup="dialog"
    >
      <span className="portrait">
        <Avatar user={user} speaking={speaking} />
        <i className={user.online ? 'online' : ''} />
      </span>
      <span className="details">
        <b className={showWave ? 'member-name' : undefined}>
          <DisplayName user={user} />
          {showWave && <Clearwave indicator speaking={speaking} muted={muted} />}
        </b>
        <small>
          {user.game || (!user.online && user.lastSeen) ? (
            <Activity user={user} />
          ) : (
            sub || user.status || (user.online ? 'Online' : 'Offline')
          )}
        </small>
      </span>
      {children}
    </button>
  )
})
function Badge({ n }: { n: number }) {
  return n ? <span className="badge">{n}</span> : null
}
const emptyStatus = { muted: true, deafened: false, sharing: false, connected: false }
const silentStatus = { ...emptyStatus, deafened: true }
function subscribeAlerts(onChange: () => void) {
  window.addEventListener('lucid-alerts', onChange)
  return () => window.removeEventListener('lucid-alerts', onChange)
}
export default function Workspace({ token, logout }: { token: string; logout: () => void }) {
  const [scope, setScope] = useState<'global' | 'server'>('global')
  const [editProfile, setEditProfile] = useState(false)
  const [profileServerId, setProfileServerId] = useState<number>()
  const [menu, setMenu] = useState<MemberAnchor>()
  const [channelMenu, showChannelMenu] = useState<ChannelAnchor>()
  const [invitation, inviteTo] = useState<{ channelId: number; userId: number; receivedAt: number }>()
  useEffect(() => {
    if (invitation) {
      const timer = setTimeout(() => inviteTo(undefined), 60000)
      return () => clearTimeout(timer)
    }
  }, [invitation])
  const previousVolume = useRef<Record<string, number>>({})
  const isMobileWeb = useMobileWeb()
  const canShareScreen = supportsScreenShare(currentWebEnv())
  // The member panel floats over the chat and starts closed. On mobile web, rooms also start closed.
  const [dockRoster, showDockRoster] = useState(false)
  const [roomsOpen, showRooms] = useState(() => !checkMobileWebNow())
  const toggleRooms = useCallback(() => {
    showRooms((open) => {
      const next = !open
      if (next && checkMobileWebNow()) showDockRoster(false)
      return next
    })
  }, [])
  useEffect(() => {
    if (isMobileWeb) {
      showRooms(false)
      showDockRoster(false)
    }
  }, [isMobileWeb])
  const [started, setStarted] = useState(false)
  const [state, setState] = useState<State>(),
    [error, fail] = useState(''),
    [online, wire] = useState(false)
  const appearance = useAppearance(state?.features)
  const [serverId, switchServer] = useState<number>(),
    [channelId, switchChannel] = useState<number>()
  const [panel, modal] = useState<Panel | null>(null),
    [person, inspect] = useState<number>()
  const [busy, work] = useState(false),
    [copied, mark] = useState(false),
    [formError, invalid] = useState('')
  const [pings, setPings] = useState<Record<number, number>>({})
  const [call, changeCall] = useState<{
      channel: Channel
      token: string
      outgoing: boolean
      url: string
      nodeId: number
      turn?: VoiceRelay
      retried: boolean
    }>(),
    [watch, focusCall] = useState(false)
  const micControl = useState(false)
  const speakerControl = useState(false)
  const [manualMute, setManualMute] = micControl
  const [deafened, setDeafened] = speakerControl
  const [voiceStatus, setStatus] = useState<Status>(emptyStatus),
    [pending, connecting] = useState(false)
  const updateVoiceStatus = useCallback((next: Status) => {
    setStatus((prev) =>
      prev.muted === next.muted &&
      prev.deafened === next.deafened &&
      prev.sharing === next.sharing &&
      prev.connected === next.connected &&
      prev.phase === next.phase
        ? prev
        : next,
    )
  }, [])
  const status = call ? voiceStatus : deafened ? silentStatus : emptyStatus
  const [ping, setPing] = useState<number | null>(null)
  const updatePing = useCallback((ms: number | null) => {
    setPing((prev) => (prev === ms ? prev : ms))
  }, [])
  const [entranceToast, setEntranceToast] = useState('')
  useEffect(() => {
    if (!entranceToast) return
    const timer = window.setTimeout(() => setEntranceToast(''), 3200)
    return () => window.clearTimeout(timer)
  }, [entranceToast])
  // Most joins and socket reconnects finish at once. The dock already shows them.
  const slowJoin = useLasting(pending, 600)
  const offline = useLasting(!online && started, 600)
  const [speakers, setSpeakers] = useState<string[]>([])
  const updateSpeakers = useCallback((ids: string[]) => {
    setSpeakers((prev) => (prev.length === ids.length && prev.every((id, i) => id === ids[i]) ? prev : ids))
  }, [])
  const rosterOpen = dockRoster
  const toggleRoster = useCallback(() => {
    showDockRoster((open) => {
      const next = !open
      if (next && checkMobileWebNow()) showRooms(false)
      return next
    })
  }, [])
  const openChatMobile = useCallback(() => setChatOpen(true), [])
  const closeChat = useCallback(() => setChatOpen(false), [])
  const [chatOpen, setChatOpen] = useState(() => localStorage.getItem('chatOpen') !== 'false')
  useEffect(() => localStorage.setItem('chatOpen', String(chatOpen)), [chatOpen])
  const stagePane = usePresence(!!call)
  const chatPane = usePresence(chatOpen)
  const roomsPane = usePresence(roomsOpen, 240)
  const rosterPane = usePresence(dockRoster, 220)
  // Each request remounts the settings page on the requested section.
  const [settings, setSettings] = useState<{ section: SettingsSection; n: number }>()
  // A second step inside the open panel: delete a channel or block a member.
  const [confirm, setConfirm] = useState<'deleteChannel' | 'block'>()
  const [editingId, setEditingId] = useState<number>()
  const [counts, unread] = useState<Record<number, number>>({}),
    [ignored, ignore] = useState<number[]>([])
  const socket = useRef<WebSocket | null>(null),
    seq = useRef(0),
    joinSeq = useRef(0)
  const me = state?.users.find((u) => u.id === state.me)
  const server = serverId === undefined ? state?.servers[0] : state?.servers.find((s) => s.id === serverId)
  const callServer = state?.servers.find((s) => s.channels.some((c) => c.id === call?.channel.id))
  const [volumes, mix] = useMix(me?.id)
  const volumeFor = useCallback(
    (identity: string, value: number) => {
      if (value > 0) previousVolume.current[identity] = value
      mix(identity, value)
    },
    [mix],
  )
  const menuChannel = server?.channels.find((c) => c.id === channelMenu?.id)
  const invitedServer = state?.servers.find((s) => s.channels.some((c) => c.id === invitation?.channelId))
  const invited = invitedServer?.channels.find((c) => c.id === invitation?.channelId)
  const edited = server?.channels.find((c) => c.id === editingId)
  const dms = useMemo<Channel[]>(
    () =>
      state?.dms.map((d) => ({
        id: d.channelId,
        name: state.users.find((u) => u.id === d.userId)?.displayName ?? 'Direct message',
        type: 'dm',
      })) || [],
    [state?.dms, state?.users],
  )
  // A deleted channel falls back to the first remaining text channel.
  const active = server
    ? server.channels.find((c) => c.id === channelId && c.type === 'text') ||
      server.channels.find((c) => c.type === 'text')
    : dms.find((d) => d.id === channelId)
  const activeDM = state?.dms.find((dm) => dm.channelId === active?.id)
  const liveChannel =
    call &&
    (state?.servers.flatMap((s) => s.channels).find((c) => c.id === call.channel.id) ??
      dms.find((d) => d.id === call.channel.id) ??
      call.channel)
  function isSpeaking(u: User) {
    return !!call && status.connected && speakers.includes(String(u.id)) && (u.id !== me?.id || !status.muted)
  }
  const localSpeaking = !!me && isSpeaking(me)
  function isMuted(u: User) {
    if (u.id === me?.id) return !!call && status.connected && (status.muted || status.deafened)
    return u.voiceId != null && (u.muted || u.deafened)
  }
  function openSettings(section: SettingsSection) {
    setMenu(undefined)
    modal(null)
    setConfirm(undefined)
    window.dispatchEvent(new Event('drift-close-expressions'))
    setSettings((old) => ({ section, n: (old?.n ?? 0) + 1 }))
  }
  function closeSettings() {
    setSettings(undefined)
  }
  // Voice preferences sync live, so the same page works in and out of a call.
  function audioSettings() {
    openSettings('voice')
  }
  useEffect(() => {
    window.drift.trayState({
      signedIn: !!me,
      online,
      connected: status.connected,
      manualMute,
      serverName: call ? (callServer?.name ?? 'Direct call') : (server?.name ?? ''),
      inCall: !!liveChannel,
      speaking: localSpeaking,
      channelName: liveChannel?.name ?? '',
      muted: manualMute || (status.connected && status.muted),
      deafened,
      sharing: status.sharing,
    })
  }, [
    me?.id,
    liveChannel?.id,
    liveChannel?.name,
    voiceStatus,
    localSpeaking,
    manualMute,
    deafened,
    online,
    callServer?.name,
    server?.name,
  ])
  useEffect(
    () => () => {
      window.drift.trayState({
        signedIn: false,
        inCall: false,
        speaking: false,
        channelName: '',
        muted: true,
        deafened: false,
        sharing: false,
      })
    },
    [],
  )
  useEffect(
    () =>
      window.drift.onTrayAction((event) => {
        if (event === 'settings') return audioSettings()
        if (event === 'deafen') return setDeafened((v) => !v)
        if (event === 'mute') {
          if (deafened) {
            setDeafened(false)
            setManualMute(false)
          } else setManualMute((v) => !v)
          return
        }
        if (!call) return
        if (event === 'leave') return leave()
        if (event === 'show-call') {
          modal(null)
          closeSettings()
          focusCall(true)
          return
        }
        if (event === 'stop-share') {
          if (status.sharing) window.dispatchEvent(new Event('voice-share'))
          return
        }
        window.dispatchEvent(new Event('voice-' + event))
      }),
    [call, status.sharing, deafened],
  )
  const channelNotifications = useRef<Map<number, Set<string>>>(new Map())
  const latest = useRef({ state, active, watch, call, status, volumes, chatOpen, settings, dms, invitation })
  latest.current = { state, active, watch, call, status, volumes, chatOpen, settings, dms, invitation }
  const sendDesktop = useCallback((payload: NotificationPayload, avatarId?: string, force = false) => {
    if (!force && (localStorage.silent === 'true' || !getNotificationPrefs().desktopPopups)) return
    if ((payload.kind === 'message' || payload.kind === 'mention') && payload.channelId != null) {
      let ids = channelNotifications.current.get(payload.channelId)
      if (!ids) {
        ids = new Set()
        channelNotifications.current.set(payload.channelId, ids)
      }
      ids.add(payload.id)
      if (ids.size > 12) {
        const oldest = ids.values().next().value
        if (oldest !== undefined) ids.delete(oldest)
      }
    }
    const item = force ? { ...payload, forceDesktop: true } : payload
    if (!avatarId) {
      window.drift.notify(item)
      return
    }
    void cachedPictureDataUrl(avatarId)
      .then((avatarImage) => window.drift.notify(avatarImage ? { ...item, avatarImage } : item))
      .catch(() => window.drift.notify(item))
  }, [])
  const send = useCallback((data: unknown) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(data))
  }, [])
  const sendTyping = useCallback((cid: number) => send({ type: 'typing', channelId: cid }), [send])
  const portal = usePortal()
  const portalDismissals = usePortalDismissalVersion()
  const portalGames = useMemo(() => extractPortalGames(portal), [portal?.games])
  const [expiredAnnouncements, expireAnnouncement] = useReducer((n: number) => n + 1, 0)
  const activeAnnouncement = useMemo(() => {
    void portalDismissals
    return portal?.announcements.find((item) => isAnnouncementActive(item))
  }, [portal?.announcements, portalDismissals, expiredAnnouncements])
  // Take an announcement down when it ends, also while the server is out of reach.
  const announcementEnds = parsePortalTimestamp(activeAnnouncement?.config?.expiresAt)
  useEffect(() => {
    const wait = announcementEnds - Date.now()
    if (!announcementEnds || wait > 2 ** 31 - 1) return
    const timer = window.setTimeout(expireAnnouncement, Math.max(0, wait) + 20)
    return () => clearTimeout(timer)
  }, [activeAnnouncement?.id, announcementEnds])
  useEffect(() => {
    void refreshPortal(true)
  }, [])
  useGames(me?.id, online, send, isFeatureEnabled(state?.features, 'app.gameActivity'), portalGames)
  const targets = JSON.stringify(state?.nodes ?? [])
  async function measure() {
    const nodes = latest.current.state?.nodes
    if (!nodes?.length || !window.drift.probeNodes) return
    const result = await window.drift.probeNodes()
    const sample: Record<number, number> = {}
    for (const node of nodes) {
      const ms = result[node.host ?? core.host]
      if (node.online && Number.isFinite(ms)) sample[node.id] = ms
    }
    setPings((prev) => {
      const keys = Object.keys(sample)
      if (
        keys.length === Object.keys(prev).length &&
        keys.every((k) => prev[Number(k)] === sample[Number(k)])
      )
        return prev
      return sample
    })
    send({ type: 'pings', pings: sample })
    return sample
  }
  useEffect(() => {
    if (!state?.nodes?.length) return
    void measure()
    const timer = setInterval(() => {
      if (document.documentElement.hasAttribute('data-art-paused') && !latest.current.call) return
      void measure()
    }, 30000)
    return () => clearInterval(timer)
  }, [targets])
  function presence() {
    const { call, status } = latest.current
    send({
      type: 'voice',
      channelId: status.connected && call ? call.channel.id : null,
      muted: status.muted,
      deafened: status.deafened,
      streaming: status.sharing,
    })
  }
  // Resolves with the fetched state, even when a newer refresh is already on its way.
  async function refresh(): Promise<State | undefined> {
    const stamp = ++seq.current
    try {
      const next = await api<State>('state')
      if (stamp === seq.current) {
        setState(next)
        fail('')
      }
      return next
    } catch (e) {
      if (stamp === seq.current) fail((e as Error).message)
    }
  }
  useEffect(() => {
    let stopped = false,
      timer = 0,
      attempt = 0,
      connectedBefore = false,
      current: WebSocket | null = null
    function start() {
      clearTimeout(timer)
      const s = new WebSocket(ws + '/ws')
      current = s
      socket.current = s
      s.onopen = () => {
        if (s === current) s.send(JSON.stringify({ type: 'auth', token, voiceActions: true }))
      }
      s.onmessage = (e) => {
        if (stopped || s !== current) return
        let event
        try {
          event = JSON.parse(e.data)
        } catch {
          return
        }
        if (event.type === 'ready') {
          if (attempt) void refresh()
          attempt = 0
          // A change made while this socket was down was not announced here.
          if (connectedBefore) void refreshPortal(true)
          connectedBefore = true
          wire(true)
          setStarted(true)
          presence()
          if (latest.current.state?.nodes) void measure()
        }
        if (event.type === 'inviteVoice') {
          const receivedAt = Date.now()
          inviteTo({ channelId: event.channelId, userId: event.userId, receivedAt })
          const cur = latest.current
          const inviter = cur.state?.users.find((u) => u.id === event.userId)
          const invSrv = cur.state?.servers.find((s) => s.channels.some((c) => c.id === event.channelId))
          const invCh = invSrv?.channels.find((c) => c.id === event.channelId)
          const inviterName = inviter?.displayName ?? 'A member'
          if (localStorage.silent !== 'true') {
            if (!cur.status.deafened) playCue('invite')
            sendDesktop(
              {
                id: 'invite:' + event.channelId + ':' + event.userId,
                kind: 'invite',
                badge: 'VOICE INVITE',
                title: inviterName,
                subtitle: invSrv && invCh ? invSrv.name + ' · ' + invCh.name : 'Voice channel',
                body: 'Invited you to join voice',
                avatarText: avatarInitialFor(inviterName),
                avatarColor: inviter?.color || avatarColorFor(String(event.userId)),
                userId: event.userId,
                channelId: event.channelId,
                serverId: invSrv?.id,
                durationMs: 18000,
                acceptLabel: 'Join voice',
                declineLabel: 'Decline',
                createdAt: Date.now(),
              },
              inviter?.avatar,
            )
          }
        }
        if (event.type === 'moveVoice') {
          const current = latest.current
          const group = current.state?.servers.find((s) =>
            s.channels.some((c) => c.id === event.from && c.type === 'voice'),
          )
          const destination = group?.channels.find((c) => c.id === event.channelId && c.type === 'voice')
          if (destination && current.status.connected && current.call?.channel.id === event.from) {
            switchServer(group!.id)
            void join(destination)
          }
        }
        if (event.type === 'disconnected') leave()
        if (
          event.type === 'moveCall' &&
          latest.current.call?.channel.id === event.channelId &&
          latest.current.call?.nodeId !== event.nodeId
        )
          reconnect()
        if (event.type === 'state') void refresh()
        if (event.type === 'portal') void refreshPortal(true)
        const { state, active, watch, status, volumes: mixVolumes } = latest.current
        // Older servers also announce members who come online or join. Only a voice room has a channel.
        if (
          event.type === 'entrance' &&
          Number.isSafeInteger(event.channelId) &&
          typeof event.soundId === 'string' &&
          event.userId !== state?.me &&
          !state?.blocked?.includes(event.userId)
        ) {
          const sound = findBuiltinSound(event.soundId)
          if (sound && claimServerEntrance(String(event.userId), sound.id) && !status.deafened) {
            const vol = entranceSoundGain(mixVolumes[String(event.userId)] ?? 100)
            if (vol > 0) {
              void playBuiltinSound(sound.id, vol).catch(() => {})
              const srv = state?.servers.find((s) => s.id === event.serverId)
              const memberLook = srv?.members.find((m) => m.userId === event.userId)?.look
              const who =
                memberLook?.displayName ||
                state?.users.find((u) => u.id === event.userId)?.displayName ||
                'A member'
              const place = srv?.channels.find((c) => c.id === event.channelId)?.name ?? srv?.name
              setEntranceToast(who + (place ? ' entered ' + place : ' entered') + ' · ' + sound.name)
            }
          }
        }
        if (event.type === 'messages' && event.action === 'send' && event.userId !== state?.me) {
          if (watch || !latest.current.chatOpen || event.channelId !== active?.id)
            unread((n) => ({ ...n, [event.channelId]: (n[event.channelId] || 0) + 1 }))
          if (
            state &&
            localStorage.silent !== 'true' &&
            localStorage.getItem('silent:' + state.me + ':' + event.channelId) !== 'true' &&
            !state.blocked?.includes(event.userId)
          ) {
            const cur = latest.current
            const dmInfo = state.dms.find((d) => d.channelId === event.channelId)
            const srvInfo = !dmInfo
              ? state.servers.find((srv) => srv.channels.some((ch) => ch.id === event.channelId))
              : undefined
            const chInfo = srvInfo?.channels.find((ch) => ch.id === event.channelId)
            const memberLook = srvInfo?.members.find((m) => m.userId === event.userId)?.look
            const rawSender = state.users.find((u) => u.id === event.userId)
            const sender = rawSender ? (memberLook ? { ...rawSender, ...memberLook } : rawSender) : undefined
            const senderName = sender?.displayName || 'Someone'
            const selfUser = state.users.find((u) => u.id === state.me)
            const notifyPrefs = getNotificationPrefs()

            const deliverMessageAlert = (
              textVal: string | undefined,
              fileVal: string | undefined,
              replyToUserId?: number | null,
            ) => {
              const mention = selfUser
                ? detectMessageMention(textVal, selfUser, replyToUserId)
                : { isMention: false, isReply: false, reason: null }
              const focusedSameChannel =
                document.hasFocus() &&
                !cur.watch &&
                cur.chatOpen &&
                !cur.settings &&
                cur.active?.id === event.channelId

              if (!cur.status.deafened && !focusedSameChannel) {
                playCue(mention.isMention ? 'mention' : 'message')
              }
              if (focusedSameChannel) return
              if (notifyPrefs.mentionsOnly && !dmInfo && !mention.isMention) return

              const kind = mention.isMention ? 'mention' : 'message'
              const badge = mention.isMention
                ? mention.isReply
                  ? 'REPLIED TO YOU'
                  : mention.reason === 'everyone'
                    ? 'EVERYONE'
                    : 'MENTIONED YOU'
                : dmInfo
                  ? 'DIRECT MESSAGE'
                  : 'NEW MESSAGE'
              const subtitle = dmInfo
                ? 'Direct message'
                : chInfo && srvInfo
                  ? '#' + chInfo.name + ' · ' + srvInfo.name
                  : chInfo
                    ? '#' + chInfo.name
                    : 'Message'
              const payload: NotificationPayload = {
                id: 'msg:' + event.channelId + ':' + (event.messageId ?? Date.now()),
                kind,
                badge,
                title: senderName,
                subtitle,
                body: formatMessagePreview(textVal, fileVal, notifyPrefs.showPreview),
                avatarText: avatarInitialFor(senderName),
                avatarColor: sender?.color || avatarColorFor(String(event.userId ?? senderName)),
                userId: event.userId,
                channelId: event.channelId,
                serverId: dmInfo ? 0 : srvInfo?.id,
                messageId: event.messageId,
                durationMs: mention.isMention ? 9000 : 6500,
                createdAt: Date.now(),
              }
              if (notifyPrefs.desktopPopups) sendDesktop(payload, sender?.avatar)
            }

            if (typeof event.preview === 'string' || typeof event.filename === 'string') {
              deliverMessageAlert(event.preview, event.filename, event.replyToUserId)
            } else if (event.messageId) {
              // Backwards-compatible fallback for servers that do not yet include preview metadata in WS events.
              void api<{
                messages: {
                  id: number
                  userId: number
                  text?: string
                  replyTo?: number | null
                  file?: { name?: string } | null
                }[]
              }>('messages', {
                channelId: event.channelId,
                after: Math.max(0, event.messageId - 1),
              })
                .then(({ messages }) => {
                  const found = messages.find((m) => m.id === event.messageId) ?? messages.at(-1)
                  const parent = found?.replyTo ? messages.find((m) => m.id === found.replyTo) : undefined
                  deliverMessageAlert(found?.text, found?.file?.name, parent?.userId)
                })
                .catch(() => deliverMessageAlert(undefined, undefined, undefined))
            } else {
              deliverMessageAlert(undefined, undefined, undefined)
            }
          }
        }
        window.dispatchEvent(new CustomEvent('drift-event', { detail: event }))
      }
      s.onclose = (e) => {
        if (stopped || s !== current) return
        setStarted(true)
        wire(false)
        if (e.code === 4001) logout()
        else {
          if (attempt === 1) void window.drift.route?.(true).catch(() => {})
          timer = window.setTimeout(start, backoff(attempt))
          attempt = Math.min(attempt + 1, 6)
        }
      }
    }
    // Back online: retry now instead of waiting out the backoff.
    let hiddenAt = 0
    function online() {
      if (stopped || current?.readyState === WebSocket.OPEN) return
      const stale = current
      current = null
      stale?.close()
      wire(false)
      attempt = 0
      start()
    }
    function onVisibility() {
      if (document.hidden) {
        hiddenAt = Date.now()
        return
      }
      if (stopped) return
      if (current?.readyState !== WebSocket.OPEN) online()
      else if (hiddenAt && Date.now() - hiddenAt > 10_000) void refresh()
      hiddenAt = 0
    }
    function onPageShow() {
      if (stopped) return
      if (current?.readyState !== WebSocket.OPEN) online()
      else void refresh()
    }
    void refresh()
    start()
    const stopLaunchRetry = window.drift.onLaunchRetry?.(() => {
      void refresh()
    })
    window.addEventListener('online', online)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      stopped = true
      clearTimeout(timer)
      stopLaunchRetry?.()
      window.removeEventListener('online', online)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pageshow', onPageShow)
      current?.close()
      seq.current++
    }
  }, [token])
  useEffect(() => {
    presence()
  }, [status, call])
  // The title bar and settings page read this, for example before an update restart.
  const connected = !!call && status.connected
  // The room whose call has been live. A reconnect keeps it; leaving or changing rooms clears it.
  const liveCall = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!call) liveCall.current = undefined
    else if (connected) liveCall.current = call.channel.id
    else if (liveCall.current !== call.channel.id) liveCall.current = undefined
  }, [call, connected])
  useEffect(() => setInCall(connected), [connected])
  useEffect(() => () => setInCall(false), [])
  useEffect(() => stopSounds, [])
  const previousState = useRef<State | undefined>(undefined)
  useEffect(() => {
    const before = previousState.current
    previousState.current = online ? state : undefined
    if (!state || !before || !online || status.deafened || localStorage.silent === 'true') return
    const newRequests = state.incoming.filter(
      (id) => !before.incoming.includes(id) && !state.blocked?.includes(id),
    )
    if (newRequests.length) {
      playCue('friend')
      const notifyPrefs = getNotificationPrefs()
      for (const uid of newRequests) {
        const sender = state.users.find((u) => u.id === uid)
        const senderName = sender?.displayName || 'Someone'
        const payload: NotificationPayload = {
          id: 'friend:' + uid,
          kind: 'friend',
          badge: 'FRIEND REQUEST',
          title: senderName,
          subtitle: sender ? '@' + sender.username : undefined,
          body: 'Sent you a friend request',
          avatarText: avatarInitialFor(senderName),
          avatarColor: sender?.color || avatarColorFor(String(uid)),
          userId: uid,
          durationMs: 12000,
          acceptLabel: 'Accept',
          declineLabel: 'Decline',
          createdAt: Date.now(),
        }
        if (notifyPrefs.desktopPopups) sendDesktop(payload, sender?.avatar)
      }
      return
    }
    const current = state.servers.find((s) => s.id === server?.id)
    const previous = before.servers.find((s) => s.id === current?.id)
    if (!current || !previous) return
    const existing = new Set(previous.members.map((m) => m.userId))
    if (current.members.some((m) => !existing.has(m.userId) && !state.blocked?.includes(m.userId)))
      playCue('member')
  }, [state, online, status.deafened, server?.id])
  const incoming = dms.find(
    (d) =>
      d.id !== call?.channel.id &&
      !state?.dms.find((dm) => dm.channelId === d.id)?.readOnly &&
      !ignored.includes(d.id) &&
      !state?.blocked?.includes(state.dms.find((m) => m.channelId === d.id)?.userId ?? 0) &&
      state?.users.some((u) => u.id !== state.me && u.voiceId === d.id),
  )
  const audible = useSyncExternalStore(
    subscribeAlerts,
    () =>
      localStorage.silent !== 'true' &&
      localStorage.getItem('silent:' + state?.me + ':' + incoming?.id) !== 'true',
  )
  const alert = incoming && online && audible ? incoming : undefined
  const ringingCallerId = incoming ? state?.dms.find((m) => m.channelId === incoming.id)?.userId : undefined
  const ringingCaller =
    ringingCallerId != null ? state?.users.find((u) => u.id === ringingCallerId) : undefined
  const callNotification = useMemo<NotificationPayload | null>(() => {
    if (!incoming) return null
    return {
      id: 'call:' + incoming.id,
      kind: 'call',
      badge: 'INCOMING CALL',
      title: incoming.name,
      subtitle: 'Direct voice call',
      body: 'is calling you…',
      avatarText: avatarInitialFor(incoming.name),
      avatarColor: ringingCaller?.color || avatarColorFor(String(ringingCallerId ?? incoming.id)),
      userId: ringingCallerId,
      channelId: incoming.id,
      persistent: true,
      acceptLabel: 'Answer',
      declineLabel: 'Decline',
      createdAt: 0,
    }
  }, [incoming?.id, incoming?.name, ringingCaller?.color, ringingCallerId])
  const inviteNotification = useMemo<NotificationPayload | null>(() => {
    if (!invitation || !invited || !invitedServer || !state) return null
    const inviter = state.users.find((u) => u.id === invitation.userId)
    const inviterName = inviter?.displayName ?? 'A member'
    return {
      id: 'invite:' + invited.id + ':' + invitation.userId,
      kind: 'invite',
      badge: 'VOICE INVITE',
      title: inviterName,
      subtitle: invitedServer.name + ' · ' + invited.name,
      body: 'Invited you to join voice',
      avatarText: avatarInitialFor(inviterName),
      avatarColor: inviter?.color || avatarColorFor(String(invitation.userId)),
      userId: invitation.userId,
      channelId: invited.id,
      serverId: invitedServer.id,
      durationMs: 18000,
      acceptLabel: 'Join voice',
      declineLabel: 'Decline',
      createdAt: invitation.receivedAt,
    }
  }, [
    invitation?.channelId,
    invitation?.userId,
    invitation?.receivedAt,
    invited?.id,
    invited?.name,
    invitedServer?.id,
    invitedServer?.name,
    state,
  ])
  useEffect(() => {
    if (!alert || !callNotification) return
    sendDesktop({ ...callNotification, createdAt: Date.now() }, ringingCaller?.avatar)
    return () => {
      window.drift.dismissNotification?.(callNotification.id)
    }
  }, [alert?.id, callNotification, ringingCaller?.avatar, sendDesktop])
  useEffect(() => {
    if (!inviteNotification) return
    return () => {
      window.drift.dismissNotification?.(inviteNotification.id)
    }
  }, [inviteNotification?.id])
  useEffect(() => {
    if (alert && !status.deafened) return playCue('incoming', connected ? 'once' : 'ring')
  }, [alert?.id, connected, status.deafened])
  useEffect(() => {
    const id = active?.id
    if (id && !watch && chatOpen) {
      unread((old) => (old[id] ? { ...old, [id]: 0 } : old))
      const ids = channelNotifications.current.get(id)
      if (ids?.size) {
        for (const nid of ids) window.drift.dismissNotification?.(nid)
        channelNotifications.current.delete(id)
      }
    }
  }, [active?.id, watch, chatOpen])
  useEffect(() => {
    if (!state) return
    if (
      call &&
      !state.servers.some((s) => s.channels.some((c) => c.id === call.channel.id)) &&
      !state.dms.some(
        (d) => d.channelId === call.channel.id && !d.readOnly && !state.blocked?.includes(d.userId),
      )
    )
      leave()
    ignore((ids) => ids.filter((id) => state.users.some((u) => u.voiceId === id && u.id !== state.me)))
  }, [state])
  // Panels whose server or channel disappeared (deleted, left or removed) close themselves.
  const orphan =
    (panel === 'editChannel' && !edited) ||
    (panel === 'editServer' && server?.id !== editingId) ||
    ((panel === 'invite' || panel === 'createChannel' || panel === 'kick') && !server)
  useEffect(() => {
    if (orphan && !busy) modal(null)
  }, [orphan, busy])
  useEffect(() => setConfirm(undefined), [panel, person])
  // Open <dialog> elements, the member menu and the settings page handle their own Escape.
  // Otherwise Escape leaves a confirmation step first, then closes the open panel.
  const settingsOpen = !!settings
  useEffect(() => {
    function esc(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented || settingsOpen || busy) return
      if (document.querySelector('dialog[open]')) return
      if (confirm) setConfirm(undefined)
      else modal(null)
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [busy, settingsOpen, confirm])
  useEffect(() => {
    function show(event: Event) {
      const uid = (event as CustomEvent<number>).detail
      if (!state?.users.some((u) => u.id === uid)) return
      open(state.me === uid ? 'profile' : 'user', uid)
    }
    window.addEventListener('drift-profile', show)
    return () => window.removeEventListener('drift-profile', show)
  }, [state, server?.id, watch, callServer?.id])
  function leave() {
    const { status, call } = latest.current
    if (status.connected && !status.deafened) playCue('leave')
    setMenu(undefined)
    if (call?.channel.type === 'dm') ignore((ids) => [...ids, call.channel.id])
    forgetWatchedStreams()
    joinSeq.current++
    changeCall(undefined)
    setSpeakers([])
    setStatus(emptyStatus)
    focusCall(false)
    connecting(false)
  }
  // Joining the live channel again only focuses it while connected. A dropped call, or an
  // explicit reconnect, fetches a fresh token; the new token remounts Voice.
  async function join(channel: Channel, reconnect = false, alternate = false) {
    const n = ++joinSeq.current
    const { call, status } = latest.current
    const same = call?.channel.id === channel.id
    if (same && status.connected && !reconnect) {
      connecting(false)
      focusCall(true)
      return
    }
    connecting(true)
    try {
      const sample = await measure()
      if (n !== joinSeq.current) return
      const avoid =
        alternate && call?.turn
          ? latest.current.state?.nodes?.find((x) => x.host === call.turn?.host)?.id
          : undefined
      const {
        token,
        host,
        nodeId = 0,
        turn,
      } = await api('voice', { channelId: channel.id, pings: sample, smart: true, alternate, avoid })
      if (
        turn &&
        (!latest.current.state?.nodes?.some((x) => x.host === turn.host) ||
          !Number.isInteger(turn.port) ||
          turn.port < 18000 ||
          turn.port >= 30000)
      )
        throw Error('Refresh the server list to use this voice route.')
      const url = host ? ((await window.drift.mediaUrl?.(host)) ?? 'wss://' + host) : ws
      if (n !== joinSeq.current) return
      setStatus(emptyStatus)
      setSpeakers([])

      const outgoing =
        channel.type === 'dm' &&
        !reconnect &&
        !same &&
        !latest.current.state?.users.some(
          (u) => u.id !== latest.current.state?.me && u.voiceId === channel.id,
        )
      changeCall({
        channel,
        token,
        outgoing: alternate ? !!call?.outgoing : outgoing,
        url,
        nodeId,
        turn,
        retried: alternate,
      })
      if (!reconnect) {
        focusCall(true)
        if (checkMobileWebNow()) {
          setChatOpen(false)
          showRooms(false)
          showDockRoster(false)
        }
      }
      fail('')
    } catch (e) {
      if (n === joinSeq.current) {
        fail(friendlyError(e))
        if (!status.deafened) playCue('lost')
      }
    } finally {
      if (n === joinSeq.current) connecting(false)
    }
  }
  function reconnect() {
    const { call, state } = latest.current
    if (!call) return
    const fresh = state?.servers.flatMap((s) => s.channels).find((c) => c.id === call.channel.id)
    void join(fresh ?? call.channel, true)
  }
  function navigate(sid: number, cid?: number) {
    setMenu(undefined)
    switchServer(sid)
    switchChannel(cid)
    if (cid !== undefined || sid === 0) setChatOpen(true)
    if (checkMobileWebNow()) {
      showRooms(false)
      showDockRoster(false)
    }
    joinSeq.current++
    connecting(false)
    focusCall(false)
  }
  function open(p: Panel, uid?: number, room: Server | null | undefined = watch ? callServer : server) {
    setMenu(undefined)
    closeSettings()
    setConfirm(undefined)
    if (p === 'profile' || p === 'user') {
      setEditProfile(false)
      setProfileServerId(room?.id)
      setScope(room?.members.some((m) => m.userId === (uid ?? me?.id) && m.look) ? 'server' : 'global')
    }
    inspect(uid)
    modal(p)
    invalid('')
    mark(false)
  }
  const serverUsers = useMemo(() => (state ? usersForServer(state, server) : []), [state, server])
  const callUsers = useMemo(() => (state ? usersForServer(state, callServer) : []), [state, callServer])
  const serverUserById = useMemo(() => new Map(serverUsers.map((u) => [u.id, u])), [serverUsers])
  const activeVoiceIds = useMemo(() => {
    const ids = new Set<number>()
    for (const u of serverUsers) if (u.voiceId != null) ids.add(u.voiceId)
    return ids
  }, [serverUsers])
  const actionsRef = useRef({ open, join, leave, reconnect, navigate })
  actionsRef.current = { open, join, leave, reconnect, navigate }
  const openInvite = useCallback(() => actionsRef.current.open('invite'), [])
  const callActiveChannel = useCallback(() => {
    const ch = latest.current.active
    if (ch) void actionsRef.current.join(ch)
  }, [])
  const handleLeave = useCallback(() => actionsRef.current.leave(), [])
  const handleReconnect = useCallback(() => actionsRef.current.reconnect(), [])
  const handleRouteFailure = useCallback(() => {
    const c = latest.current.call
    if (c) void actionsRef.current.join(c.channel, true, true)
  }, [])
  const openPerson = useCallback((uid: number) => {
    if (uid === latest.current.state?.me) actionsRef.current.open('profile')
    else actionsRef.current.open('user', uid)
  }, [])
  const openSelfProfile = useCallback(() => actionsRef.current.open('profile'), [])
  const handleNotificationAction = useCallback(
    (
      event: Pick<
        NotificationActionEvent,
        'id' | 'kind' | 'action' | 'channelId' | 'serverId' | 'userId' | 'messageId'
      >,
    ) => {
      window.drift.dismissNotification?.(event.id)
      if (event.channelId != null) channelNotifications.current.get(event.channelId)?.delete(event.id)
      const cur = latest.current
      if (event.kind === 'call') {
        if (event.action === 'answer' && event.channelId != null) {
          closeSettings()
          modal(null)
          const dm = cur.dms.find((d) => d.id === event.channelId)
          if (dm) void actionsRef.current.join(dm)
        } else if ((event.action === 'decline' || event.action === 'dismiss') && event.channelId != null) {
          const cid = event.channelId
          ignore((a) => (a.includes(cid) ? a : [...a, cid]))
        }
        return
      }
      if (event.kind === 'invite') {
        inviteTo(undefined)
        if (event.action === 'join' && event.channelId != null) {
          closeSettings()
          modal(null)
          const srv = cur.state?.servers.find(
            (s) =>
              (event.serverId == null || s.id === event.serverId) &&
              s.channels.some((c) => c.id === event.channelId),
          )
          const ch = srv?.channels.find((c) => c.id === event.channelId)
          if (srv && ch) {
            switchServer(srv.id)
            void actionsRef.current.join(ch)
          }
        }
        return
      }
      if (event.kind === 'friend' && event.userId != null) {
        const sender = cur.state?.users.find((u) => u.id === event.userId)
        if (event.action === 'accept' && sender) {
          void api('friend', { username: sender.username })
            .then(() => refresh())
            .catch(() => {})
        } else if (event.action === 'decline') {
          void api('unfriend', { userId: event.userId })
            .then(() => refresh())
            .catch(() => {})
        }
        return
      }
      if (event.action === 'open' && event.channelId != null) {
        closeSettings()
        modal(null)
        const isDm = cur.state?.dms.some((d) => d.channelId === event.channelId)
        if (isDm) {
          actionsRef.current.navigate(0, event.channelId)
        } else {
          const srvId =
            event.serverId ??
            cur.state?.servers.find((s) => s.channels.some((c) => c.id === event.channelId))?.id
          if (srvId != null) actionsRef.current.navigate(srvId, event.channelId)
        }
      }
    },
    [],
  )
  useEffect(() => window.drift.onNotificationAction?.(handleNotificationAction), [handleNotificationAction])
  useEffect(() => {
    const onTest = () => {
      const cur = latest.current
      const selfUser = cur.state?.users.find((u) => u.id === cur.state?.me)
      const name = selfUser?.displayName || 'Lucid'
      if (!cur.status.deafened) playCue('mention')
      const sample: NotificationPayload = {
        id: 'test:' + Date.now(),
        kind: 'mention',
        badge: 'MENTIONED YOU',
        title: name,
        subtitle: '#general · Lucid',
        body: `@${selfUser?.username || 'you'} This is how calls, invites and mentions appear in the bottom-right corner.`,
        avatarText: avatarInitialFor(name),
        avatarColor: selfUser?.color || avatarColorFor(name),
        userId: selfUser?.id,
        durationMs: 7000,
        createdAt: Date.now(),
      }
      sendDesktop(sample, selfUser?.avatar, true)
    }
    window.addEventListener('lucid-test-notification', onTest)
    return () => window.removeEventListener('lucid-test-notification', onTest)
  }, [sendDesktop])

  const openDMByUser = useCallback((uid: number) => {
    const dm = latest.current.state?.dms.find((d) => d.userId === uid)
    if (dm) actionsRef.current.navigate(0, dm.channelId)
  }, [])
  const openMenuAtRef = useRef<
    (target: Element, clientX: number, clientY: number, keyboard?: boolean) => boolean | undefined
  >(() => false)
  const workspaceLongPress = useLongPress(({ target, clientX, clientY }) => {
    if (!(target instanceof Element)) return
    if (target.closest('[data-message-id]')) return
    openMenuAtRef.current(target, clientX, clientY, false)
  }, isMobileWeb)
  const diagEnabled = isFeatureEnabled(state?.features, 'app.diagnostics')
  useEffect(() => {
    if (!state || !me) {
      window.drift.launchStage?.('state')
    } else if (active && chatOpen && !watch) {
      window.drift.launchStage?.('messages')
    }
  }, [!!state, !!me, !!active, chatOpen, watch])
  useEffect(() => {
    if (!state || !me || !diagEnabled) return
    const uploadPending = () => {
      void diagnostics.maybeAutoUpload('auto-error', true).catch(() => {})
    }
    uploadPending()
    window.addEventListener('lucid-diag-incident', uploadPending)
    return () => window.removeEventListener('lucid-diag-incident', uploadPending)
  }, [!!state, !!me, diagEnabled])
  useLaunchReady(!!error || (!!state && !me) || (!!me && (!active || watch || !chatOpen)))
  if (!state || !me)
    return (
      <div className="loading">
        {error || 'Connecting to Lucid…'}
        {error && (
          <>
            <button className="primary" onClick={refresh}>
              Retry
            </button>
            {window.drift.platform !== 'web' && window.drift.recoverLaunch && (
              <button onClick={() => void window.drift.recoverLaunch?.('clear-cache')}>Clear cache</button>
            )}
            <button onClick={logout}>Sign out</button>
          </>
        )}
      </div>
    )
  const st = { ...state, users: serverUsers },
    self = serverUserById.get(me.id) ?? st.users.find((u) => u.id === me.id)!
  const profileRoom = state.servers.find((s) => s.id === profileServerId)
  const subjectId = panel === 'profile' ? self.id : person
  const subject = state.users.find((u) => u.id === subjectId)
  const member = profileRoom?.members.find((m) => m.userId === subjectId)
  const profileScope = member ? scope : 'global'
  const view = subject && profileScope === 'server' ? { ...subject, ...member?.look } : subject
  const user = (id: number) => serverUserById.get(id)!
  // Dock layout: people in the current call, online members and the dock's mic and headphone state.
  const stageUsers = call ? st.users.filter((u) => u.voiceId === call.channel.id) : []
  if (call && !stageUsers.some((u) => u.id === self.id)) stageUsers.unshift(self)
  const onlineMembers = server ? server.members.map((m) => user(m.userId)).filter((u) => u?.online) : []
  const micOff = manualMute || deafened || (status.connected && status.muted)
  const deafOn = deafened || (status.connected && status.deafened)
  // A call that was live keeps its full edge while it reconnects, moves servers or fetches a new token.
  const lineState: StatusLineState = !call
    ? pending
      ? 'joining'
      : 'idle'
    : voiceStatus.phase === 'connected'
      ? 'connected'
      : voiceStatus.phase === 'failed' && !pending
        ? 'error'
        : voiceStatus.phase === 'reconnecting' || liveCall.current === call.channel.id
          ? 'interrupted'
          : 'joining'
  const role = (id: number) => server?.members.find((m) => m.userId === id)?.role
  const owner = role(self.id) === 'owner',
    manager = owner || role(self.id) === 'admin'
  const target = person ? user(person) : undefined
  const menuRoom = state.servers.find((s) => s.id === menu?.serverId)
  const selected = menu && state.users.find((u) => u.id === menu.uid)
  const menuMember = menuRoom?.members.find((m) => m.userId === selected?.id)

  const blocked = (id: number) => (st.blocked ? st.blocked.includes(id) : undefined)
  function openMenuAt(target: Element, clientX: number, clientY: number, keyboard = false) {
    // The settings page covers the workspace; member menus would open behind it.
    if (settings) return
    const button = target.closest<HTMLElement>('[data-channel-id]')
    if (button) {
      setMenu(undefined)
      const r = button.getBoundingClientRect()
      showChannelMenu({
        id: Number(button.dataset.channelId),
        row: button,
        x: clientX || r.left + 16,
        y: clientY || r.bottom,
      })
      return true
    }
    const row = target.closest<HTMLElement>('[data-member-id]')
    if (!row) return false
    const uid = Number(row.dataset.memberId)
    if (!st.users.some((u) => u.id === uid)) return false
    window.dispatchEvent(new Event('drift-close-expressions'))
    const rect = row.getBoundingClientRect()
    const source = row.closest('.vc-tile') ? callServer : server
    setMenu({
      uid,
      serverId: source?.id,
      row,
      x: keyboard ? rect.left + rect.width / 2 : clientX,
      y: keyboard ? rect.top + rect.height / 2 : clientY,
      keyboard,
    })
    return true
  }
  function showMenu(e: React.MouseEvent | React.KeyboardEvent) {
    const target = e.target as Element
    const keyboard = !('clientX' in e) || (e.clientX === 0 && e.clientY === 0)
    const handled = openMenuAt(
      target,
      'clientX' in e ? e.clientX : 0,
      'clientY' in e ? e.clientY : 0,
      keyboard,
    )
    if (handled) e.preventDefault()
  }
  openMenuAtRef.current = openMenuAt
  const sum = (list: Channel[]) => list.reduce((a, c) => a + (counts[c.id] || 0), 0)
  const panelTitle =
    panel &&
    {
      invite: 'Invite friends',
      new: 'Create a server',
      join: 'Join a server',
      profile: 'Your profile',
      friend: 'Add a friend',
      user: 'Profile',
      createChannel: 'Create a channel',
      editChannel: confirm === 'deleteChannel' ? 'Delete channel?' : 'Channel settings',
      editServer: 'Server settings',
      kick: 'Remove member?',
      logout: 'Sign out?',
    }[panel]
  async function action(name: string, fields: Record<string, unknown> = {}) {
    if (busy) return
    work(true)
    invalid('')
    try {
      if (name === 'logout') {
        try {
          await api('logout')
        } finally {
          logout()
        }
        return
      }
      const data = await api(name, fields)
      const next = (await refresh()) ?? state!
      if (name === 'leave' || name === 'deleteServer') {
        // Move to another server, or to friends when none is left. A call there has already ended.
        switchServer(next.servers.find((s) => s.id !== fields.serverId)?.id ?? 0)
        switchChannel(undefined)
      }
      if (name === 'deleteChannel' && fields.channelId === channelId) switchChannel(undefined)
      if (data.serverId) navigate(data.serverId)
      if (name === 'dm') navigate(0, data.channelId)
      if (name === 'createChannel' && fields.type === 'text' && server) navigate(server.id, data.channelId)
      setConfirm(undefined)
      modal(null)
    } catch (e) {
      if (panel) invalid(friendlyError(e))
      else fail(friendlyError(e))
    } finally {
      work(false)
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (confirm) return
    const form = Object.fromEntries(new FormData(e.currentTarget))
    if (panel === 'editChannel' && edited) {
      if (edited.type === 'text')
        localStorage.setItem('silent:' + self.id + ':' + edited.id, String(!!form.silentChannel))
      if (manager) {
        void action('editChannel', {
          channelId: edited.id,
          name: form.name,
          topic: form.topic,
          audioBitrate:
            edited.type === 'voice' &&
            Number(form.audioBitrate) !== (edited.usesServerBitrate ? 0 : edited.audioBitrate)
              ? Number(form.audioBitrate)
              : undefined,
        })
      } else modal(null)
      return
    }
    if (panel === 'invite') {
      if (server) void window.drift.copy(server.invite).then(() => mark(true))
      return
    }
    if (!panel || panel === 'user') return
    void action(panel === 'new' ? 'createServer' : panel, {
      ...form,
      serverId: server?.id,
      userId: target?.id,
    })
  }
  function personButton(uid: number) {
    if (uid === self.id) open('profile')
    else open('user', uid)
  }
  function friendList(ids: number[], label: string) {
    return (
      ids.length > 0 && (
        <section>
          <h4>
            {label} · {ids.length}
          </h4>
          {ids.map((id) => (
            <Person key={id} user={user(id)} click={openPerson} sub={'@' + user(id).username}>
              {st.incoming.includes(id) ? (
                'Review'
              ) : st.outgoing.includes(id) ? (
                'Pending'
              ) : (
                <MessageCircle size={18} />
              )}
            </Person>
          ))}
        </section>
      )
    )
  }
  const stageView = call && (
    <Voice
      micControl={micControl}
      speakerControl={speakerControl}
      key={call.token}
      master={volumes['c' + call.channel.id] ?? 100}
      toggleMembers={server ? toggleRoster : undefined}
      onOpenChat={isMobileWeb ? openChatMobile : undefined}
      volumes={volumes}
      onVolume={volumeFor}
      users={callUsers}
      url={call.url}
      turn={call.turn}
      onRouteFailure={call.retried ? undefined : handleRouteFailure}
      token={call.token}
      channelId={call.channel.id}
      channelName={liveChannel?.name ?? call.channel.name}
      outgoing={call.outgoing}
      topic={liveChannel?.topic}
      audioBitrate={liveChannel?.audioBitrate}
      serverStream={callServer?.quality?.stream}
      onSpeakers={updateSpeakers}
      onLeave={handleLeave}
      onStatus={updateVoiceStatus}
      onPing={updatePing}
      onReconnect={handleReconnect}
      hidden={isMobileWeb && chatOpen}
    />
  )
  const conversation = active ? (
    <Chat
      key={active.id}
      channel={active}
      blocked={activeDM && (blocked(activeDM.userId) ? 'self' : activeDM.readOnly ? 'other' : undefined)}
      users={st.users}
      me={self.id}
      peer={activeDM && st.users.find((user) => user.id === activeDM.userId)}
      canManage={manager}
      membersOpen={rosterOpen}
      onMembers={toggleRoster}
      onInvite={openInvite}
      onCall={callActiveChannel}
      onClose={isMobileWeb && !call ? undefined : closeChat}
      onTyping={sendTyping}
    />
  ) : (
    <main className="friends">
      <div className="sidehead">
        Friends
        <button className="primary" onClick={() => open('friend')}>
          <UserPlus size={16} />
          Add a friend
        </button>
        <button
          type="button"
          className="tool"
          title="Close"
          aria-label="Close friends"
          onClick={() => (isMobileWeb ? showRooms(true) : setChatOpen(false))}
        >
          <X />
        </button>
      </div>
      {friendList(st.incoming, 'Requests')}
      {friendList(st.friends, 'Friends')}
      {friendList(st.outgoing, 'Sent')}
      {!st.incoming.length && !st.friends.length && !st.outgoing.length && (
        <section>
          <h2>Find your friends</h2>
          <p>Add a friend by username or select a member in your server.</p>
        </section>
      )}
    </main>
  )
  const screenShareState = getFeatureState(state?.features, 'stream.screenShare')
  const friendPassState = getFeatureState(state?.features, 'app.friendPasses')
  return (
    <FeatureProvider features={state?.features}>
      <div
        className="workspace"
        data-layout="dock"
        onContextMenu={showMenu}
        onKeyDown={(e) => {
          if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) showMenu(e)
        }}
        {...workspaceLongPress}
      >
        <nav className="spaces" aria-label="Servers">
          <button
            type="button"
            className="tool spaces-rooms"
            title={roomsOpen ? 'Hide rooms' : 'Show rooms'}
            aria-label={roomsOpen ? 'Hide rooms' : 'Show rooms'}
            aria-pressed={roomsOpen}
            onClick={toggleRooms}
          >
            <PanelLeft />
          </button>
          <button
            type="button"
            className={'space' + (!server ? ' chosen' : '')}
            title="Friends and direct messages"
            onClick={() => navigate(0)}
          >
            <Users />
            <span>Friends</span>
            <Badge n={sum(dms) + st.incoming.length} />
          </button>
          {st.servers.map((s) => (
            <button
              type="button"
              key={s.id}
              className={'space' + (s === server ? ' chosen' : '') + (s.boosts?.length ? ' boosted' : '')}
              title={s.name}
              onClick={() => navigate(s.id)}
            >
              <i aria-hidden>
                {s.name
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join('')
                  .toUpperCase()}
              </i>
              <span>{s.name}</span>
              {s.channels.some((c) => activeVoiceIds.has(c.id)) && (
                <em className="space-live" title="People in voice" />
              )}
              <Badge n={sum(s.channels)} />
            </button>
          ))}
          <button
            type="button"
            className="space space-add"
            title="Create or join a server"
            aria-label="Create or join a server"
            onClick={() => open('new')}
          >
            <Plus />
          </button>
        </nav>
        {isMobileWeb && (roomsOpen || dockRoster) && (
          <div
            className="mobile-scrim"
            aria-hidden
            onClick={() => {
              showRooms(false)
              showDockRoster(false)
            }}
          />
        )}
        {roomsPane.mounted && (
          <aside className="sidebar" data-leaving={roomsPane.leaving || undefined}>
            <SidebarGrip />
            <div className="sidehead">
              <b title={server?.name} style={{ flex: 1 }}>
                {server?.name || 'Messages'}
              </b>
              {server && (
                <button
                  type="button"
                  className="tool"
                  title="Server settings"
                  aria-label="Server settings"
                  onClick={() => {
                    if (isMobileWeb) showRooms(false)
                    setEditingId(server.id)
                    open('editServer')
                  }}
                >
                  <Settings />
                </button>
              )}
              <button
                className="tool"
                title={server ? 'Invite friends' : 'Add a friend'}
                onClick={() => {
                  if (isMobileWeb) showRooms(false)
                  open(server ? 'invite' : 'friend')
                }}
              >
                <UserPlus />
              </button>
              {isMobileWeb && (
                <button
                  type="button"
                  className="tool mobile-drawer-close"
                  title="Close rooms"
                  aria-label="Close rooms"
                  onClick={() => showRooms(false)}
                >
                  <X />
                </button>
              )}
            </div>
            <div className="channels" key={server?.id ?? 0}>
              {server ? (
                <>
                  {(['text', 'voice'] as const).map((type) => (
                    <section key={type}>
                      <h4>
                        {type === 'text' ? 'Rooms' : 'Voice rooms'}{' '}
                        {manager && (
                          <button
                            className="tool"
                            title={'Create ' + type + ' channel'}
                            onClick={() => open('createChannel', type === 'text' ? 1 : 2)}
                          >
                            <Plus />
                          </button>
                        )}
                      </h4>
                      {server.channels
                        .filter((c) => c.type === type)
                        .map((c) => (
                          <div key={c.id}>
                            <div className="channel-row">
                              <button
                                className={
                                  'channel' +
                                  ((
                                    type === 'voice'
                                      ? call?.channel.id === c.id
                                      : chatOpen && active?.id === c.id
                                  )
                                    ? ' current'
                                    : '')
                                }
                                onClick={() => (type === 'voice' ? join(c) : navigate(server.id, c.id))}
                                data-channel-id={c.id}
                                aria-haspopup="dialog"
                                title={c.topic || c.name}
                              >
                                {type === 'voice' ? <Volume2 /> : <Hash />}
                                <span>{c.name}</span>
                                <Badge n={counts[c.id]} />
                              </button>
                            </div>
                            {type === 'voice' &&
                              st.users
                                .filter((u) => u.voiceId === c.id)
                                .map((u) => (
                                  <button
                                    key={u.id}
                                    className="speaker"
                                    data-member-id={u.id}
                                    aria-haspopup="dialog"
                                    onClick={() => join(c)}
                                    aria-label={isSpeaking(u) ? u.displayName + ' speaking' : u.displayName}
                                  >
                                    <Avatar
                                      user={u}
                                      size={22}
                                      speaking={call?.channel.id === c.id && isSpeaking(u)}
                                    />
                                    <DisplayName user={u} />
                                    <Clearwave
                                      indicator
                                      speaking={call?.channel.id === c.id && isSpeaking(u)}
                                      muted={isMuted(u)}
                                    />
                                    {u.streaming && <em>LIVE</em>}
                                    {call?.channel.id === c.id && volumes[u.id] === 0 && (
                                      <VolumeX aria-label="Muted for you" />
                                    )}
                                    {u.deafened && <HeadphoneOff />}
                                  </button>
                                ))}
                          </div>
                        ))}
                    </section>
                  ))}
                </>
              ) : (
                <>
                  <button
                    className={'channel' + (!active && !watch ? ' current' : '')}
                    onClick={() => navigate(0)}
                  >
                    <Users />
                    Friends
                    <Badge n={st.incoming.length} />
                  </button>
                  <h4>Direct messages</h4>
                  {st.dms.map((d) => (
                    <Person
                      user={user(d.userId)}
                      speaking={isSpeaking(user(d.userId))}
                      key={d.channelId}
                      click={openDMByUser}
                      active={active?.id === d.channelId && !watch}
                      sub={blocked(d.userId) ? 'Blocked' : undefined}
                      blocked={blocked(d.userId)}
                    >
                      {blocked(d.userId) ? (
                        <Ban size={15} className="blocked-mark" aria-label="Blocked" />
                      ) : (
                        <Badge n={counts[d.channelId]} />
                      )}
                    </Person>
                  ))}
                  {!dms.length && <p>Open a member’s profile to start a conversation.</p>}
                </>
              )}
            </div>
          </aside>
        )}
        <div className="body">
          {activeAnnouncement && (
            <div
              className="strip portal-announcement"
              data-tone={
                typeof activeAnnouncement.config?.tone === 'string'
                  ? activeAnnouncement.config.tone
                  : typeof activeAnnouncement.config?.level === 'string'
                    ? activeAnnouncement.config.level
                    : 'info'
              }
              role="status"
            >
              <div className="portal-announcement-main">
                <Megaphone size={15} aria-hidden />
                {isPortalItemNew(activeAnnouncement) && <span className="portal-new-badge">NEW</span>}
                <strong>{activeAnnouncement.label}</strong>
                {(() => {
                  const body =
                    typeof activeAnnouncement.config?.body === 'string'
                      ? activeAnnouncement.config.body
                      : typeof activeAnnouncement.config?.message === 'string'
                        ? activeAnnouncement.config.message
                        : typeof activeAnnouncement.config?.text === 'string'
                          ? activeAnnouncement.config.text
                          : ''
                  return body && body.trim() !== activeAnnouncement.label.trim() ? <span>{body}</span> : null
                })()}
              </div>
              <div className="portal-announcement-actions">
                {typeof activeAnnouncement.config?.linkUrl === 'string' &&
                  /^https:\/\//i.test(activeAnnouncement.config.linkUrl) && (
                    <button
                      type="button"
                      onClick={() => void window.drift.open(activeAnnouncement.config.linkUrl)}
                    >
                      {typeof activeAnnouncement.config?.linkLabel === 'string' &&
                      activeAnnouncement.config.linkLabel.trim()
                        ? activeAnnouncement.config.linkLabel.trim()
                        : 'Learn more'}
                    </button>
                  )}
                <button
                  type="button"
                  className="portal-announcement-dismiss"
                  aria-label="Dismiss announcement"
                  title="Dismiss"
                  onClick={() => dismissAnnouncement(activeAnnouncement.id)}
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}
          <Slot open={!!entranceToast} axis="y">
            <div className="strip entrance-strip" role="status">
              <AudioLines size={16} />
              {entranceToast}
            </div>
          </Slot>
          <Slot open={offline} axis="y">
            <div className="strip">Reconnecting…</div>
          </Slot>
          <Slot open={!!error} axis="y">
            <div className="strip">
              {error}
              <button
                onClick={() => {
                  fail('')
                  refresh()
                }}
              >
                Retry
              </button>
            </div>
          </Slot>
          <Slot open={slowJoin} axis="y">
            <div className="strip">Joining voice…</div>
          </Slot>
          <div className="ld-panes">
            {stagePane.mounted && (
              <section
                className="ld-pane ld-stage-pane"
                data-leaving={stagePane.leaving || undefined}
                data-mobile-hidden={isMobileWeb && chatOpen ? 'true' : undefined}
                aria-label="Call stage"
              >
                {call ? stageView : <div className="ld-ended">Call ended</div>}
              </section>
            )}
            {chatPane.mounted && (
              <section
                className="ld-pane ld-chat-pane"
                data-leaving={chatPane.leaving || undefined}
                aria-label="Conversation"
              >
                {conversation}
              </section>
            )}
            {!call && !chatOpen && (
              <div className="ld-home">
                <Clearwave size={64} />
                <h2>{server ? server.name : 'Friends'}</h2>
                <p>Open a room to chat, or join a voice room to start the stage.</p>
                <div className="ld-home-rooms">
                  {(active || !server) && (
                    <button type="button" className="ld-room-card" onClick={() => setChatOpen(true)}>
                      <i aria-hidden>{!server ? active ? <MessageCircle /> : <Users /> : <Hash />}</i>
                      <span>
                        <b>{active ? active.name : 'Friends'}</b>
                        <small>
                          {server
                            ? 'Continue the conversation'
                            : active
                              ? 'Direct message'
                              : 'Requests and friends'}
                        </small>
                      </span>
                      <ChevronRight className="ld-room-go" aria-hidden />
                    </button>
                  )}
                  {server?.channels
                    .filter((c) => c.type === 'voice')
                    .map((c) => {
                      const inside = st.users.filter((u) => u.voiceId === c.id)
                      return (
                        <button
                          type="button"
                          className="ld-room-card voice"
                          data-live={inside.length > 0 || undefined}
                          key={c.id}
                          onClick={() => join(c)}
                        >
                          <i aria-hidden>
                            <Volume2 />
                          </i>
                          <span>
                            <b>{c.name}</b>
                            <small>
                              {inside.length
                                ? inside.length + ' inside · join the stage'
                                : 'Empty · start the stage'}
                            </small>
                          </span>
                          {inside.length > 0 && (
                            <span className="ld-faces" aria-hidden>
                              {inside.slice(0, 3).map((u) => (
                                <Avatar key={u.id} user={u} size={22} />
                              ))}
                            </span>
                          )}
                        </button>
                      )
                    })}
                </div>
              </div>
            )}
          </div>
        </div>
        {server && rosterPane.mounted && (
          <aside className="roster" data-leaving={rosterPane.leaving || undefined}>
            <div className="sidehead">
              <span>Members · {server.members.length}</span>
              {isMobileWeb && (
                <button
                  type="button"
                  className="tool mobile-drawer-close"
                  title="Close members"
                  aria-label="Close members"
                  onClick={() => showDockRoster(false)}
                >
                  <X />
                </button>
              )}
            </div>
            {[true, false].map((flag) => {
              const users = server.members.map((m) => user(m.userId)).filter((u) => u.online === flag)
              return (
                users.length > 0 && (
                  <section key={String(flag)}>
                    <h4>
                      {flag ? 'Online' : 'Offline'} · {users.length}
                    </h4>
                    {users.map((u) => (
                      <Person
                        key={u.id}
                        user={u}
                        showWave
                        muted={isMuted(u)}
                        speaking={isSpeaking(u)}
                        click={openPerson}
                      >
                        <RoleBadge role={u.role} compact />
                        {server.boosts?.includes(u.id) && (
                          <Gem size={14} color="#f0aaff" aria-label="Server booster" />
                        )}
                        {role(u.id) === 'owner' ? (
                          <Crown color="#f9ce81" size={16} />
                        ) : role(u.id) === 'admin' ? (
                          <Shield size={16} />
                        ) : null}
                      </Person>
                    ))}
                  </section>
                )
              )
            })}
          </aside>
        )}
        <footer className="ld-dock" aria-label="Your status and call" data-line={lineState}>
          <StatusLine state={lineState} radius={isMobileWeb ? 20 : 22} />
          <Slot open={isMobileWeb && !!call} axis="y" className="ld-call-slot">
            <div className="ld-call-bar">
              <button
                type="button"
                className="ld-room"
                title={chatOpen ? 'Focus the call' : 'Show the chat'}
                onClick={() => setChatOpen(!chatOpen)}
              >
                <Clearwave indicator speaking={localSpeaking} muted={status.muted} />
                <span>{liveChannel?.name}</span>
                <small>
                  {status.connected && ping !== null ? ping + ' ms' : status.connected ? 'Live' : '…'}
                </small>
              </button>
              <button
                type="button"
                className="ld-view-switch"
                onClick={() => setChatOpen(!chatOpen)}
                aria-label={chatOpen ? 'Show call stage' : 'Show chat'}
              >
                {chatOpen ? (
                  <>
                    <Volume2 size={14} /> Stage
                  </>
                ) : (
                  <>
                    <MessageCircle size={14} /> Chat
                  </>
                )}
              </button>
            </div>
          </Slot>
          <div className="ld-self">
            <Person user={self} speaking={isSpeaking(self)} click={openSelfProfile} />
          </div>
          <div className="ld-center">
            <Slot open={!call} className="ld-idle-slot">
              <span className="ld-idle">Not in a voice room</span>
            </Slot>
            <Slot open={!!call && !isMobileWeb} className="ld-room-slot">
              {call && (
                <button
                  type="button"
                  className="ld-room"
                  title={chatOpen ? 'Focus the call' : 'Show the chat'}
                  onClick={() => setChatOpen(!chatOpen)}
                >
                  <Clearwave indicator speaking={localSpeaking} muted={status.muted} />
                  <span>{liveChannel?.name}</span>
                  <small
                    title={
                      (call.turn
                        ? 'Voice and streams relayed via ' + call.turn.host + ' → Iran'
                        : (state.nodes?.find((n) => n.id === call.nodeId)?.name ?? 'Voice server')) +
                      ' · Round-trip time'
                    }
                  >
                    {status.connected && ping !== null ? ping + ' ms' : '—'}
                  </small>
                </button>
              )}
            </Slot>
            <button
              type="button"
              className={'ld-key' + (micOff ? ' off' : '')}
              title="Toggle microphone"
              aria-label="Toggle microphone"
              aria-pressed={micOff}
              onClick={() => {
                if (call) return window.dispatchEvent(new Event('voice-mute'))
                if (deafened) {
                  setDeafened(false)
                  setManualMute(false)
                } else setManualMute((v) => !v)
              }}
            >
              {micOff ? <MicOff /> : <Mic />}
            </button>
            <button
              type="button"
              className={'ld-key' + (deafOn ? ' off' : '')}
              title="Toggle deafen"
              aria-label="Toggle deafen"
              aria-pressed={deafOn}
              onClick={() =>
                call ? window.dispatchEvent(new Event('voice-deafen')) : setDeafened((v) => !v)
              }
            >
              {deafOn ? <HeadphoneOff /> : <Headphones />}
            </button>
            <Slot open={!!call} className="ld-keys-slot">
              <>
                {canShareScreen && screenShareState !== 'hidden' && (
                  <button
                    type="button"
                    className={'ld-key' + (status.sharing ? ' on' : '')}
                    disabled={screenShareState !== 'enabled' && !status.sharing}
                    title={
                      screenShareState !== 'enabled'
                        ? featureMessage(screenShareState, 'Screen sharing')
                        : 'Screen sharing'
                    }
                    aria-label="Screen sharing"
                    onClick={() => {
                      focusCall(true)
                      window.dispatchEvent(new Event('voice-share'))
                    }}
                  >
                    {screenShareState === 'locked' ? (
                      <LockKeyhole />
                    ) : screenShareState === 'disabled' ? (
                      <Ban />
                    ) : (
                      <MonitorUp />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  className="ld-key leave"
                  title="Leave call"
                  aria-label="Leave call"
                  onClick={leave}
                >
                  <PhoneOff />
                </button>
              </>
            </Slot>
          </div>
          <div className="ld-right">
            {server && (
              <button
                type="button"
                className="ld-people"
                title="Members"
                aria-pressed={rosterOpen}
                onClick={toggleRoster}
              >
                <span className="ld-faces">
                  {onlineMembers.slice(0, 4).map((u) => (
                    <Avatar key={u.id} user={u} size={24} />
                  ))}
                </span>
                <span>{onlineMembers.length} online</span>
              </button>
            )}
            <button
              type="button"
              className="tool"
              title="Settings"
              aria-label="Settings"
              onClick={() => openSettings('account')}
            >
              <Settings />
            </button>
          </div>
        </footer>
        {channelMenu && menuChannel && server && (
          <ChannelMenu
            key={menuChannel.id}
            anchor={channelMenu}
            channel={menuChannel}
            server={server}
            me={self.id}
            users={st.users.filter((u) => !blocked(u.id))}
            master={volumes['c' + menuChannel.id] ?? 100}
            change={(n) => mix('c' + menuChannel.id, n)}
            close={() => showChannelMenu(undefined)}
            edit={() => {
              showChannelMenu(undefined)
              setEditingId(menuChannel.id)
              open('editChannel')
            }}
          />
        )}
        {menu && selected && (!menu.serverId || menuMember) && (
          <MemberMenu
            key={selected.id}
            anchor={menu}
            user={{ ...selected, ...menuMember?.look }}
            speaking={isSpeaking(selected)}
            state={st}
            role={menuMember?.role}
            canRemove={
              !!(
                server &&
                menuRoom === server &&
                manager &&
                menuMember &&
                menuMember.role !== 'owner' &&
                (owner || menuMember.role === 'member')
              )
            }
            blocked={blocked(selected.id)}
            volume={selected.id !== self.id ? (volumes[selected.id] ?? 100) : undefined}
            restore={previousVolume.current[selected.id] ?? 100}
            onVolume={(v) => volumeFor(String(selected.id), v)}
            close={() => setMenu(undefined)}
            onOpen={(p) => open(p, selected.id, menuRoom ?? null)}
            onAction={(name, fields) => {
              setMenu(undefined)
              void action(name, fields)
            }}
            audioSettings={audioSettings}
          />
        )}
        {settings && (
          <div
            className="settings-layer"
            onKeyDown={(e) => {
              // Keep Escape away from the call view and other listeners on window. That also skips the
              // page's own window listener, so apply its rule: close unless another layer is open.
              if (e.key !== 'Escape') return
              e.stopPropagation()
              if (e.defaultPrevented || document.querySelector('dialog[open], .backdrop, .update-confirm'))
                return
              e.preventDefault()
              closeSettings()
            }}
          >
            <SettingsPage
              key={settings.n}
              state={state}
              me={me}
              appearance={appearance}
              section={settings.section}
              onClose={closeSettings}
              onEditProfile={() => {
                open('profile')
                setScope('global')
                setEditProfile(true)
              }}
              onLogout={() => open('logout')}
              refresh={async () => {
                await refresh()
              }}
            />
          </div>
        )}
        {(panel === 'profile' || panel === 'user') && view && (
          <Profile
            key={view.id}
            user={view}
            own={view.id === self.id}
            startEditing={editProfile}
            serverName={member ? profileRoom?.name : undefined}
            hasOverride={!!member?.look}
            scope={profileScope}
            onScope={setScope}
            onClose={() => modal(null)}
            canGrant={st.ownerId === self.id && view.id !== self.id}
            onGrant={async (vip) => {
              await api('vip', { userId: view.id, vip })
              await refresh()
            }}
            onSave={async (look) => {
              await api('profile', {
                ...look,
                scope: profileScope,
                reset: look === null,
                serverId: profileScope === 'server' ? profileRoom?.id : undefined,
              })
              await refresh()
            }}
          >
            {panel === 'profile' ? (
              <>
                <button type="button" className="secondary" onClick={() => openSettings('account')}>
                  <Settings size={16} />
                  Settings
                </button>
                {st.passUntil && (
                  <small>VIP until {new Date(st.passUntil).toLocaleDateString('en-US')}</small>
                )}
                {st.canShare && friendPassState !== 'hidden' && (
                  <small className="pass-info">
                    {friendPassState === 'enabled'
                      ? `${3 - (st.passes?.length ?? 0)} of 3 VIP passes available. Open a friend's profile to share one for 14 days.`
                      : featureMessage(friendPassState, 'VIP friend passes')}
                  </small>
                )}
              </>
            ) : (
              target && (
                <>
                  {!blocked(target.id) && (
                    <button
                      type="button"
                      className="primary"
                      onClick={() => action('dm', { userId: target.id })}
                    >
                      Message
                    </button>
                  )}
                  {!blocked(target.id) &&
                    !(st.friends.includes(target.id) || st.outgoing.includes(target.id)) && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => action('friend', { username: target.username })}
                      >
                        {st.incoming.includes(target.id) ? 'Accept request' : 'Add friend'}
                      </button>
                    )}
                  {[...st.friends, ...st.outgoing, ...st.incoming].includes(target.id) && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => action('unfriend', { userId: target.id })}
                    >
                      {st.incoming.includes(target.id)
                        ? 'Decline'
                        : st.outgoing.includes(target.id)
                          ? 'Cancel request'
                          : 'Remove friend'}
                    </button>
                  )}
                  {profileRoom === server && owner && role(target.id) && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() =>
                        action('role', {
                          serverId: server!.id,
                          userId: target.id,
                          role: role(target.id) === 'admin' ? 'member' : 'admin',
                        })
                      }
                    >
                      {role(target.id) === 'admin' ? 'Remove admin role' : 'Make admin'}
                    </button>
                  )}
                  {profileRoom === server &&
                    manager &&
                    role(target.id) &&
                    (owner || role(target.id) === 'member') && (
                      <button
                        type="button"
                        className="secondary danger"
                        onClick={() => open('kick', target.id)}
                      >
                        Remove from server
                      </button>
                    )}

                  {st.canShare &&
                    friendPassState !== 'hidden' &&
                    (st.passes?.some((p) => p.userId === target.id) ||
                      (st.friends.includes(target.id) && !target.vip)) && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={!target.vip && friendPassState !== 'enabled'}
                        title={
                          !target.vip && friendPassState !== 'enabled'
                            ? featureMessage(friendPassState, 'VIP friend passes')
                            : undefined
                        }
                        onClick={() => action('pass', { userId: target.id, revoke: !!target.vip })}
                      >
                        {!target.vip && friendPassState === 'locked' ? (
                          <LockKeyhole size={15} />
                        ) : !target.vip && friendPassState === 'disabled' ? (
                          <Ban size={15} />
                        ) : (
                          <Gem size={15} />
                        )}
                        {target.vip
                          ? 'Reclaim pass'
                          : friendPassState === 'disabled'
                            ? 'Unavailable'
                            : 'Give 14-day VIP pass'}
                      </button>
                    )}
                  {blocked(target.id) === true && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => action('block', { userId: target.id, block: false })}
                    >
                      <Ban size={15} />
                      Unblock
                    </button>
                  )}
                  {blocked(target.id) === false &&
                    (confirm === 'block' ? (
                      <div className="block-confirm" role="group" aria-label={'Block ' + target.displayName}>
                        <p>
                          Block {target.displayName}? They can’t message you, call you or send you friend
                          requests, and any friendship between you ends.
                        </p>
                        <button
                          type="button"
                          className="secondary"
                          autoFocus
                          onClick={() => setConfirm(undefined)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="secondary danger"
                          onClick={() => action('block', { userId: target.id, block: true })}
                        >
                          <Ban size={15} />
                          Block
                        </button>
                      </div>
                    ) : (
                      <button type="button" className="secondary danger" onClick={() => setConfirm('block')}>
                        <Ban size={15} />
                        Block
                      </button>
                    ))}
                  {formError && <p role="alert">{formError}</p>}
                </>
              )
            )}
          </Profile>
        )}
        {panel === 'editServer' && server && server.id === editingId && (
          <ServerSettings
            key={server.id}
            server={server}
            manager={manager}
            owner={owner}
            me={self.id}
            users={st.users}
            nodes={state.nodes}
            pings={pings}
            refreshPings={() => void measure()}
            ping={status.connected && callServer?.id === server.id ? ping : null}
            busy={busy}
            error={formError}
            save={(fields) => void action('editServer', fields)}
            run={(name, fields) => void action(name, fields)}
            clearError={() => invalid('')}
            close={() => modal(null)}
          />
        )}
        {panel && panel !== 'profile' && panel !== 'user' && panel !== 'editServer' && (
          <div
            className="backdrop"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !busy) modal(null)
            }}
          >
            <form
              className={panel === 'editChannel' ? 'panel ch-editor' : 'panel'}
              role="dialog"
              aria-modal
              aria-label={panelTitle || ''}
              key={panel}
              onSubmit={submit}
            >
              <div className="panelhead">
                <h2>{panelTitle}</h2>
                <button type="button" className="tool" disabled={busy} onClick={() => modal(null)}>
                  <X />
                </button>
              </div>
              <fieldset disabled={busy}>
                {panel === 'invite' && server && (
                  <>
                    <p>
                      Share this code with friends you want in <b>{server.name}</b>. They can use it to join
                      this server.
                    </p>
                    <input readOnly value={server.invite} onClick={(e) => e.currentTarget.select()} />
                    <button className="primary">
                      {copied ? (
                        <>
                          <Check size={18} />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy size={18} />
                          Copy invite code
                        </>
                      )}
                    </button>
                  </>
                )}
                {panel === 'new' && (
                  <>
                    <label>
                      Server name
                      <input autoFocus name="name" required maxLength={48} placeholder="Friday night" />
                    </label>
                    <button className="primary">Create server</button>
                    <button type="button" className="secondary" onClick={() => open('join')}>
                      Join with an invite code
                    </button>
                  </>
                )}
                {panel === 'join' && (
                  <>
                    <label>
                      Invite code
                      <input name="invite" required autoFocus />
                    </label>
                    <button className="primary">Join server</button>
                  </>
                )}
                {panel === 'createChannel' && (
                  <>
                    <label>
                      Channel name
                      <input autoFocus name="name" required maxLength={48} />
                    </label>
                    <label>
                      Channel type
                      <select name="type" defaultValue={person === 2 ? 'voice' : 'text'}>
                        <option value="text">Text</option>
                        <option value="voice">Voice & video</option>
                      </select>
                    </label>
                    <button className="primary">Create channel</button>
                  </>
                )}
                {panel === 'editChannel' && edited && server && (
                  <ChannelSettings
                    edited={edited}
                    server={server}
                    me={self.id}
                    manager={manager}
                    busy={busy}
                    confirming={confirm === 'deleteChannel'}
                    confirmDelete={(value) => {
                      invalid('')
                      setConfirm(value ? 'deleteChannel' : undefined)
                    }}
                    remove={() => void action('deleteChannel', { channelId: edited.id })}
                    audioSettings={audioSettings}
                  />
                )}
                {panel === 'logout' && (
                  <>
                    <p>You’ll need your username and password to sign back in.</p>
                    <button className="primary">Sign out</button>
                  </>
                )}
                {panel === 'friend' && (
                  <>
                    <label>
                      Username
                      <input name="username" required autoFocus placeholder="Enter their username" />
                    </label>
                    <button className="primary">Send friend request</button>
                  </>
                )}
                {panel === 'kick' && (
                  <>
                    <p>
                      Remove {target?.displayName} from {server?.name}? The current invite will be replaced.
                    </p>
                    <button className="primary">Remove member</button>
                  </>
                )}
                {formError && <p role="alert">{formError}</p>}
              </fieldset>
            </form>
          </div>
        )}
      </div>
    </FeatureProvider>
  )
}
