// Photos and GIFs in the chat, the full-window viewer, the saved copies on this PC and the message layout.
// Runs against the local fixture. Set DRIFTCALL_SCREENSHOTS to an existing folder for review sheets.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const executablePath = [
  process.env.DRIFTCALL_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && existsSync(p))
if (!executablePath) throw Error('Set DRIFTCALL_BROWSER to your Chromium executable.')
const browser = await chromium.launch({ executablePath, headless: true, args: ['--mute-audio'] })
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false, ws: false, watch: null },
  logLevel: 'error',
})
const loop = readFileSync(new URL('../../src/expressions/gif-3.gif', import.meta.url)).toString('base64')

try {
  await server.listen()
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  const context = await browser.newContext({
    viewport: { width: 1180, height: 800 },
    serviceWorkers: 'block',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  )
  await context.routeWebSocket('**/*', (socket) =>
    new URL(socket.url()).searchParams.has('token')
      ? socket.send(JSON.stringify({ type: 'connected' }))
      : socket.close(),
  )
  const $ = (s) => page.locator(s)
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const shot = async (name) => {
    if (process.env.DRIFTCALL_SCREENSHOTS)
      await page.screenshot({ path: join(process.env.DRIFTCALL_SCREENSHOTS, name + '.png') })
  }
  const requests = (action) =>
    page.evaluate((a) => (window.__harness.calls || []).filter((c) => c.action === a).length, action)
  const row = (id) => $('[data-message-id="' + id + '"]')
  const url = origin + '/tests/ui/index.html'

  // Adds a conversation with every kind of attachment to #clips.
  const seed = (loop) => {
    const draw = (width, height, hue) => {
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      const ctx = canvas.getContext('2d')
      const sky = ctx.createLinearGradient(0, 0, width, height)
      sky.addColorStop(0, `hsl(${hue} 70% 62%)`)
      sky.addColorStop(1, `hsl(${hue + 70} 55% 26%)`)
      ctx.fillStyle = sky
      ctx.fillRect(0, 0, width, height)
      ctx.fillStyle = '#fff8'
      ctx.beginPath()
      ctx.arc(width * 0.7, height * 0.3, Math.min(width, height) * 0.12, 0, 7)
      ctx.fill()
      ctx.fillStyle = '#0006'
      for (let i = 0; i < 6; i++)
        ctx.fillRect((i * width) / 6, height * (0.55 + 0.07 * ((i * 5) % 4)), width / 6 + 1, height)
      return canvas.toDataURL('image/png').split(',')[1]
    }
    const files = {
      501: ['beach.png', draw(1600, 900, 200)],
      502: ['tower.jpg', draw(700, 1500, 20)],
      504: ['Tenor-dance.gif', loop],
      505: ['sticker-cat.png', draw(192, 192, 300)],
      507: ['tiny.png', draw(40, 30, 120)],
      509: ['notes.pdf', btoa('%PDF-1.4')],
      510: ['setup.png', draw(900, 700, 260)],
    }
    window.__harness.files = Object.fromEntries(Object.entries(files).map(([id, [, data]]) => [id, data]))
    const now = Date.now()
    const add = (id, userId, text, extra = {}) =>
      window.__harness.messages.push({
        id,
        channelId: 12,
        userId,
        text,
        createdAt: now - 864e5 * (id < 503 ? 1 : 0) - (520 - id) * 4e4,
        editedAt: null,
        pinned: false,
        replyTo: null,
        reactions: [],
        file: files[id] ? { name: files[id][0], size: atob(files[id][1]).length } : null,
        ...extra,
      })
    add(500, 2, 'Photos from the weekend')
    add(501, 2, 'از غروب ساحل، قبل از اینکه هوا تاریک بشه')
    add(502, 3, '')
    add(503, 1, 'چه عکسای خوبی! 😍 کجا بود؟', { replyTo: 501 })
    add(504, 3, '', { reactions: [{ emoji: '🔥', userIds: [1, 2] }] })
    add(505, 2, '')
    add(506, 4, '🎉🎉')
    add(507, 4, 'small one')
    add(508, 2, '@owner can you check the notes before tonight? The second page has the new schedule.')
    add(509, 2, '')
    add(510, 1, 'My new setup', { pinned: true, editedAt: now })
    add(511, 1, 'Send me the full version when you have it')
    add(512, 2, 'ok')
  }

  await page.goto(url)
  await $('.dc-row').first().waitFor()
  await page.evaluate(seed, loop)
  await page.evaluate(() => {
    const gate = (name) => new Promise((resolve) => (window.__harness[name] = resolve))
    const newest = gate('openGate')
    const oldest = gate('openOldest')
    window.__harness.fileGate = (id) => (id < 503 ? oldest : newest)
  })
  await $('[data-channel-id="12"]').click()
  await row(512).waitFor()

  // A placeholder keeps the place of a photo until it has arrived, then the photo opens by itself.
  await row(510).locator('.dc-media-wait').waitFor()
  await shot('chat-loading')
  await page.evaluate(() => window.__harness.openGate())
  await row(510).locator('button.dc-media img').waitFor()
  await page.waitForFunction(() => {
    const view = document.querySelector('.dc-feed').getBoundingClientRect()
    return ![...document.querySelectorAll('.dc-media-wait')].some(
      (el) => el.getBoundingClientRect().bottom > view.top,
    )
  })
  // Loading photos keeps the newest message in view.
  await page.waitForFunction(() => {
    const feed = document.querySelector('.dc-feed')
    return feed.scrollHeight - feed.scrollTop - feed.clientHeight <= 1
  })
  assert.equal(await $('.dc-file').count(), 1, 'Only the document is shown as a file')
  await shot('chat-media')

  // Scrolling up reveals older photos. They grow above the reader without moving the messages on screen.
  await $('.dc-feed').hover()
  await $('.dc-feed').evaluate((el) => (el.scrollTop = 620))
  await row(501).locator('.dc-media-wait').waitFor({ state: 'attached' })
  await page.waitForTimeout(120)
  const visible = () =>
    page.evaluate(() => {
      const top = document.querySelector('.dc-feed').getBoundingClientRect().top
      const el = [...document.querySelectorAll('[data-message-id]')].find(
        (r) => r.getBoundingClientRect().top >= top,
      )
      return { id: el.dataset.messageId, top: Math.round(el.getBoundingClientRect().top) }
    })
  const before = await visible()
  assert.ok(Number(before.id) > 501, 'The photo is above the messages being read')
  await page.evaluate(() => window.__harness.openOldest())
  await row(501).locator('button.dc-media img').waitFor({ state: 'attached' })
  await page.waitForTimeout(150)
  const after = await visible()
  assert.equal(after.id, before.id)
  assert.ok(
    Math.abs(after.top - before.top) <= 1,
    'A photo loading above moved the messages by ' + (after.top - before.top),
  )
  // The same holds while the reader scrolls: only the scrolling moves the messages.
  const scrolled = await page.evaluate(async () => {
    const feed = document.querySelector('.dc-feed')
    const top = () => document.querySelector('[data-message-id="503"]').getBoundingClientRect().top
    const from = top()
    feed.scrollTop -= 30
    document.querySelector('[data-message-id="501"]').style.paddingTop = '90px'
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
    const moved = top() - from
    document.querySelector('[data-message-id="501"]').style.paddingTop = ''
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
    return [moved, top() - from]
  })
  assert.ok(
    scrolled.every((n) => Math.abs(n - 30) <= 1.5),
    'Scrolling while a photo loads moved the messages by ' + scrolled,
  )
  await $('.dc-feed').evaluate((el) => (el.scrollTop = 0))
  await page.waitForTimeout(200)
  await shot('chat-media-top')
  const ratio = await row(502)
    .locator('.dc-media')
    .evaluate((el) => el.clientWidth / el.clientHeight)
  assert.ok(Math.abs(ratio - 700 / 1500) < 0.02, 'A tall photo keeps its shape: ' + ratio)
  assert.equal(await row(506).locator('.dc-large').count(), 1, 'Lone emoji are large')
  assert.equal(await row(508).locator('.dc-mentioned').count(), 1, 'A mention is marked')
  assert.ok(
    await row(503).evaluate((el) => {
      const [bubble, feed] = [el.querySelector('.dc-bubble'), el.closest('.dc-history')]
      return bubble.getBoundingClientRect().right > feed.getBoundingClientRect().right - 40
    }),
    'Your own messages are on the right',
  )

  // A quote leads to its message.
  await $('.dc-bottom').click()
  await row(503).locator('.dc-quote').click()
  await row(501).locator('.dc-bubble[data-flash]').waitFor()
  await page.waitForTimeout(700)
  await shot('chat-quote')

  // The viewer covers the window, steps through the photos and GIFs, zooms and closes.
  await row(501).locator('button.dc-media').click()
  const viewer = $('dialog.mv')
  await viewer.locator('.mv-frame img').waitFor()
  await page.waitForTimeout(250)
  await shot('viewer')
  assert.deepEqual(await viewer.boundingBox(), { x: 0, y: 0, width: 1180, height: 800 })
  assert.match(await viewer.locator('.mv-who').innerText(), /Mina[\s\S]*1 of 5/)
  const width = () => viewer.locator('.mv-frame').evaluate((el) => el.getBoundingClientRect().width)
  const fitted = await width()
  assert.ok(fitted > 1000, 'The photo fills the window: ' + fitted)
  await viewer.locator('.mv-frame').click({ position: { x: 300, y: 200 } })
  await page.waitForTimeout(260)
  assert.ok((await width()) > fitted * 1.9, 'A click zooms in')
  const place = () => viewer.locator('.mv-frame').evaluate((el) => el.getBoundingClientRect().x)
  const start = await place()
  await page.mouse.move(600, 400)
  await page.mouse.down()
  await page.mouse.move(480, 400, { steps: 4 })
  await page.mouse.up()
  assert.ok(Math.abs((await place()) - (start - 120)) < 4, 'Dragging moves a zoomed photo')
  await shot('viewer-zoomed')
  await page.keyboard.press('0')
  await page.waitForTimeout(260)
  assert.ok(Math.abs((await width()) - fitted) < 2, 'Zero returns to the whole photo')
  await page.mouse.move(590, 400)
  await page.mouse.wheel(0, -240)
  assert.ok((await width()) > fitted * 1.4, 'The wheel zooms')
  await page.keyboard.press('ArrowRight')
  await viewer.locator('img[alt="tower.jpg"]').waitFor()
  await button('Next', viewer).click()
  await viewer.locator('img[alt="Tenor-dance.gif"]').waitFor()
  await page.waitForTimeout(200)
  await shot('viewer-gif')
  await button('Full screen (F)', viewer).click()
  await page.waitForFunction(() => document.fullscreenElement?.classList.contains('mv-shell'))
  await button('Exit full screen (F)', viewer).click()
  await page.waitForFunction(() => !document.fullscreenElement)
  await page.evaluate(() => {
    window.drift.save = async (name, data) => (window.__harness.savedFile = { name, data })
  })
  await button('Save', viewer).click()
  await page.waitForFunction(() => window.__harness.savedFile)
  assert.deepEqual(await page.evaluate(() => window.__harness.savedFile), {
    name: 'Tenor-dance.gif',
    data: loop,
  })
  await page.keyboard.press('Escape')
  await viewer.waitFor({ state: 'detached' })
  assert.equal(await $('.dc-chat').count(), 1, 'Escape closes only the viewer')
  // A click beside a tall photo closes the viewer too.
  await row(502).locator('button.dc-media').click()
  await viewer.locator('.mv-frame img').waitFor()
  await page.waitForTimeout(250)
  await page.mouse.click(250, 600)
  await viewer.waitFor({ state: 'detached' })
  console.log('Photos open in the chat and full window with zoom, pan, keys, full screen and save')

  // Everything shown once opens from this PC afterwards, also after a restart.
  const downloads = await requests('file')
  assert.equal(downloads, 6, 'Each attachment is downloaded once')
  await page.waitForTimeout(300)
  await page.reload()
  await $('.dc-row').first().waitFor()
  await page.evaluate(seed, loop)
  await page.evaluate(() => (window.__harness.files = {}))
  await $('[data-channel-id="10"]').click()
  await $('[data-channel-id="12"]').click()
  await row(510).locator('button.dc-media img').waitFor()
  await $('.dc-feed').evaluate((el) => (el.scrollTop = 0))
  await row(501).locator('button.dc-media img').waitFor()
  assert.equal(await requests('file'), 0, 'Saved photos and GIFs are not downloaded again')

  // A deleted message takes its saved photo with it, and signing out removes the rest.
  const stored = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          const open = indexedDB.open('driftcall-attachments', 1)
          open.onsuccess = () => {
            const keys = open.result.transaction('meta').objectStore('meta').getAllKeys()
            keys.onsuccess = () => resolve(keys.result)
          }
        }),
    )
  assert.deepEqual(await stored(), ['501', '502', '504', '505', '507', '510'])
  await page.evaluate(() => {
    const list = window.__harness.messages
    list.splice(
      list.findIndex((m) => m.id === 507),
      1,
    )
    window.__harness.emit({ type: 'messages', channelId: 12, messageId: 507, action: 'delete' })
  })
  await row(507).waitFor({ state: 'detached' })
  await page.waitForTimeout(100)
  assert.deepEqual(await stored(), ['501', '502', '504', '505', '510'])
  await page.evaluate(() => window.dispatchEvent(new Event('session-expired')))
  await $('.auth').waitFor()
  await page.waitForTimeout(100)
  assert.deepEqual(await stored(), [])
  console.log('Saved attachments survive a restart and leave with the message or the account')

  // Photos further up are saved while the reader is still at the end of the conversation.
  await page.reload()
  await $('.dc-row').first().waitFor()
  await page.evaluate(seed, loop)
  await page.evaluate(() => {
    const now = Date.now()
    for (let i = 0; i < 80; i++)
      window.__harness.messages.push({
        ...window.__harness.messages.at(-1),
        id: 600 + i,
        text: 'Later message ' + i,
        createdAt: now + i,
      })
  })
  await $('[data-channel-id="12"]').click()
  await row(679).waitFor()
  await page.waitForTimeout(1000)
  assert.equal(await requests('file'), 0, 'Media far above is not loaded at first')
  await page.waitForFunction(
    () => window.__harness.calls.filter((c) => c.action === 'file').length === 6,
    undefined,
    { timeout: 12_000 },
  )
  await page.waitForTimeout(200)
  assert.deepEqual(await stored(), ['501', '502', '504', '505', '507', '510'])
  await $('.dc-feed').evaluate((el) => (el.scrollTop = 0))
  await row(501).locator('button.dc-media img').waitFor()
  assert.equal(await requests('file'), 6)
  console.log('Older photos and GIFs are ready before the reader scrolls to them')

  assert.deepEqual(errors, [])
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await browser.close()
  server.httpServer.closeAllConnections()
  await server.close()
}
