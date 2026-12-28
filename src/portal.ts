import { useEffect, useState, useSyncExternalStore } from 'react'
import { host } from './api'
import { buildLaunchSequence as buildSequenceFromManifest, getLaunchPhrasePlan } from './launchPhrases'
import {
  PORTAL_CACHE_KEY,
  PORTAL_DISMISSED_KEY,
  checkAnnouncementDismissed,
  extractPortalGames,
  findPortalItemInManifest,
  isAnnouncementActive,
  isPortalItemNew,
  isSafePortalAssetUrl,
  normalizePortalManifest,
  parsePortalTimestamp,
  safePortalColor,
  safePortalNumber,
  safePortalSpeed,
  writeDismissedAnnouncement,
  type PortalCollectionKey,
  type PortalItem,
  type PortalManifest,
  type PortalPhrase,
  type PortalSection,
} from './portalModel'

export {
  PORTAL_CACHE_KEY,
  PORTAL_DISMISSED_KEY,
  extractPortalGames,
  getLaunchPhrasePlan,
  isAnnouncementActive,
  isPortalItemNew,
  isSafePortalAssetUrl,
  normalizePortalManifest,
  parsePortalTimestamp,
  safePortalColor,
  safePortalNumber,
  safePortalSpeed,
}
export type { PortalCollectionKey, PortalItem, PortalManifest, PortalPhrase, PortalSection }

const MAX_ASSET_BYTES = 16 * 1024 * 1024
const ASSET_MEMORY_BUDGET = 32 * 1024 * 1024
const REFRESH_COOLDOWN_MS = 12_000

function readCachedManifest(): PortalManifest | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(PORTAL_CACHE_KEY)
    if (!raw) return null
    return normalizePortalManifest(JSON.parse(raw))
  } catch {
    return null
  }
}

let currentManifest: PortalManifest | null = readCachedManifest()
let currentSerialized = currentManifest ? JSON.stringify(currentManifest) : ''
let lastFetchedAt = 0
let inFlight: Promise<PortalManifest | null> | null = null
let fetchSeq = 0
let dismissalVersion = 0

const listeners = new Set<() => void>()
function notify() {
  for (const listener of listeners) listener()
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function getPortal(): PortalManifest | null {
  return currentManifest
}

export function usePortal(): PortalManifest | null {
  return useSyncExternalStore(subscribe, getPortal, () => null)
}

export function usePortalDismissalVersion(): number {
  return useSyncExternalStore(
    subscribe,
    () => dismissalVersion,
    () => 0,
  )
}

function applyManifest(next: PortalManifest, persist: boolean) {
  const serialized = JSON.stringify(next)
  if (serialized === currentSerialized && currentManifest) return
  currentManifest = next
  currentSerialized = serialized
  if (persist) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(PORTAL_CACHE_KEY, serialized)
    } catch {
      // Storage full or unavailable; keep in-memory manifest active.
    }
  }
  notify()
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === PORTAL_CACHE_KEY && e.newValue) {
      try {
        const parsed = normalizePortalManifest(JSON.parse(e.newValue))
        if (parsed) applyManifest(parsed, false)
      } catch {
        // Ignore corrupt cross-window data.
      }
    } else if (e.key === PORTAL_DISMISSED_KEY) {
      dismissalVersion++
      notify()
    }
  })
}

export async function refreshPortal(force = false): Promise<PortalManifest | null> {
  if (!force && lastFetchedAt > 0 && Date.now() - lastFetchedAt < REFRESH_COOLDOWN_MS && currentManifest) {
    return currentManifest
  }
  if (inFlight && !force) return inFlight

  const seq = ++fetchSeq
  const task = (async () => {
    try {
      const res = await fetch(host + '/portal/manifest', {
        method: 'GET',
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) return currentManifest
      const data = await res.json().catch(() => null)
      const normalized = normalizePortalManifest(data)
      if (!normalized) return currentManifest
      lastFetchedAt = Date.now()
      applyManifest(normalized, true)
      return currentManifest
    } catch {
      return currentManifest
    } finally {
      if (fetchSeq === seq) inFlight = null
    }
  })()

  inFlight = task
  return task
}

// Memory-cached Blob & object URL store so every Portal asset obeys CSP `img-src 'self' data: blob:`
// on both Desktop (Electron pinned Core) and Web (pinned gateway).
type AssetEntry = {
  url?: string
  blob?: Blob
  size: number
  users: number
  used: number
  loading?: Promise<AssetEntry | null>
}

const assetCache = new Map<string, AssetEntry>()
let assetMemoryBytes = 0
let assetClock = 0
let trimTimer: ReturnType<typeof setTimeout> | undefined

function scheduleAssetTrim() {
  trimTimer ??= setTimeout(() => {
    trimTimer = undefined
    trimAssetCache()
  }, 0)
}

function trimAssetCache(budget = ASSET_MEMORY_BUDGET) {
  for (const [key, entry] of assetCache) {
    if (!entry.url && !entry.loading && entry.users <= 0) assetCache.delete(key)
  }
  if (assetMemoryBytes <= budget) return
  const idle = [...assetCache]
    .filter(([, e]) => e.url && e.users <= 0 && !e.loading)
    .sort((a, b) => a[1].used - b[1].used)
  for (const [key, entry] of idle) {
    if (assetMemoryBytes <= budget) break
    if (entry.url) URL.revokeObjectURL(entry.url)
    assetMemoryBytes = Math.max(0, assetMemoryBytes - entry.size)
    assetCache.delete(key)
  }
}

async function loadAssetEntry(assetUrl: string): Promise<AssetEntry | null> {
  if (!isSafePortalAssetUrl(assetUrl)) return null
  let entry = assetCache.get(assetUrl)
  if (!entry) {
    entry = { size: 0, users: 0, used: 0 }
    assetCache.set(assetUrl, entry)
  }
  if (entry.url && entry.blob) {
    entry.used = ++assetClock
    return entry
  }
  entry.loading ??= (async () => {
    try {
      const res = await fetch(host + assetUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(15_000),
      })
      if (!res.ok) return null
      const blob = await res.blob()
      if (!blob || blob.size === 0 || blob.size > MAX_ASSET_BYTES) return null
      if (!entry!.url) {
        entry!.blob = blob
        entry!.url = URL.createObjectURL(blob)
        entry!.size = blob.size
        assetMemoryBytes += blob.size
      }
      entry!.used = ++assetClock
      scheduleAssetTrim()
      return entry!
    } catch {
      return null
    } finally {
      entry!.loading = undefined
      scheduleAssetTrim()
    }
  })()
  return entry.loading
}

