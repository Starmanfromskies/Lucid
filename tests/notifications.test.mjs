import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { detectMessageMention, formatMessagePreview, upsertNotification } from '../src/notifications.ts'

const require = createRequire(import.meta.url)
const {
  OVERLAY_MARGIN,
  OVERLAY_WIDTH,
  overlayBounds,
  sanitizePayload,
  upsertDesktopItem,
} = require('../desktop/notifications.cjs')

test('detectMessageMention matches @username, Unicode/multi-word displayName, @everyone/@here and replies', () => {
  const me = { id: 1, username: 'owner', displayName: 'Kai Storm' }
  const persian = { id: 3, username: 'arash', displayName: 'آرش' }

  assert.deepEqual(detectMessageMention('Hey @OWNER can you join?', me), {
    isMention: true,
    isReply: false,
    reason: 'direct-mention',
  })
  assert.deepEqual(detectMessageMention('Ping @Kai Storm right now', me), {
    isMention: true,
    isReply: false,
    reason: 'direct-mention',
  })
  assert.deepEqual(detectMessageMention('سلام @آرش بیا ویس!', persian), {
    isMention: true,
    isReply: false,
    reason: 'direct-mention',
  })
  assert.deepEqual(detectMessageMention('Ready @everyone?', me), {
    isMention: true,
    isReply: false,
    reason: 'everyone',
  })
  assert.deepEqual(detectMessageMention('Look @here please', me), {
    isMention: true,
    isReply: false,
    reason: 'everyone',
  })
  // Email addresses must not false-trigger @username mentions
  assert.deepEqual(detectMessageMention('Email me at foo@owner.com', me), {
    isMention: false,
    isReply: false,
    reason: null,
  })
  // Replies to the signed-in user are flagged as reply mentions
  assert.deepEqual(detectMessageMention('Sounds good!', me, 1), {
    isMention: true,
    isReply: true,
    reason: 'reply',
  })
  assert.deepEqual(detectMessageMention('Sounds good!', me, 2), {
    isMention: false,
    isReply: false,
    reason: null,
  })
})

test('formatMessagePreview formats text, attachments and privacy mode cleanly', () => {
  assert.equal(formatMessagePreview('  hello\n\nworld  '), 'hello world')
  assert.equal(formatMessagePreview('', 'sticker-wave.webp'), 'Sent a sticker')
  assert.equal(formatMessagePreview('', 'emoji-fire.webp'), 'Sent an animated emoji')
  assert.equal(formatMessagePreview('', 'party.gif'), 'Sent a GIF')
  assert.equal(formatMessagePreview('', 'gif-party.mp4'), 'Sent a GIF')
  assert.equal(formatMessagePreview('', 'gif-party.webm'), 'Sent a GIF')
  assert.equal(formatMessagePreview('', 'doc_2026-03-14_18-22-05.mp4'), 'Sent a GIF')
  assert.equal(formatMessagePreview('', 'holiday.mp4'), 'Sent a file · holiday.mp4')
  assert.equal(formatMessagePreview('', 'report.pdf'), 'Sent a file · report.pdf')
  assert.equal(formatMessagePreview('Secret text', undefined, false), 'Sent a new message')
  assert.equal(formatMessagePreview('', 'secret.png', false), 'Sent an attachment')
  const long = formatMessagePreview('a'.repeat(200))
  assert.equal(long.length, 130)
  assert.ok(long.endsWith('…'))
})

