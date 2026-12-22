export type PortalSection =
  | 'frame'
  | 'scene'
  | 'nameStyle'
  | 'effect'
  | 'profileTheme'
  | 'appTheme'
  | 'patchNote'
  | 'announcement'
  | 'cameraBackground'
  | 'expression'
  | 'game'

export type PortalPhrase = {
  id: string
  text: string
  weight: number
  sortOrder: number
  isNew?: boolean
}

export type PortalItem = {
  id: string
  section: PortalSection
  label: string
  group: string
  config: Record<string, any>
  assetId?: string
  assetUrl?: string
  vip?: boolean
  isNew?: boolean
  newUntil?: number
  sortOrder: number
  createdAt?: number
  updatedAt?: number
}

export type PortalManifest = {
  revision: number
  updatedAt: number
  launch: {
    mode: 'random' | 'sequential'
    intervalMs: number
    phrases: PortalPhrase[]
  }
  frames: PortalItem[]
  scenes: PortalItem[]
  nameStyles: PortalItem[]
  effects: PortalItem[]
  profileThemes: PortalItem[]
  appThemes: PortalItem[]
  patchNotes: PortalItem[]
  announcements: PortalItem[]
  cameraBackgrounds: PortalItem[]
  expressions: PortalItem[]
  games: PortalItem[]
}

export type PortalCollectionKey =
  | 'frames'
  | 'scenes'
  | 'nameStyles'
  | 'effects'
  | 'profileThemes'
  | 'appThemes'
  | 'patchNotes'
  | 'announcements'
  | 'cameraBackgrounds'
  | 'expressions'
  | 'games'

export const PORTAL_CACHE_KEY = 'lucid:portal'
export const PORTAL_DISMISSED_KEY = 'lucid:portal:dismissed'

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

const safeHexRe = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i

export function safePortalColor(value: unknown, fallback: string): string {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (safeHexRe.test(trimmed)) return trimmed
  }
  return fallback
}

export function safePortalNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

export function safePortalSpeed(value: unknown, fallback = 1): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(4, Math.max(0.25, n))
}

export function isSafePortalAssetUrl(url?: unknown): url is string {
  if (typeof url !== 'string') return false
  if (url.includes('..')) return false
  return /^\/portal\/asset\/[a-zA-Z0-9._-]+(?:\?[a-zA-Z0-9=&._-]+)?$/.test(url)
}

export function isPortalItemNew(
  item?: Pick<PortalItem, 'isNew' | 'newUntil'> | null,
  now = Date.now(),
): boolean {
  if (!item) return false
  if (item.isNew === false) return false
  if (typeof item.newUntil === 'number' && Number.isFinite(item.newUntil) && item.newUntil > 0) {
    if (now > item.newUntil) return false
    return item.isNew === true || item.isNew === undefined
  }
  return item.isNew === true
}

function normalizePhrase(raw: unknown, fallbackOrder: number): PortalPhrase | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const text = typeof r.text === 'string' ? r.text.trim() : ''
  if (!text) return null
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : 'phrase-' + fallbackOrder
  const weight = safePortalNumber(r.weight, 1, 100, 10)
  const sortOrder = safePortalNumber(r.sortOrder, -1_000_000, 1_000_000, fallbackOrder)
  return {
    id,
    text,
    weight,
    sortOrder,
    ...(typeof r.isNew === 'boolean' ? { isNew: r.isNew } : {}),
  }
}

function normalizeItem(raw: unknown, section: PortalSection, fallbackOrder: number): PortalItem | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = typeof r.id === 'string' ? r.id.trim() : ''
  if (!id) return null
  const label = typeof r.label === 'string' && r.label.trim() ? r.label.trim() : id
  const group = typeof r.group === 'string' && r.group.trim() ? r.group.trim() : 'Portal'
  const config =
    r.config && typeof r.config === 'object' && !Array.isArray(r.config)
      ? { ...(r.config as Record<string, any>) }
      : {}
  const assetId = typeof r.assetId === 'string' && r.assetId.trim() ? r.assetId.trim() : undefined
  const rawAssetUrl = typeof r.assetUrl === 'string' ? r.assetUrl.trim() : assetId ? '/portal/asset/' + assetId : ''
  const assetUrl = isSafePortalAssetUrl(rawAssetUrl) ? rawAssetUrl : undefined
  const sortOrder = safePortalNumber(r.sortOrder, -1_000_000, 1_000_000, fallbackOrder)
  const item: PortalItem = {
    id,
    section,
    label,
    group,
    config,
    sortOrder,
  }
  if (assetId) item.assetId = assetId
  if (assetUrl) item.assetUrl = assetUrl
  if (typeof r.vip === 'boolean') item.vip = r.vip
  if (typeof r.isNew === 'boolean') item.isNew = r.isNew
  if (typeof r.newUntil === 'number' && Number.isFinite(r.newUntil)) item.newUntil = r.newUntil
  if (typeof r.createdAt === 'number' && Number.isFinite(r.createdAt)) item.createdAt = r.createdAt
  if (typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt)) item.updatedAt = r.updatedAt
  return item
}

