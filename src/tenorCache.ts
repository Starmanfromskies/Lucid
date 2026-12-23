import { useEffect, useReducer, useState, type RefObject } from 'react'
import { createMediaCache } from './mediaCache'

// Results and GIFs from Tenor stay on this PC, so the picker opens with what it showed last time and a
// GIF is downloaded once.
const cache = createMediaCache({
  database: 'driftcall-tenor',
  diskBudget: 192 * 1024 ** 2,
  memoryBudget: 32 * 1024 ** 2,
})

// Enough to hide a long round trip, few enough that GIFs appear one after another on a slow connection.
const lanes = 8
let running = 0
const waiting: { start: () => void; distance: () => number }[] = []
// What is on screen goes first, then the GIFs around it. A GIF that was clicked goes before all of them.
async function fetchMedia(url: string, distance = () => -1) {
  if (running >= lanes) await new Promise<void>((start) => waiting.push({ start, distance }))
  else running++
  try {
    const { bytes, mime } = await window.drift.tenorMedia!(url)
    return new Blob([bytes], { type: mime })
  } finally {
    if (waiting.length) {
      const ranks = waiting.map((item) => item.distance())
      waiting.splice(ranks.indexOf(Math.min(...ranks)), 1)[0].start()
    } else running--
  }
}

// How far an element is from the visible part of the list. One that was removed comes last.
function distanceFromView(node: HTMLElement | null) {
  const view = node?.closest('.dc-tenor-surface')?.getBoundingClientRect()
  if (!node || !view) return Infinity
  const { top, bottom } = node.getBoundingClientRect()
  return Math.max(0, top - view.bottom, view.top - bottom) + Math.max(0, top - view.top) / 1e4
}

/** The object URL of a preview while `wanted` is true. */
export function useTenorPreview(url: string, wanted: boolean, box: RefObject<HTMLElement | null>) {
  const [, render] = useReducer((n: number) => n + 1, 0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!wanted) return
    let active = true
    setFailed(false)
    const release = cache.hold(url)
    cache
      .load(url, () => fetchMedia(url, () => distanceFromView(box.current)))
      .then(
        () => active && render(),
        () => active && setFailed(true),
      )
    return () => {
      active = false
      release()
    }
  }, [url, wanted, box])
  return { src: wanted ? cache.peek(url) : undefined, failed }
}

/** The GIF itself, named so every version of Lucid shows it as a GIF in the chat. */
export async function tenorFile(item: TenorItem) {
  await cache.load(item.mediaUrl, () => fetchMedia(item.mediaUrl))
  const blob = await cache.read(item.mediaUrl)
  if (!blob) throw Error('Could not load this GIF.')
  const title =
    item.title
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .slice(0, 80)
      .replace(/^-+|-+$/g, '') || 'reaction'
  const extension = blob.type.split('/')[1]
  return new File([blob], (extension === 'mp4' ? 'gif-' : 'Tenor-') + title + '.' + extension, {
    type: blob.type,
  })
}

type Saved = TenorResults & { at: number }
const FRESH = 12 * 3600_000
const searches = new Map<string, Saved>()
const pending = new Map<string, Promise<Saved>>()

export const normalizeTerm = (term: string) => term.trim().toLowerCase().replace(/\s+/g, ' ')

async function savedSearch(term: string) {
  const known = searches.get(term)
  if (known) return known
  try {
    const blob = await cache.read('search:' + term)
    return blob && (JSON.parse(await blob.text()) as Saved)
  } catch {
    return undefined
  }
}

/** Results that are already in memory, for the first frame of the picker. */
export const knownTenor = (query: string) => searches.get(normalizeTerm(query))

function requestSearch(term: string) {
  let job = pending.get(term)
  if (!job) {
    job = window.drift.tenorSearch!(term)
      .then(({ items, tags }) => {
        const result = { items, tags, at: Date.now() }
        if (items.length) {
          searches.set(term, result)
          if (searches.size > 60) searches.delete(searches.keys().next().value!)
          void cache.store('search:' + term, new Blob([JSON.stringify(result)], { type: 'application/json' }))
        }
        return result
      })
      .finally(() => pending.delete(term))
    pending.set(term, job)
  }
  return job
}

/**
 * Trending GIFs for an empty query. Results already on this PC are returned at once. Older ones are
 * renewed in the background for the next time, so the picker never changes under the pointer.
 */
export async function searchTenor(query: string, renew = false): Promise<TenorResults> {
  const term = normalizeTerm(query)
  const saved = await savedSearch(term)
  if (saved && !renew) {
    searches.set(term, saved)
    if (Date.now() - saved.at > FRESH) void requestSearch(term).catch(() => {})
    return saved
  }
  try {
    return await requestSearch(term)
  } catch (e) {
    if (saved) return saved
    throw e
  }
}

const recentKey = (user: number) => 'tenor:recent:' + user
export function recentTenor(user: number): TenorItem[] {
  try {
    const items = JSON.parse(localStorage.getItem(recentKey(user)) || '[]')
    return Array.isArray(items) ? items.filter((i) => i?.id && i.mediaUrl && i.previewUrl) : []
  } catch {
    return []
  }
}
export function rememberTenor(user: number, item?: TenorItem) {
  const items = recentTenor(user)
  try {
    localStorage.setItem(
      recentKey(user),
      JSON.stringify(item ? [item, ...items.filter((i) => i.id !== item.id)].slice(0, 48) : items),
    )
  } catch {}
}

const preloaded = new Set<number>()
/**
 * Once per session, for people who use the picker: has the recent and trending GIFs ready before it opens.
 * Nothing is requested from Tenor before its first use.
 */
export function preloadTenor(user: number) {
  if (preloaded.has(user) || !window.drift.tenorSearch || !localStorage.getItem(recentKey(user))) return
  const timer = setTimeout(async () => {
    preloaded.add(user)
    try {
      const saved = await savedSearch('')
      const trending = await searchTenor('', !saved || Date.now() - saved.at > FRESH)
      const wanted = [
        ...recentTenor(user).slice(0, 12),
        ...trending.items.filter((item) => item.previewSize < 250_000).slice(0, 18),
      ]
      for (const { previewUrl } of wanted)
        if (!(await cache.has(previewUrl)))
          await cache.store(previewUrl, await fetchMedia(previewUrl, () => Infinity))
    } catch {
      // The picker loads whatever is missing when it opens.
    }
  }, 8000)
  return () => clearTimeout(timer)
}
