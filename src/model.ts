import type { FeatureMap, RoleBadgeInfo } from '../server/features.mjs'

export type Look = {
  bio?: string
  pronouns?: string
  accent?: string
  color?: string
  avatar?: string
  banner?: string
  background?: string
  effect?: string
  decoration?: string
  nameStyle?: string
  // Built-in animated banner artwork. An uploaded banner takes precedence.
  scene?: string
  entranceSound?: string
  displayName?: string
  status?: string
}
export type User = Look & {
  vip?: boolean
  role?: RoleBadgeInfo | null
  joined?: number
  id: number
  username: string
  displayName: string
  status: string
  game?: { name: string; since: number; total: number }
  // The song in this member's Spotify. `startedAt` is on the core's clock.
  listening?: Song & { startedAt: number }
  lastSeen?: number
  online: boolean
  voiceId: number | null
  streaming: boolean
  muted: boolean
  deafened: boolean
}
export type AddonId = 'music' | 'spotify'
export type ServerAddon = { id: AddonId; installedBy: number | null; installedAt: number }
export type Song = {
  id: string
  kind: 'track' | 'episode'
  title: string
  artist: string
  album: string
  cover: string
  duration: number
}
export type QueuedSong = {
  id: number
  trackId: number
  title: string
  artist: string
  duration: number
  userId: number
}
// `startedAt` is the core's clock at position 0. It is null while paused at `position`.
export type RoomPlayer = { startedAt: number | null; position: number } & (
  | { source: 'music'; current: QueuedSong; queue: QueuedSong[]; repeat: boolean }
  | { source: 'spotify'; leader: number; track: Song }
)
export type Role = 'owner' | 'admin' | 'member'
export type Channel = {
  id: number
  name: string
  type: 'text' | 'voice' | 'dm'
  topic?: string
  audioBitrate?: number
  usesServerBitrate?: boolean
  // What the whole voice room hears right now.
  player?: RoomPlayer
}
export type StreamQuality = {
  height: number
  fps: number
  mbps: number
  priority: 'motion' | 'detail'
}
export type MediaNode = { id: number; name: string; host?: string; online: boolean }
export type Server = {
  nodeId?: number
  protected?: boolean
  id: number
  name: string
  // Missing on cores without server pages.
  picture?: string
  bio?: string
  invite: string
  channels: Channel[]
  members: { userId: number; role: Role; look?: Look }[]
  boosts: number[]
  // Missing on servers older than 1.0.52.
  addons?: ServerAddon[]
  quality?: { audioBitrate: number; stream: StreamQuality | null }
}
export type SubscriptionInfo = { role: RoleBadgeInfo; starts: number; expires: number }
export type State = {
  // Spotify's public app ID, empty until the Lucid owner sets it. Missing without access to the add-on.
  spotifyClientId?: string
  // The running subscription and those after it. Missing on servers older than 1.0.50.
  subscriptions?: SubscriptionInfo[]
  nodes?: MediaNode[]
  features?: FeatureMap
  me: number
  ownerId: number
  canShare: boolean
  passUntil?: number
  passes: { userId: number; expires: number }[]
  users: User[]
  servers: Server[]
  dms: { userId: number; channelId: number; readOnly?: boolean }[]
  friends: number[]
  incoming: number[]
  outgoing: number[]
  // Users I blocked. Missing on servers older than 1.0.7.
  blocked?: number[]
}
export type Status = {
  muted: boolean
  deafened: boolean
  sharing: boolean
  connected: boolean
  phase?: 'connecting' | 'connected' | 'reconnecting' | 'failed'
}
export type Panel =
  | 'new'
  | 'join'
  | 'invite'
  | 'createChannel'
  | 'editChannel'
  | 'editServer'
  | 'profile'
  | 'friend'
  | 'user'
  | 'kick'
  | 'logout'
