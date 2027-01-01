// The core refuses pictures that announce a dangerous number of pixels. It cannot look into encrypted
// ones, so the receiving app applies the same rules. They read a Node Buffer, which this stands in for.
import { isPictureName, tooLarge, type PictureBytes } from '../../server/pictureLimits.mts'

class Bytes extends Uint8Array {
  private get view() {
    return new DataView(this.buffer, this.byteOffset, this.byteLength)
  }
  toString(_encoding?: string, start = 0, end = this.length) {
    return String.fromCharCode(...super.subarray(start, end))
  }
  readUInt16LE(at: number) {
    return this.view.getUint16(at, true)
  }
  readUInt16BE(at: number) {
    return this.view.getUint16(at)
  }
  readUInt32LE(at: number) {
    return this.view.getUint32(at, true)
  }
  readUInt32BE(at: number) {
    return this.view.getUint32(at)
  }
  readInt32LE(at: number) {
    return this.view.getInt32(at, true)
  }
  readUIntLE(at: number) {
    return this.view.getUint16(at, true) + this.view.getUint8(at + 2) * 65536
  }
  indexOf(wanted: unknown, from = 0) {
    const bytes =
      typeof wanted === 'string' ? Uint8Array.from(wanted, (c) => c.charCodeAt(0)) : (wanted as Uint8Array)
    for (let at = from; at + bytes.length <= this.length; at++)
      if (bytes.every((byte, i) => this[at + i] === byte)) return at
    return -1
  }
}

const HEAD = 1024 * 1024
export function pictureTooLarge(name: string, bytes: Uint8Array) {
  if (!isPictureName(name)) return false
  const head = bytes.subarray(0, HEAD)
  const view = new Bytes(head.buffer as ArrayBuffer, head.byteOffset, head.byteLength)
  return tooLarge(view as PictureBytes, bytes.length)
}