export async function portalAssetBlob(assetUrl: string): Promise<Blob | null> {
  const entry = await loadAssetEntry(assetUrl)
  return entry?.blob ?? null
}

export async function portalAssetBlobUrl(assetUrl: string): Promise<string | null> {
  const entry = await loadAssetEntry(assetUrl)
  return entry?.url ?? null
}

function peekPortalAssetUrl(assetUrl?: string): string | null {
  if (!isSafePortalAssetUrl(assetUrl)) return null
  const entry = assetCache.get(assetUrl)
  if (entry?.url) {
    entry.used = ++assetClock
    return entry.url
  }
  return null
}

export function usePortalAsset(assetUrl?: string): string | null {
  const safe = isSafePortalAssetUrl(assetUrl) ? assetUrl : undefined
  const [loaded, setLoaded] = useState<{ key: string; url: string } | null>(() => {
    const cached = peekPortalAssetUrl(safe)
    return safe && cached ? { key: safe, url: cached } : null
  })

  useEffect(() => {
    if (!safe) return
    let active = true
    let entry = assetCache.get(safe)
    if (!entry) {
      entry = { size: 0, users: 0, used: 0 }
      assetCache.set(safe, entry)
    }
    entry.users++
    void loadAssetEntry(safe).then((res) => {
      if (active && res?.url) setLoaded({ key: safe, url: res.url })
    })
    return () => {
      active = false
      const cur = assetCache.get(safe)
      if (cur) cur.users = Math.max(0, cur.users - 1)
      scheduleAssetTrim()
    }
  }, [safe])

  if (!safe) return null
  const immediate = peekPortalAssetUrl(safe)
  if (immediate) return immediate
  return loaded?.key === safe ? loaded.url : null
}

/** Whether a loaded asset is an SVG, which can move by itself. */
export function isPortalDrawing(assetUrl: string) {
  return !!assetCache.get(assetUrl)?.blob?.type.startsWith('image/svg')
}

export function buildLaunchSequence(
  manifest: PortalManifest | null | undefined = currentManifest,
  rng: () => number = Math.random,
) {
  return buildSequenceFromManifest(manifest, rng)
}

export function findPortalFrame(id?: string): PortalItem | undefined {
  return findPortalItemInManifest(currentManifest, 'frames', id)
}

export function findPortalScene(id?: string): PortalItem | undefined {
  return findPortalItemInManifest(currentManifest, 'scenes', id)
}

export function findPortalNameStyle(id?: string): PortalItem | undefined {
  return findPortalItemInManifest(currentManifest, 'nameStyles', id)
}

export function findPortalEffect(id?: string): PortalItem | undefined {
  return findPortalItemInManifest(currentManifest, 'effects', id)
}

export function findPortalProfileTheme(id?: string): PortalItem | undefined {
  return findPortalItemInManifest(currentManifest, 'profileThemes', id)
}

export function findPortalAppTheme(id?: string): PortalItem | undefined {
  return findPortalItemInManifest(currentManifest, 'appThemes', id)
}

export function findPortalCameraBackground(id?: string): PortalItem | undefined {
  return findPortalItemInManifest(currentManifest, 'cameraBackgrounds', id)
}

export function dismissAnnouncement(id: string): void {
  if (writeDismissedAnnouncement(id)) {
    dismissalVersion++
    notify()
  }
}

export function isAnnouncementDismissed(id: string): boolean {
  return checkAnnouncementDismissed(id)
}
