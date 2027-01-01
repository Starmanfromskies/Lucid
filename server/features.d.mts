export type FeatureState = 'enabled' | 'locked' | 'disabled' | 'hidden'
export type BadgePlacement = 'hidden' | 'profile' | 'everywhere'
export type BadgeSize = 'compact' | 'standard' | 'prominent'
export type FeatureGroupId = 'profile' | 'stream' | 'audio' | 'chat' | 'app' | 'addons'

export type FeatureKey =
  | 'profile.avatar'
  | 'profile.animatedMedia'
  | 'profile.banner'
  | 'profile.background'
  | 'profile.scenes'
  | 'profile.colors'
  | 'profile.frames'
  | 'profile.effects'
  | 'profile.nameStyles'
  | 'profile.vipCosmetics'
  | 'profile.serverProfiles'
  | 'profile.bioAndPronouns'
  | 'stream.screenShare'
  | 'stream.hd1080'
  | 'stream.qhd1440'
  | 'stream.uhd4k'
  | 'stream.fps60'
  | 'stream.highBitrate'
  | 'stream.systemAudio'
  | 'stream.camera'
  | 'stream.cameraBackground'
  | 'stream.popout'
  | 'stream.audienceTools'
  | 'audio.highBitrate'
  | 'audio.noiseAi'
  | 'audio.noiseDfn3'
  | 'audio.listeningEnhancement'
  | 'audio.soundboard'
  | 'audio.customSounds'
  | 'audio.smartUpload'
  | 'chat.tenor'
  | 'chat.expressions'
  | 'chat.superReactions'
  | 'chat.largeFiles'
  | 'chat.seen'
  | 'app.themes'
  | 'app.customColors'
  | 'app.customIcon'
  | 'app.gameActivity'
  | 'app.serverPage'
  | 'app.boosts'
  | 'app.friendPasses'
  | 'app.diagnostics'
  | 'addons.musicBot'
  | 'addons.spotify'

export type FeatureMap = Record<FeatureKey, FeatureState>

export type FeatureGroupDefinition = {
  id: FeatureGroupId
  label: string
  description: string
}

export type FeatureDefinition = {
  key: FeatureKey
  group: FeatureGroupId
  label: string
  description: string
  defaultUserState: FeatureState
  /** Roles that start with this feature. Without it every role above User does. */
  defaultRoles?: readonly string[]
}

export type BadgeStyleDefinition = {
  id: string
  name: string
  emoji: string
  description: string
  primary: string
  secondary: string
  text: string
}

export type RoleBadgeInfo = {
  id: string
  name: string
  badgeStyle: string
  badgeEmoji: string
  badgeText: string
  badgePlacement: BadgePlacement
  badgeSize: BadgeSize
}

export type AppRole = RoleBadgeInfo & {
  description: string
  priority: number
  isDefault: boolean
  features: FeatureMap
  memberCount?: number
  updatedAt?: number
}

export declare const DEFAULT_ROLE_ID: 'user'
export declare const FOUNDER_ROLE_ID: 'founder'
export declare const VIP_ROLE_ID: 'vip'
export declare const FEATURE_STATES: readonly FeatureState[]
export declare const BADGE_PLACEMENTS: readonly BadgePlacement[]
export declare const BADGE_SIZES: readonly BadgeSize[]
export declare const FEATURE_GROUPS: readonly FeatureGroupDefinition[]
export declare const FEATURES: readonly FeatureDefinition[]
export declare const FEATURE_KEYS: readonly FeatureKey[]
export declare const FEATURE_MAP: Record<FeatureKey, FeatureDefinition>
export declare const BADGE_STYLES: readonly BadgeStyleDefinition[]
export declare const BADGE_STYLE_MAP: Record<string, BadgeStyleDefinition>
export declare const BADGE_EMOJIS: readonly string[]
export declare const DEFAULT_ROLES: readonly AppRole[]

export declare function normalizeFeatureState(value: unknown, fallback?: FeatureState): FeatureState
export declare function normalizeRoleFeatures(raw: unknown, roleId?: string): FeatureMap
export declare function resolveFeatures(
  roleFeatures?: Partial<Record<string, FeatureState>>,
  overrides?: Partial<Record<string, FeatureState>>,
  extraEnabled?: readonly FeatureKey[],
): FeatureMap
export declare function getFeatureState(
  features: Partial<Record<string, FeatureState>> | undefined,
  key: FeatureKey,
  fallback?: FeatureState,
): FeatureState
export declare function isFeatureEnabled(
  features: Partial<Record<string, FeatureState>> | undefined,
  key: FeatureKey,
  fallback?: FeatureState,
): boolean
export declare function featureMessage(state: FeatureState, label?: string): string
