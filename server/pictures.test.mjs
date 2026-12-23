import test from 'node:test'
import assert from 'node:assert/strict'
import { firstFrame, moves } from './pictures.mts'

const hex = (s) => Buffer.from(s.replace(/\s/g, ''), 'hex')

test('an animated GIF keeps its first frame with the palette and transparency', () => {
  const head = hex('474946383961 0100 0100 80 00 00 ffffff 000000')
  const loop = Buffer.concat([hex('21ff0b'), Buffer.from('NETSCAPE2.0'), hex('0301000000')])
  const control = (delay) => hex('21f904 01 ' + delay + ' 0000 00')
  const image = (code) => hex('2c 0000 0000 0100 0100 00 02 02 ' + code + ' 00')
  const file = Buffer.concat([
    head,
    loop,
    control('0a'),
    image('4401'),
    control('0b'),
    image('4c01'),
    hex('3b'),
  ])
  assert.equal(moves(file), true)
  assert.deepEqual(firstFrame(file), Buffer.concat([head, control('0a'), image('4401'), hex('3b')]))
  assert.equal(firstFrame(file.subarray(0, 60)), null)
})

test('an animated PNG loses its extra frames and a plain one is not animated', () => {
  const chunk = (type, data = '') => {
    const size = Buffer.alloc(4)
    size.writeUInt32BE(data.length)
    return Buffer.concat([size, Buffer.from(type + data), hex('00000000')])
  }
  const mark = hex('89504e470d0a1a0a')
  const file = Buffer.concat([
    mark,
    chunk('IHDR', 'x'.repeat(13)),
    chunk('acTL', '12345678'),
    chunk('fcTL', 'first'),
    chunk('IDAT', 'one'),
    chunk('fcTL', 'second'),
    chunk('fdAT', 'two'),
    chunk('IEND'),
  ])
  const plain = Buffer.concat([mark, chunk('IHDR', 'x'.repeat(13)), chunk('IDAT', 'one'), chunk('IEND')])
  assert.equal(moves(file), true)
  assert.equal(moves(plain), false)
  assert.deepEqual(firstFrame(file), plain)
})

test('an animated WebP becomes a still file, with its alpha plane when it has one', () => {
  const chunk = (type, data) => {
    const size = Buffer.alloc(4)
    size.writeUInt32LE(data.length)
    return Buffer.concat([Buffer.from(type), size, data, Buffer.alloc(data.length & 1)])
  }
  const riff = (...parts) => {
    const body = Buffer.concat(parts)
    const size = Buffer.alloc(4)
    size.writeUInt32LE(body.length + 4)
    return Buffer.concat([Buffer.from('RIFF'), size, Buffer.from('WEBP'), body])
  }
  const place = hex('000000 000000 170000 0f0000 640000 00')
  const extended = chunk('VP8X', hex('02000000 170000 0f0000'))
  const vp8 = chunk('VP8 ', Buffer.from('picture'))
  const alph = chunk('ALPH', Buffer.from('plane'))
  const file = (...image) =>
    riff(
      extended,
      chunk('ANIM', Buffer.alloc(6)),
      chunk('ANMF', Buffer.concat([place, ...image])),
      chunk('ANMF', Buffer.concat([place, chunk('VP8 ', Buffer.from('second'))])),
    )
  assert.equal(moves(file(vp8)), true)
  assert.deepEqual(firstFrame(file(vp8)), riff(vp8))
  assert.deepEqual(firstFrame(file(alph, vp8)), riff(chunk('VP8X', hex('10000000 170000 0f0000')), alph, vp8))
  assert.equal(moves(riff(vp8)), false)
  assert.equal(moves(riff(chunk('VP8X', hex('10000000 170000 0f0000')), alph, vp8)), false)
})
