import { useEffect, useState } from 'react'
import { api } from './api'
import { createMediaCache } from './mediaCache'

// Picture IDs are random keys for immutable uploads, so the bytes never change.
const cache = createMediaCache({
  database: 'driftcall-pictures',
  diskBudget: 256 * 1024 ** 2,
  memoryBudget: 24 * 1024 ** 2,
})

// Runs for every end of a session, so the next person on this PC finds no pictures of the last one.
export const clearPictures = () => cache.clear()
if (typeof window !== 'undefined') window.addEventListener('session-expired', () => void clearPictures())

function toBlob(data: string) {
  const comma = data.indexOf(',')
  const header = data.slice(0, comma)
  const type = /^data:([^;,]+)/.exec(header)?.[1] || 'application/octet-stream'
  const payload = data.slice(comma + 1)
  if (!header.endsWith(';base64')) return new Blob([decodeURIComponent(payload)], { type })
  const text = atob(payload)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return new Blob([bytes], { type })
}

const load = (id: string) =>
  cache.load(id, async () => toBlob((await api<{ data: string }>('picture', { id })).data))

export function usePicture(id?: string) {
  const [loaded, setLoaded] = useState<{ id: string; url: string }>()
  const local = id?.startsWith('data:') || id?.startsWith('blob:')
  useEffect(() => {
    if (!id || local) return
    let active = true
    const release = cache.hold(id)
    void load(id)
      .then((url) => {
        if (active) setLoaded({ id, url })
      })
      .catch(() => {})
    return () => {
      active = false
      release()
    }
  }, [id, local])
  if (!id) return undefined
  if (local) return id
  void loaded
  return cache.peek(id)
}

export async function uploadPicture(data: string) {
  const { id } = await api<{ id: string }>('uploadPicture', { data })
  try {
    cache.put(id, toBlob(data))
  } catch {
    // Not cached. The picture loads from the server when it is shown.
  }
  return id
}

/**
 * Returns a data URL for an already-cached avatar picture so the desktop
 * notification overlay can display it without making network requests.
 */
export async function cachedPictureDataUrl(id?: string): Promise<string | undefined> {
  if (!id) return undefined
  if (id.startsWith('data:image/')) return id.length <= 240_000 ? id : undefined
  try {
    const blob = await cache.read(id)
    if (!blob || !blob.type.startsWith('image/') || blob.size > 180_000) return undefined
    return await new Promise<string | undefined>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined)
      reader.onerror = () => resolve(undefined)
      reader.readAsDataURL(blob)
    })
  } catch {
    return undefined
  }
}