function normalizeList(raw: unknown, section: PortalSection): PortalItem[] {
  if (!Array.isArray(raw)) return []
  const items: PortalItem[] = []
  const seen = new Set<string>()
  for (let i = 0; i < raw.length; i++) {
    const item = normalizeItem(raw[i], section, i)
    if (!item || seen.has(item.id)) continue
    seen.add(item.id)
    items.push(item)
  }
  items.sort((a, b) => a.sortOrder - b.sortOrder)
  return items
}

export function normalizePortalManifest(raw: unknown): PortalManifest | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const launchRaw = r.launch && typeof r.launch === 'object' ? (r.launch as Record<string, unknown>) : {}
  const phrasesRaw = Array.isArray(launchRaw.phrases) ? launchRaw.phrases : []
  const phrases: PortalPhrase[] = []
  for (let i = 0; i < phrasesRaw.length; i++) {
    const p = normalizePhrase(phrasesRaw[i], i)
    if (p) phrases.push(p)
  }
  return {
    revision: safePortalNumber(r.revision, 0, Number.MAX_SAFE_INTEGER, 0),
    updatedAt: safePortalNumber(r.updatedAt, 0, Number.MAX_SAFE_INTEGER, 0),
    launch: {
      mode: launchRaw.mode === 'sequential' ? 'sequential' : 'random',
      intervalMs: Math.round(safePortalNumber(launchRaw.intervalMs, 400, 15000, 1700)),
      phrases,
    },
    frames: normalizeList(r.frames, 'frame'),
    scenes: normalizeList(r.scenes, 'scene'),
    nameStyles: normalizeList(r.nameStyles, 'nameStyle'),
    effects: normalizeList(r.effects, 'effect'),
    profileThemes: normalizeList(r.profileThemes, 'profileTheme'),
    appThemes: normalizeList(r.appThemes, 'appTheme'),
    patchNotes: normalizeList(r.patchNotes, 'patchNote'),
    announcements: normalizeList(r.announcements, 'announcement'),
    cameraBackgrounds: normalizeList(r.cameraBackgrounds, 'cameraBackground'),
    expressions: normalizeList(r.expressions, 'expression'),
    games: normalizeList(r.games, 'game'),
  }
}

export function findPortalItemInManifest(
  manifest: PortalManifest | null | undefined,
  collection: PortalCollectionKey,
  id?: string,
): PortalItem | undefined {
  if (!manifest || !id) return undefined
  return manifest[collection].find((item) => item.id === id)
}

export function extractPortalGames(manifest: PortalManifest | null | undefined): Record<string, string> {
  const map: Record<string, string> = {}
  if (!manifest?.games?.length) return map
  for (const item of manifest.games) {
    const title = String(item.config?.title || item.label || '')
      .replace(/[\\/\x00-\x1f]/g, ' ')
      .trim()
      .slice(0, 100)
    if (!title) continue
    const candidates: string[] = []
    if (typeof item.config?.exe === 'string') candidates.push(item.config.exe)
    if (Array.isArray(item.config?.executables)) {
      for (const e of item.config.executables) {
        if (typeof e === 'string') candidates.push(e)
      }
    } else if (typeof item.config?.executables === 'string') {
      candidates.push(...item.config.executables.split(/[,;\n]/))
    }
    if (typeof item.config?.process === 'string') candidates.push(item.config.process)
    for (const rawExe of candidates) {
      const exe = rawExe.trim().toLowerCase()
      if (exe && !/[\\/\x00-\x1f]/.test(exe)) map[exe] = title
    }
  }
  return map
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

export function readDismissedAnnouncements(storage?: StorageLike | null): Set<string> {
  const store = resolveStorage(storage)
  if (!store) return new Set()
  try {
    const parsed = JSON.parse(store.getItem(PORTAL_DISMISSED_KEY) || '[]')
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0))
  } catch {
    return new Set()
  }
}

export function writeDismissedAnnouncement(id: string, storage?: StorageLike | null): boolean {
  if (!id) return false
  const store = resolveStorage(storage)
  if (!store) return false
  const set = readDismissedAnnouncements(store)
  if (set.has(id)) return false
  set.add(id)
  const list = [...set].slice(-200)
  try {
    store.setItem(PORTAL_DISMISSED_KEY, JSON.stringify(list))
    return true
  } catch {
    return false
  }
}

export function checkAnnouncementDismissed(id: string, storage?: StorageLike | null): boolean {
  if (!id) return false
  return readDismissedAnnouncements(storage).has(id)
}

export function parsePortalTimestamp(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  if (typeof value === 'string' && value.trim()) {
    const asNum = Number(value)
    if (Number.isFinite(asNum) && asNum > 0) return asNum
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  }
  return 0
}

export function isAnnouncementActive(
  item: PortalItem,
  now = Date.now(),
  storage?: StorageLike | null,
): boolean {
  if (!item || checkAnnouncementDismissed(item.id, storage)) return false
  const startsAt = parsePortalTimestamp(item.config?.startsAt)
  if (startsAt > 0 && now < startsAt) return false
  const expiresAt = parsePortalTimestamp(item.config?.expiresAt)
  if (expiresAt > 0 && now > expiresAt) return false
  return true
}
