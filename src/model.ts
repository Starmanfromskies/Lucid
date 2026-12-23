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
  lastSeen?: number
  online: boolean
  voiceId: number | null
  streaming: boolean
  muted: boolean
  deafened: boolean
}
export type Role = 'owner' | 'admin' | 'member'
export type Channel = {
  id: number
  name: string
  type: 'text' | 'voice' | 'dm'
  topic?: string
  audioBitrate?: number
  usesServerBitrate?: boolean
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
  invite: string
  channels: Channel[]
  members: { userId: number; role: Role; look?: Look }[]
  boosts: number[]
  quality?: { audioBitrate: number; stream: StreamQuality | null }
}
export type SubscriptionInfo = { role: RoleBadgeInfo; starts: number; expires: number }
export type State = {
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
