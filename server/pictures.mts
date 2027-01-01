// Animated profile pictures: detection for the lock, and a still version for accounts without it.

const ascii = (b: Buffer, at: number, length: number) => b.toString('latin1', at, at + length)

/** GIF always counts, as in earlier versions. WebP and PNG count when they hold several frames. */
export function moves(b: Buffer): boolean {
  if (ascii(b, 0, 4) === 'GIF8') return true
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP')
    return ascii(b, 12, 4) === 'VP8X' && b.length > 20 && (b[20] & 2) !== 0
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47)
    for (let at = 8; at + 8 <= b.length; at += 12 + b.readUInt32BE(at)) {
      const type = ascii(b, at + 4, 4)
      if (type === 'acTL') return true
      if (type === 'IDAT') return false
    }
  return false
}

function gifFrame(b: Buffer) {
  const table = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0)
  // Data comes in blocks of up to 255 bytes, each after its length. A zero ends the list.
  const skip = (at: number) => {
    while (b[at]) at += b[at] + 1
    return at + 1
  }
  let at = 13 + table(b[10])
  const head = b.subarray(0, at)
  let control = b.subarray(0, 0)
  while (at < b.length) {
    const start = at
    if (b[at] === 0x21) {
      at = skip(at + 2)
      if (b[start + 1] === 0xf9) control = b.subarray(start, at)
    } else if (b[at] === 0x2c) {
      at = skip(at + 10 + table(b[at + 9]) + 1)
      return at <= b.length ? Buffer.concat([head, control, b.subarray(start, at), Buffer.of(0x3b)]) : null
    } else return null
  }
  return null
}

function pngFrame(b: Buffer) {
  const parts = [b.subarray(0, 8)]
  for (let at = 8; at + 12 <= b.length;) {
    const end = at + 12 + b.readUInt32BE(at)
    if (end > b.length) return null
    if (!['acTL', 'fcTL', 'fdAT'].includes(ascii(b, at + 4, 4))) parts.push(b.subarray(at, end))
    at = end
  }
  return Buffer.concat(parts)
}

function webpFrame(b: Buffer) {
  function* chunks(at: number, end: number) {
    while (at + 8 <= end) {
      const size = b.readUInt32LE(at + 4)
      const next = at + 8 + size + (size & 1)
      if (at + 8 + size > end) return
      yield { type: ascii(b, at, 4), at: at + 8, size, raw: b.subarray(at, Math.min(next, end)) }
      at = next
    }
  }
  for (const frame of chunks(12, b.length)) {
    if (frame.type !== 'ANMF') continue
    const inner = [...chunks(frame.at + 16, frame.at + frame.size)]
    const image = inner.find((c) => c.type === 'VP8 ' || c.type === 'VP8L')
    if (!image) return null
    const alpha = image.type === 'VP8 ' && inner.find((c) => c.type === 'ALPH')
    const parts = [image.raw]
    if (alpha) {
      // An alpha plane needs the extended header with the size of this frame.
      const header = Buffer.alloc(18)
      header.write('VP8X', 0, 'latin1')
      header.writeUInt32LE(10, 4)
      header[8] = 0x10
      b.copy(header, 12, frame.at + 6, frame.at + 12)
      parts.unshift(header, alpha.raw)
    }
    const body = Buffer.concat(parts)
    const riff = Buffer.alloc(12)
    riff.write('RIFF', 0, 'latin1')
    riff.writeUInt32LE(body.length + 4, 4)
    riff.write('WEBP', 8, 'latin1')
    return Buffer.concat([riff, body])
  }
  return null
}

/** The first frame in the same format, or null when the file is damaged. */
export function firstFrame(b: Buffer): Buffer | null {
  try {
    if (ascii(b, 0, 4) === 'GIF8') return gifFrame(b)
    if (ascii(b, 0, 4) === 'RIFF') return webpFrame(b)
    return pngFrame(b)
  } catch {
    return null
  }
}

