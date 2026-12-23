import test from 'node:test'
import assert from 'node:assert/strict'
import { isLargeEmoji } from '../src/chatText.ts'
import {
  attachmentKind,
  fitMedia,
  inferMediaMime,
  isGifVideoName,
  isLikelyVideoGifBytes,
  isSilentMp4Bytes,
  isVideoGifMedia,
} from '../src/gifMedia.ts'

function box(type, payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.concat(payload)
  const out = Buffer.alloc(8 + body.length)
  out.writeUInt32BE(out.length, 0)
  out.write(type, 4, 4, 'ascii')
  body.copy(out, 8)
  return out
}

function hdlrBox(handlerType) {
  const payload = Buffer.alloc(24)
  // 4 bytes version/flags, 4 bytes pre_defined, 4 bytes handler_type
  payload.write(handlerType, 8, 4, 'ascii')
  return box('hdlr', payload)
}

function makeMp4(handlers) {
  const ftyp = box('ftyp', Buffer.from('isom\x00\x00\x02\x00isomavc1'))
  const traks = handlers.map((h) => box('trak', [box('mdia', [hdlrBox(h)])]))
  const moov = box('moov', traks)
  const mdat = box('mdat', Buffer.from('soun-fake-payload-inside-mdat'))
  return Buffer.concat([ftyp, moov, mdat])
}

test('inferMediaMime handles standard and application/octet-stream GIF/MP4/WebM files', () => {
  assert.equal(inferMediaMime('doc_2026-12-19_13-52-05.mp4', 'application/octet-stream'), 'video/mp4')
  assert.equal(inferMediaMime('doc_2026-12-19_13-52-05.mp4', ''), 'video/mp4')
  assert.equal(inferMediaMime('clip.webm', 'application/octet-stream'), 'video/webm')
  assert.equal(inferMediaMime('funny.gif', ''), 'image/gif')
  assert.equal(inferMediaMime('loop.webp', 'image/webp'), 'image/webp')
  assert.equal(isVideoGifMedia('doc_2026-12-19_13-52-05.mp4', 'application/octet-stream'), true)
  assert.equal(isVideoGifMedia('funny.gif', 'image/gif'), false)
})

test('isGifVideoName recognizes gif- prefix and Telegram saved GIF filenames', () => {
  assert.equal(isGifVideoName('doc_2026-12-19_13-52-05.mp4'), true)
  assert.equal(isGifVideoName('gif-cat-dance.mp4'), true)
  assert.equal(isGifVideoName('gif-wave.webm'), true)
  assert.equal(isGifVideoName('holiday-video.mp4'), false)
  assert.equal(isGifVideoName('photo.png'), false)
})

test('isSilentMp4Bytes detects video-only MP4 GIFs and ignores audio-bearing MP4 videos and mdat noise', () => {
  const silentMp4 = makeMp4(['vide'])
  const videoWithAudio = makeMp4(['vide', 'soun'])
  const audioOnly = makeMp4(['soun'])

  assert.equal(isSilentMp4Bytes(silentMp4), true)
  assert.equal(isSilentMp4Bytes(videoWithAudio), false)
  assert.equal(isSilentMp4Bytes(audioOnly), false)
  assert.equal(isSilentMp4Bytes(new Uint8Array([1, 2, 3, 4])), false)

  assert.equal(isLikelyVideoGifBytes('renamed-gif.mp4', silentMp4), true)
  assert.equal(isLikelyVideoGifBytes('movie.mp4', videoWithAudio), false)
  assert.equal(isLikelyVideoGifBytes('doc_2026-12-19_13-52-05.mp4', videoWithAudio), true)
})

test('attachments are shown as photos, GIFs, stickers or files', () => {
  const KB = 1024
  const MB = 1024 * KB
  for (const [name, size, kind] of [
    ['beach.PNG', 3 * MB, 'photo'],
    ['camera.jpeg', 49 * MB, 'photo'],
    ['scan.png', 51 * MB, 'file'],
    ['Tenor-cat.gif', 2 * MB, 'gif'],
    ['gif-happy.mp4', 90 * KB, 'gif'],
    ['gif-happy.mp4', 9 * MB, 'file'],
    ['holiday.mp4', 5 * MB, 'clip'],
    ['holiday.mp4', 50 * MB, 'file'],
    ['sticker-fox.png', 40 * KB, 'sticker'],
    ['emoji-wave.gif', 20 * KB, 'emoji'],
    ['notes.pdf', 10 * KB, 'file'],
    ['drawing.svg', 10 * KB, 'file'],
    ['photo.png.exe', 10 * KB, 'file'],
    ['noextension', 10, 'file'],
  ])
    assert.equal(attachmentKind(name, size), kind, name)
})

test('media fits the chat without being enlarged', () => {
  assert.deepEqual(fitMedia(1600, 900), { width: 420, height: 236 })
  assert.deepEqual(fitMedia(700, 1500), { width: 196, height: 420 })
  assert.deepEqual(fitMedia(200, 150), { width: 200, height: 150 })
  assert.deepEqual(fitMedia(5000, 100), { width: 420, height: 96 }, 'A long strip stays visible')
  assert.ok(fitMedia(0, 0).width > 0, 'Unknown sizes still reserve space')
})

test('only a few lone emoji are large', () => {
  for (const text of ['😍', '🎉🎉', '👩‍👩‍👧 👍🏽', '🇮🇷', '❤️']) assert.ok(isLargeEmoji(text), text)
  for (const text of ['', ' ', '😀😀😀😀', 'ok 👍', '123', '#', 'سلام'])
    assert.ok(!isLargeEmoji(text), JSON.stringify(text))
})
