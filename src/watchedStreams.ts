// Watched streams survive a rejoin with a fresh token, which remounts the voice view.
// Keep this module free of runtime imports so Node tests can import it directly.
const WATCH_MEMORY_MS = 15 * 60 * 1000
let watchMemory: { key: string; ids: string[]; at: number } | null = null

export function rememberWatchedStreams(key: string, ids: string[], now = Date.now()): void {
  if (ids.length) watchMemory = { key, ids: [...ids], at: now }
  else if (watchMemory?.key === key) watchMemory = null
}

export function restoreWatchedStreams(key: string, now = Date.now()): string[] {
  if (!watchMemory || watchMemory.key !== key || now - watchMemory.at > WATCH_MEMORY_MS) return []
  return [...watchMemory.ids]
}

export function forgetWatchedStreams(): void {
  watchMemory = null
}
