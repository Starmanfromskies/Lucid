import { trackBytes } from './api'

// Songs of the Music bot stay in memory for the session, so a repeated song or a reconnect does not
// download them again. The files are compressed. Decoding everything at once would take ten times more.
const LIMIT = 192 * 1024 * 1024
type Entry = { url: Promise<string>; size: number }
const tracks = new Map<number, Entry>()

export function trackURL(id: number) {
  let entry = tracks.get(id)
  if (entry) tracks.delete(id)
  else {
    const created: Entry = { url: Promise.resolve(''), size: 0 }
    created.url = trackBytes(id).then((bytes) => {
      created.size = bytes.byteLength
      trim(id)
      return URL.createObjectURL(new Blob([bytes]))
    })
    created.url.catch(() => {
      if (tracks.get(id) === created) tracks.delete(id)
    })
    entry = created
  }
  // The most recent one is always last.
  tracks.set(id, entry)
  return entry.url
}

function forget(id: number, entry: Entry) {
  tracks.delete(id)
  void entry.url.then((url) => URL.revokeObjectURL(url)).catch(() => {})
}
function trim(current: number) {
  let total = 0
  for (const { size } of tracks.values()) total += size
  // The last two are the current song and the next one.
  for (const [id, entry] of [...tracks].slice(0, -2)) {
    if (total <= LIMIT) return
    if (id === current || !entry.size) continue
    total -= entry.size
    forget(id, entry)
  }
}
export function clearTracks() {
  for (const [id, entry] of tracks) forget(id, entry)
}
