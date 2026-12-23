// Helpers for recognizing animated GIFs stored as GIF, WebP, or silent looping MP4/WebM
// (such as GIFs saved from Telegram like `doc_YYYY-MM-DD_HH-MM-SS.mp4`).
// Pure TypeScript so Node.js native tests can import this module directly.

export const INLINE_GIF_LIMIT = 8 * 1024 * 1024

const EXT_TO_MIME: Record<string, string> = {
  gif: 'image/gif',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
}

const TELEGRAM_GIF_NAME_RE = /^doc_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.mp4$/i

export function fileExtension(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(String(name || '').trim())
  return m ? m[1].toLowerCase() : ''
}

export function inferMediaMime(name: string, rawType?: string): string {
  const cleaned = String(rawType || '')
    .split(';')[0]
    .trim()
    .toLowerCase()
  if (cleaned && cleaned !== 'application/octet-stream') {
    if (/^(?:image\/(gif|png|jpeg|webp)|video\/(mp4|webm))$/.test(cleaned)) return cleaned
  }
  const ext = fileExtension(name)
  return EXT_TO_MIME[ext] ?? ''
}

export function isVideoGifMedia(name: string, rawType?: string): boolean {
  const mime = inferMediaMime(name, rawType)
  return mime === 'video/mp4' || mime === 'video/webm'
}

export function isGifVideoName(name: string): boolean {
  const trimmed = String(name || '').trim()
  const ext = fileExtension(trimmed)
  if (ext !== 'mp4' && ext !== 'webm') return false
  return /^gif-/i.test(trimmed) || TELEGRAM_GIF_NAME_RE.test(trimmed)
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0
  )
}

function readTag(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3])
}

/**
 * Inspects ISO BMFF / MP4 container boxes (`moov` -> `trak` -> `mdia` -> `hdlr`)
 * to determine whether an MP4 has at least one video track (`vide`) and zero
 * audio tracks (`soun`). Never scans `mdat` media payload bytes.
 */
export function isSilentMp4Bytes(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 16) return false
  // Verify ftyp or moov top-level structure.
  let hasVideo = false
  let hasAudio = false
  let foundMoov = false

  const walk = (start: number, end: number, depth: number) => {
    if (depth > 6) return
    let pos = start
    let guard = 0
    while (pos + 8 <= end && guard++ < 512) {
      let size = readU32(bytes, pos)
      const type = readTag(bytes, pos + 4)
      let headerSize = 8
      if (size === 1) {
        if (pos + 16 > end) break
        const hi = readU32(bytes, pos + 8)
        const lo = readU32(bytes, pos + 12)
        size = hi * 4294967296 + lo
        headerSize = 16
      } else if (size === 0) {
        size = end - pos
      }
      if (size < headerSize || pos + size > end) break
      const bodyStart = pos + headerSize
      const boxEnd = pos + size

      if (type === 'moov') {
        foundMoov = true
        walk(bodyStart, boxEnd, depth + 1)
      } else if (type === 'trak' || type === 'mdia') {
        walk(bodyStart, boxEnd, depth + 1)
      } else if (type === 'hdlr') {
        // FullBox: 4 bytes version+flags, 4 bytes pre_defined, 4 bytes handler_type
        if (bodyStart + 12 <= boxEnd) {
          const handler = readTag(bytes, bodyStart + 8)
          if (handler === 'vide') hasVideo = true
          else if (handler === 'soun') hasAudio = true
        }
      }
      pos = boxEnd
    }
  }

  walk(0, bytes.length, 0)
  return foundMoov && hasVideo && !hasAudio
}

export function isLikelyVideoGifBytes(name: string, bytes: Uint8Array): boolean {
  if (isGifVideoName(name)) return true
  const ext = fileExtension(name)
  if (ext === 'mp4') return isSilentMp4Bytes(bytes)
  return false
}

export type AttachmentKind = 'photo' | 'gif' | 'sticker' | 'emoji' | 'clip' | 'file'

// Larger pictures stay ordinary files, so opening a chat never holds a huge image in memory.
export const PHOTO_LIMIT = 50 * 1024 * 1024

/**
 * How a chat attachment is shown. `clip` is a short MP4 that turns into a GIF once its bytes show that it
 * has no sound. Anything that is not shown in the chat is a `file`.
 */
export function attachmentKind(name: string, size: number): AttachmentKind {
  const ext = fileExtension(name)
  const inline = size <= INLINE_GIF_LIMIT
  if (/^(?:png|jpe?g|webp|gif)$/.test(ext)) {
    if (inline && /^sticker-/i.test(name)) return 'sticker'
    if (inline && /^emoji-/i.test(name)) return 'emoji'
    if (size > PHOTO_LIMIT) return 'file'
    return ext === 'gif' ? 'gif' : 'photo'
  }
  if (!inline) return 'file'
  if (isGifVideoName(name)) return 'gif'
  return ext === 'mp4' ? 'clip' : 'file'
}

/** Fits media into the chat without enlarging it. Extreme shapes are cropped instead of becoming a sliver. */
export function fitMedia(width: number, height: number, maxWidth = 420, maxHeight = 420, least = 96) {
  if (!(width > 0) || !(height > 0)) return { width: 300, height: 222 }
  const scale = Math.min(1, maxWidth / width, maxHeight / height)
  return {
    width: Math.round(Math.max(Math.min(least, maxWidth), width * scale)),
    height: Math.round(Math.max(Math.min(least, maxHeight), height * scale)),
  }
}
