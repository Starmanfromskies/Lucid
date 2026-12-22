export type NotificationKind = 'call' | 'invite' | 'mention' | 'message' | 'friend'

export type NotificationActionType = 'open' | 'answer' | 'decline' | 'join' | 'accept' | 'dismiss'

export type NotificationPayload = {
  id: string
  kind: NotificationKind
  title: string
  subtitle?: string
  body?: string
  badge?: string
  accent?: string
  avatarText?: string
  avatarColor?: string
  avatarImage?: string
  userId?: number
  channelId?: number
  serverId?: number
  messageId?: number
  persistent?: boolean
  durationMs?: number
  acceptLabel?: string
  declineLabel?: string
  createdAt: number
}

export type NotificationActionEvent = {
  id: string
  kind: NotificationKind
  action: NotificationActionType
  channelId?: number
  serverId?: number
  userId?: number
  messageId?: number
}

export type NotificationPrefs = {
  desktopPopups: boolean
  inAppToasts?: boolean
  mentionsOnly: boolean
  showPreview: boolean
}

export const defaultNotificationPrefs: NotificationPrefs = {
  desktopPopups: true,
  mentionsOnly: false,
  showPreview: true,
}

const PREFS_KEY = 'lucid:notifyPrefs'
const listeners = new Set<() => void>()

let cachedRaw: string | null | undefined
let cachedPrefs: NotificationPrefs = defaultNotificationPrefs

export function getNotificationPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw === cachedRaw) return cachedPrefs
    cachedRaw = raw
    if (!raw) {
      cachedPrefs = defaultNotificationPrefs
      return cachedPrefs
    }
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>
    cachedPrefs = {
      desktopPopups: typeof parsed.desktopPopups === 'boolean' ? parsed.desktopPopups : true,
      mentionsOnly: typeof parsed.mentionsOnly === 'boolean' ? parsed.mentionsOnly : false,
      showPreview: typeof parsed.showPreview === 'boolean' ? parsed.showPreview : true,
    }
    return cachedPrefs
  } catch {
    return defaultNotificationPrefs
  }
}

export function saveNotificationPrefs(patch: Partial<NotificationPrefs>): NotificationPrefs {
  const next = { ...getNotificationPrefs(), ...patch }
  cachedPrefs = next
  try {
    const raw = JSON.stringify(next)
    cachedRaw = raw
    localStorage.setItem(PREFS_KEY, raw)
  } catch {
    // Ignore storage errors in restricted environments
  }
  for (const fn of listeners) fn()
  window.dispatchEvent(new Event('lucid-alerts'))
  return next
}

export function subscribeNotificationPrefs(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export type MentionIdentity = {
  id: number
  username: string
  displayName?: string
}

export type MentionResult = {
  isMention: boolean
  isReply: boolean
  reason: 'direct-mention' | 'everyone' | 'reply' | null
}

/**
 * Detects whether a chat message mentions the signed-in user via @username,
 * @displayName, @everyone, @here, or by replying to one of their messages.
 */
export function detectMessageMention(
  text: string | undefined,
  me: MentionIdentity,
  replyToUserId?: number | null,
): MentionResult {
  const body = (text ?? '').trim()
  if (body) {
    // Extract every @token using the same Unicode character class as Chat.tsx richText.
    const tokens = new Set<string>()
    const re = /(?:^|[^\p{L}\p{N}_])@([\p{L}\p{N}_.-]+)/giu
    let match: RegExpExecArray | null
    while ((match = re.exec(body)) !== null) {
      tokens.add(match[1].toLowerCase())
    }

    const myUser = me.username.trim().toLowerCase()
    const myDisplay = me.displayName?.trim().toLowerCase()
    if (myUser && tokens.has(myUser)) {
      return { isMention: true, isReply: false, reason: 'direct-mention' }
    }
    if (myDisplay && myDisplay.length >= 2) {
      if (tokens.has(myDisplay)) {
        return { isMention: true, isReply: false, reason: 'direct-mention' }
      }
      // Also match multi-word display names written directly after @ (e.g. "@Kai Storm").
      if (/\s/.test(myDisplay)) {
        const displayRe = new RegExp(
          `(?:^|[^\\p{L}\\p{N}_])@${escapeRegex(myDisplay)}(?=$|[^\\p{L}\\p{N}_])`,
          'iu',
        )
        if (displayRe.test(body)) {
          return { isMention: true, isReply: false, reason: 'direct-mention' }
        }
      }
    }
    if (tokens.has('everyone') || tokens.has('here')) {
      return { isMention: true, isReply: false, reason: 'everyone' }
    }
  }

  if (replyToUserId != null && replyToUserId === me.id) {
    return { isMention: true, isReply: true, reason: 'reply' }
  }

  return { isMention: false, isReply: false, reason: null }
}

/**
 * Formats a clean single-line notification preview for a text or attachment message.
 */
export function formatMessagePreview(
  text: string | undefined,
  filename?: string | null,
  showPreview = true,
): string {
  if (!showPreview) {
    return filename ? 'Sent an attachment' : 'Sent a new message'
  }
  const clean = (text ?? '').replace(/\s+/g, ' ').trim()
  if (clean) {
    return clean.length > 130 ? clean.slice(0, 129).trimEnd() + '…' : clean
  }
  if (filename) {
    if (/^sticker-/i.test(filename)) return 'Sent a sticker'
    if (/^emoji-/i.test(filename)) return 'Sent an animated emoji'
    // GIFs are also stored as silent videos, with the same names gifMedia.ts recognizes.
    if (/\.gif$|^gif-.*\.(?:mp4|webm)$|^doc_\d{4}(?:-\d\d){2}_\d\d(?:-\d\d){2}\.mp4$/i.test(filename))
      return 'Sent a GIF'
    return 'Sent a file · ' + (filename.length > 48 ? filename.slice(0, 47) + '…' : filename)
  }
  return 'Sent a new message'
}

export function avatarColorFor(seed: string): string {
  const hue = Array.from(seed).reduce((a, b) => (a * 31 + b.charCodeAt(0)) % 360, 20)
  return `hsl(${hue} 44% 34%)`
}

export function avatarInitialFor(name: string): string {
  const trimmed = name.trim()
  return Array.from(trimmed)[0]?.toUpperCase() || '?'
}

/**
 * Merges a new notification into the active stack:
 * - Replaces any item with the same `id`
 * - Coalesces consecutive regular messages in the same channel so busy chats never flood the corner
 * - Keeps persistent call alerts anchored and limits total visible cards
 */
export function upsertNotification(
  list: NotificationPayload[],
  next: NotificationPayload,
  maxItems = 4,
): NotificationPayload[] {
  const filtered = list.filter((item) => {
    if (item.id === next.id) return false
    if (
      (next.kind === 'message' || next.kind === 'mention') &&
      (item.kind === 'message' || item.kind === 'mention') &&
      item.channelId != null &&
      item.channelId === next.channelId &&
      // Never overwrite an active mention with a regular non-mention message.
      !(item.kind === 'mention' && next.kind === 'message')
    ) {
      return false
    }
    return true
  })

  const combined = [...filtered, next]
  // Keep persistent calls and invites prioritized while capping total visible cards.
  if (combined.length <= maxItems) return combined

  const sticky = combined.filter((item) => item.persistent || item.kind === 'call')
  const rest = combined.filter((item) => !item.persistent && item.kind !== 'call')
  const keepRest = Math.max(0, maxItems - sticky.length)
  return [...rest.slice(-keepRest), ...sticky].slice(-maxItems)
}
