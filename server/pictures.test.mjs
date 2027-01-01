import test from 'node:test'
import assert from 'node:assert/strict'
import { firstFrame, moves, pictureSize, tooLarge } from './pictures.mts'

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

test('the announced size of every format is read from its content', () => {
  const size = (data) => pictureSize(typeof data === 'string' ? hex(data) : data)
  const pad = '00'.repeat(20)
  assert.deepEqual(size('89504e470d0a1a0a 0000000d 49484452 00003e80 00000010' + pad), {
    width: 16000,
    height: 16,
  })
  // The first frame of this GIF is larger than its screen.
  assert.deepEqual(
    size('474946383961 0100 0200 00 00 00 21f904 01 0a00 00 00 2c 0000 0000 701a 0300 00' + pad),
    {
      width: 6768,
      height: 3,
    },
  )
  // JPEG with an application part, a filler byte and a progressive frame.
  assert.deepEqual(size('ffd8 ffe0 0004 0000 ff ffc2 0011 08 0bb8 0fa0 03' + pad), {
    width: 4000,
    height: 3000,
  })
  assert.equal(size('ffd8 ffe0 ffff 0000' + pad), null)
  const webp = '52494646 00000000 57454250 '
  assert.deepEqual(size(webp + '56503858 0a000000 00000000 ff3f00 0f0000' + pad), {
    width: 16384,
    height: 16,
  })
  assert.deepEqual(size(webp + '56503820 00000000 000000 9d012a 8002 6801' + pad), {
    width: 640,
    height: 360,
  })
  assert.deepEqual(size(webp + '5650384c 00000000 2f ffffff0f' + pad), { width: 16384, height: 16384 })
  assert.deepEqual(size('424d' + '00'.repeat(16) + '803e0000 80c1ffff' + pad), {
    width: 16000,
    height: 16000,
  })
  assert.equal(size(Buffer.from('just some text, not a picture')), undefined)
  assert.equal(size(Buffer.alloc(0)), undefined)
})

test('only pictures that need an enormous amount of memory are refused', () => {
  const png = (width, height) => {
    const file = Buffer.alloc(64)
    file.write('89504e470d0a1a0a0000000d49484452', 'hex')
    file.writeUInt32BE(width, 16)
    file.writeUInt32BE(height, 20)
    return file
  }
  assert.equal(tooLarge(png(7680, 4320)), false)
  assert.equal(tooLarge(png(8160, 6120)), true)
  // Photos of phones with 50 and 108 megapixels have the bytes to show for it.
  assert.equal(tooLarge(png(8160, 6120), 9e6), false)
  assert.equal(tooLarge(png(12000, 9000), 20e6), false)
  assert.equal(tooLarge(png(16000, 16000), 45e6), true)
  assert.equal(tooLarge(png(8160, 6120), 9e6, true), true)
  const gif = (width, height) => {
    const file = hex('474946383961 0000 0000 00 00 00 3b')
    file.writeUInt16LE(width, 6)
    file.writeUInt16LE(height, 8)
    return file
  }
  assert.equal(tooLarge(gif(3840, 2160)), false)
  assert.equal(tooLarge(gif(6000, 6000)), true)
  assert.equal(tooLarge(Buffer.from('ffd8ffd9', 'hex')), true)
  assert.equal(tooLarge(Buffer.from('not a picture')), false)
})