test('upsertNotification coalesces channel messages, protects mentions and keeps calls anchored', () => {
  const base = { title: 'Mina', createdAt: 1 }
  let list = []
  list = upsertNotification(list, { ...base, id: 'm1', kind: 'message', channelId: 10, body: 'first' })
  list = upsertNotification(list, { ...base, id: 'm2', kind: 'message', channelId: 10, body: 'second' })
  assert.equal(list.length, 1)
  assert.equal(list[0].id, 'm2')

  // Mention replaces regular message in the same channel, and a subsequent plain message does not erase the mention
  list = upsertNotification(list, { ...base, id: 'm3', kind: 'mention', channelId: 10, body: '@owner hi' })
  assert.equal(list.length, 1)
  assert.equal(list[0].kind, 'mention')
  list = upsertNotification(list, { ...base, id: 'm4', kind: 'message', channelId: 10, body: 'after' })
  assert.equal(list.length, 2)
  assert.ok(list.some((x) => x.id === 'm3'))

  // Persistent call is never evicted when filling beyond maxItems
  list = upsertNotification(
    list,
    { ...base, id: 'call:30', kind: 'call', channelId: 30, persistent: true },
    3,
  )
  list = upsertNotification(list, { ...base, id: 'm5', kind: 'message', channelId: 12 }, 3)
  list = upsertNotification(list, { ...base, id: 'm6', kind: 'message', channelId: 13 }, 3)
  assert.equal(list.length, 3)
  assert.ok(list.some((x) => x.id === 'call:30'))
})

test('desktop overlay bounds anchor cleanly to bottom-right workArea and sanitizePayload strips unsafe fields', () => {
  const bounds = overlayBounds({ x: 0, y: 0, width: 1920, height: 1040 }, 200)
  assert.equal(bounds.width, OVERLAY_WIDTH)
  assert.equal(bounds.height, 200)
  assert.equal(bounds.x, 1920 - OVERLAY_WIDTH - OVERLAY_MARGIN)
  assert.equal(bounds.y, 1040 - 200 - OVERLAY_MARGIN)

  const clamped = overlayBounds({ x: 100, y: 40, width: 1280, height: 700 }, 9999)
  assert.equal(clamped.height, 540)
  assert.equal(clamped.x, 100 + 1280 - OVERLAY_WIDTH - OVERLAY_MARGIN)
  assert.equal(clamped.y, 40 + 700 - 540 - OVERLAY_MARGIN)

  const safe = sanitizePayload({
    id: 'call:30',
    kind: 'call',
    title: 'Mina\x00',
    body: 'is calling',
    avatarImage: 'https://evil.example/pic.png',
    channelId: 30,
  })
  assert.equal(safe.title, 'Mina')
  assert.equal(safe.avatarImage, undefined)
  assert.equal(safe.persistent, true)
  assert.equal(safe.durationMs, 0)

  const dataImg = sanitizePayload({
    kind: 'mention',
    title: 'Alex',
    avatarImage: 'data:image/png;base64,AAAA',
  })
  assert.equal(dataImg.avatarImage, 'data:image/png;base64,AAAA')
  assert.equal(dataImg.persistent, false)

  let desktopList = []
  desktopList = upsertDesktopItem(
    desktopList,
    sanitizePayload({ id: 'a', kind: 'message', channelId: 10, title: 'A' }),
  )
  desktopList = upsertDesktopItem(
    desktopList,
    sanitizePayload({ id: 'b', kind: 'message', channelId: 10, title: 'B' }),
  )
  assert.equal(desktopList.length, 1)
  assert.equal(desktopList[0].id, 'b')
})

test('desktop notification card omits the left accent bar and main process always shows desktop notifications when focused', () => {
  const notifyHtml = readFileSync(fileURLToPath(new URL('../desktop/notify.html', import.meta.url)), 'utf8')
  assert.doesNotMatch(notifyHtml, /\.card::before\b/)
  assert.match(notifyHtml, /padding:\s*13px 14px;/)

  const mainCjs = readFileSync(fileURLToPath(new URL('../desktop/main.cjs', import.meta.url)), 'utf8')
  assert.doesNotMatch(mainCjs, /win\.on\('focus',\s*\(\)\s*=>\s*notifications\.clearAll\(\)\)/)
  const notifyHandler = mainCjs.match(/on\('notify',\s*\([\s\S]*?\n\s*\}\)/)?.[0] ?? ''
  assert.ok(notifyHandler.includes('notifications.show'))
  assert.doesNotMatch(notifyHandler, /isFocused\s*\(\)/)
})
