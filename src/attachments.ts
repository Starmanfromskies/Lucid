import { useEffect, useReducer, useState } from 'react'
import { api, downloadBytes } from './api'
import { INLINE_GIF_LIMIT, attachmentKind, inferMediaMime, isLikelyVideoGifBytes } from './gifMedia'
import { isInCall } from './callState'
import { createMediaCache } from './mediaCache'
import { saveLarge } from './transfers'
import { errorText, type Message } from './useMessageHistory'

// A message keeps its attachment for life and message IDs are never reused, so photos and GIFs are
// downloaded once and then open from this PC. Signing out removes them.
const cache = createMediaCache({
  database: 'driftcall-attachments',
  diskBudget: 512 * 1024 ** 2,
  memoryBudget: 64 * 1024 ** 2,
})

export type Media = { url: string; width: number; height: number; video: boolean }
// Thrown for an MP4 with sound, which stays an ordinary file.
class NotAGif extends Error {}

const sizes = new Map<string, { width: number; height: number }>()
const received = new Map<number, number>()
const watchers = new Set<(id: number) => void>()
const report = (id: number, bytes: number) => {
  received.set(id, bytes)
  for (const watch of watchers) watch(id)
}

if (typeof window !== 'undefined') {
  window.addEventListener('drift-event', (ev) => {
    const { type, action, messageId } = (ev as CustomEvent).detail ?? {}
    if (type === 'messages' && action === 'delete' && messageId) cache.drop(String(messageId))
  })
  window.addEventListener('session-expired', () => void clearAttachments())
}

export function clearAttachments() {
  sizes.clear()
  return cache.clear()
}

// A few transfers at a time. The most recent request goes first, because it is what the reader sees.
const lanes = 4
let running = 0
const waiting: (() => void)[] = []
async function inTurn<T>(job: () => Promise<T>) {
  if (running >= lanes) await new Promise<void>((resolve) => waiting.push(resolve))
  else running++
  try {
    return await job()
  } finally {
    const next = waiting.pop()
    if (next) next()
    else running--
  }
}

function fromBase64(data: string) {
  const raw = atob(data)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

function toBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error('Could not read this file.'))
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.readAsDataURL(blob)
  })
}

async function download({ id, file }: Message) {
  const { name, size } = file!
  return inTurn(async () => {
    try {
      const bytes =
        size > INLINE_GIF_LIMIT
          ? await downloadBytes(id, (n) => report(id, n))
          : // The server sends base64, which is a third longer than the file.
            fromBase64(
              (
                await api<{ data: string }>('file', { messageId: id }, (n) =>
                  report(id, Math.min(size, n * 0.75)),
                )
              ).data,
            )
      return new Blob([bytes], { type: inferMediaMime(name) || 'application/octet-stream' })
    } finally {
      received.delete(id)
    }
  })
}

async function measure(url: string, video: boolean) {
  if (!video) {
    const image = new Image()
    image.src = url
    await image.decode()
    return { width: image.naturalWidth, height: image.naturalHeight }
  }
  return new Promise<{ width: number; height: number }>((resolve, reject) => {
    const node = document.createElement('video')
    node.muted = true
    node.preload = 'metadata'
    // Without this the decoder stays allocated until the garbage collector finds the element.
    const release = () => {
      node.onloadedmetadata = node.onerror = null
      node.removeAttribute('src')
      node.load()
    }
    node.onloadedmetadata = () => {
      resolve({ width: node.videoWidth, height: node.videoHeight })
      release()
    }
    node.onerror = () => {
      reject(Error())
      release()
    }
    node.src = url
  })
}

const isVideo = (name: string) => inferMediaMime(name).startsWith('video/')

function ready(message: Message): Media | undefined {
  const key = String(message.id)
  const size = sizes.get(key)
  const url = size && cache.peek(key)
  return url ? { url, ...size, video: isVideo(message.file!.name) } : undefined
}

async function load(message: Message) {
  const key = String(message.id)
  const { name, size } = message.file!
  const url = await cache.load(key, () => download(message))
  if (sizes.has(key)) return
  if (attachmentKind(name, size) === 'clip') {
    const blob = await cache.read(key)
    if (!blob || !isLikelyVideoGifBytes(name, new Uint8Array(await blob.arrayBuffer()))) throw new NotAGif()
  }
  try {
    sizes.set(key, await measure(url, isVideo(name)))
  } catch {
    cache.drop(key)
    throw Error('This file could not be shown. Save it to open it in another app.')
  }
}

/** Loads the media once `wanted` is true. Media that is already in memory is returned right away. */
export function useAttachment(message: Message, wanted: boolean) {
  const { id } = message
  const [, render] = useReducer((n: number) => n + 1, 0)
  const [failure, setFailure] = useState<{ text: string; plain: boolean }>()
  const [attempt, setAttempt] = useState(0)
  const media = ready(message)
  const needed = wanted || !!media
  useEffect(() => {
    if (!needed) return
    let active = true
    const release = cache.hold(String(id))
    const watch = (changed: number) => {
      if (changed === id) render()
    }
    watchers.add(watch)
    setFailure(undefined)
    load(message).then(
      () => active && render(),
      (e) => active && setFailure({ text: errorText(e), plain: e instanceof NotAGif }),
    )
    return () => {
      active = false
      watchers.delete(watch)
      release()
    }
    // The attachment of a message never changes. Edits and reactions replace only the message object.
  }, [id, needed, attempt])
  return {
    media,
    failure,
    percent: Math.min(99, Math.floor((100 * (received.get(id) ?? 0)) / message.file!.size)),
    retry: () => setAttempt((n) => n + 1),
  }
}

const PRELOAD_LIMIT = 2 * 1024 ** 2
/**
 * Saves the photos and GIFs further up in the conversation while nothing else is loading, so scrolling
 * back shows them at once. One small file at a time, and never during a call.
 */
export function preloadAttachments(messages: Message[]) {
  const inline = messages.filter(({ file }) => {
    if (!file || file.size > PRELOAD_LIMIT) return false
    return !['file', 'clip'].includes(attachmentKind(file.name, file.size))
  })
  let stopped = false
  const run = async () => {
    let budget = 24 * 1024 ** 2
    for (const message of inline.reverse()) {
      if (await cache.has(String(message.id))) continue
      while (!stopped && (running > 0 || isInCall()))
        await new Promise((resolve) => setTimeout(resolve, 1000))
      budget -= message.file!.size
      if (stopped || budget < 0) return
      await cache.load(String(message.id), () => download(message))
    }
  }
  // Without a connection the rest loads when it is scrolled into view.
  const timer = setTimeout(() => void run().catch(() => {}), 2500)
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}

/** The sender already has the bytes, so a sent photo or GIF appears without a download. */
export async function seedAttachment(message: Message, file: File) {
  if (!message.file || ['file', 'clip'].includes(attachmentKind(message.file.name, file.size))) return
  const key = String(message.id)
  cache.put(key, new Blob([file], { type: inferMediaMime(message.file.name, file.type) }))
  await load(message).catch(() => {})
}

export async function saveAttachment(message: Message, progress: (percent: number) => void) {
  const { name, size } = message.file!
  if (size > INLINE_GIF_LIMIT) return saveLarge(message.id, name, progress)
  const saved = await cache.read(String(message.id))
  const data = saved
    ? await toBase64(saved)
    : (await api<{ data: string }>('file', { messageId: message.id }, () => {})).data
  await window.drift.save(name, data)
}