// A tiny file can announce an enormous picture. Everyone who sees it then needs four bytes of memory
// for each pixel, so the size is checked before others can open it.
const STILL_PIXELS = 40e6
// Photos of phones with 108 megapixels. A file of that kind is never small.
const PHOTO_PIXELS = 120e6
const PHOTO_PIXELS_PER_BYTE = 16
/** A 4K frame with some room. */
const MOVING_PIXELS = 9e6
/** Profile pictures. Covers the usual 12, 16 and 24 megapixels of phones. */
const PROFILE_PIXELS = 25e6
const PICTURE_NAME = /\.(?:gif|png|jpe?g|jfif|webp)$/i
export const isPictureName = (name: string) => PICTURE_NAME.test(name.trim())

type Size = { width: number; height: number }

function jpegSize(b: Buffer): Size | null {
  for (let at = 2; at + 9 <= b.length;) {
    if (b[at] !== 0xff) return null
    const type = b[at + 1]
    if (type === 0xff) at++
    else if (type === 0x01 || (type >= 0xd0 && type <= 0xd8)) at += 2
    else if (type >= 0xc0 && type <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(type))
      return { width: b.readUInt16BE(at + 7), height: b.readUInt16BE(at + 5) }
    else if (type === 0xda || type === 0xd9) return null
    else at += 2 + b.readUInt16BE(at + 2)
  }
  return null
}

/** The screen of a GIF grows with a first frame that is larger. */
function gifSize(b: Buffer): Size {
  let width = b.readUInt16LE(6)
  let height = b.readUInt16LE(8)
  let at = 13 + (b[10] & 0x80 ? 3 * 2 ** ((b[10] & 7) + 1) : 0)
  while (b[at] === 0x21) {
    at += 2
    while (b[at]) at += b[at] + 1
    at++
  }
  if (b[at] === 0x2c && at + 9 <= b.length) {
    width = Math.max(width, b.readUInt16LE(at + 1) + b.readUInt16LE(at + 5))
    height = Math.max(height, b.readUInt16LE(at + 3) + b.readUInt16LE(at + 7))
  }
  return { width, height }
}

function webpSize(b: Buffer): Size | null {
  const type = ascii(b, 12, 4)
  if (type === 'VP8X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 }
  if (type === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff }
  if (type !== 'VP8L') return null
  const bits = b.readUInt32LE(21)
  return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
}

/**
 * The size announced by the content, whatever the file is called. Undefined for content that no
 * browser shows as a picture, null for a picture without a readable size.
 */
export function pictureSize(b: Buffer): Size | null | undefined {
  try {
    if (ascii(b, 0, 4) === 'GIF8') return gifSize(b)
    if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return webpSize(b)
    if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47)
      return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
    if (b[0] === 0xff && b[1] === 0xd8) return jpegSize(b)
    // Lucid has no use for these, but a browser opens them under the name of another format.
    if (ascii(b, 0, 2) === 'BM')
      return { width: Math.abs(b.readInt32LE(18)), height: Math.abs(b.readInt32LE(22)) }
    if (ascii(b, 4, 4) === 'ftyp' && /avi[fs]|mif1|msf1|hei[cx]/.test(ascii(b, 8, 32))) {
      let found: Size | null = null
      for (let at = b.indexOf('ispe'); at >= 0 && at + 16 <= b.length; at = b.indexOf('ispe', at + 4)) {
        const width = b.readUInt32BE(at + 8)
        const height = b.readUInt32BE(at + 12)
        if (!found || width * height > found.width * found.height) found = { width, height }
      }
      return found
    }
    if (b.length > 6 && b.readUInt32BE(0) === 0x100) {
      const png = b.indexOf(Buffer.of(0x89, 0x50, 0x4e, 0x47))
      if (png >= 0) return { width: b.readUInt32BE(png + 16), height: b.readUInt32BE(png + 20) }
    }
  } catch {
    return null
  }
}

/** `head` is the start of the file, `bytes` its full length. A size that cannot be read counts as too large. */
export function tooLarge(head: Buffer, bytes = head.length, profile = false): boolean {
  const size = pictureSize(head)
  if (size === undefined) return false
  if (!size) return true
  const pixels = size.width * size.height
  if (moves(head)) return pixels > MOVING_PIXELS
  if (profile) return pixels > PROFILE_PIXELS
  return pixels > STILL_PIXELS && (pixels > PHOTO_PIXELS || pixels > bytes * PHOTO_PIXELS_PER_BYTE)
}
