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
