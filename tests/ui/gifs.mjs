// The Tenor picker: native tiles, more results while scrolling, sending with one click, recent and saved
// GIFs, and everything that was shown once available without a connection.
// Runs against the local fixture. Set DRIFTCALL_SCREENSHOTS to an existing folder for review sheets.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { executablePath } from './browser.mjs'

const browser = await chromium.launch({ executablePath, headless: true, args: ['--mute-audio'] })
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false, ws: false, watch: null },
  logLevel: 'error',
})
const art = [0, 3, 7, 12, 18, 25].map((i) =>
  readFileSync(new URL(`../../src/expressions/gif-${i}.gif`, import.meta.url)).toString('base64'),
)

try {
  await server.listen()
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  const context = await browser.newContext({
    viewport: { width: 1600, height: 800 },
    serviceWorkers: 'block',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  page.setDefaultNavigationTimeout(30000)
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
  const harness = (key) => page.evaluate((k) => window.__harness[k] ?? [], key)
  const picker = $('.dc-expressions')
  const tiles = picker.locator('.dc-tenor-tile')
  const start = async (offline = false) => {
    await page.goto(origin + '/tests/ui/index.html')
    await $('.dc-row').first().waitFor()
    await page.evaluate(
      ({ art, offline }) => Object.assign(window.__harness, { tenorArt: art, tenorDown: offline }),
      { art, offline },
    )
  }
  const openPicker = async () => {
    await $('.dc-input-row').getByRole('button', { name: /GIF/ }).first().click()
    await picker.waitFor()
  }
  const drawn = () =>
    page.waitForFunction(() => {
      const view = document.querySelector('.dc-tenor-surface').getBoundingClientRect()
      const cards = [...document.querySelectorAll('.dc-tenor-card')].filter((el) => {
        const box = el.getBoundingClientRect()
        return box.bottom > view.top && box.top < view.bottom
      })
      return cards.length > 3 && cards.every((el) => el.querySelector('img')?.naturalWidth > 1)
    })

  await start()
  await page.waitForTimeout(300)
  assert.deepEqual(await harness('tenorSearches'), [], 'Nothing goes to Tenor before the picker is used')
  await openPicker()
  await drawn()
  await shot('tenor')
  assert.equal((await harness('tenorSearches'))[0], '', 'The picker opens with trending GIFs')
  const box = await picker.locator('.dc-tenor-surface').boundingBox()
  const first = await tiles.first().boundingBox()
  assert.ok(first.x >= box.x && first.x + first.width * 3 <= box.x + box.width + 1, 'Three columns fit')

  // More GIFs arrive below without moving the ones on screen.
  const places = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.dc-tenor-grid > div')].map((column) =>
        [...column.children].slice(0, 5).map((el) => el.querySelector('button').title),
      ),
    )
  const before = await places()
  await picker.locator('.dc-tenor-surface').evaluate((el) => (el.scrollTop = 300))
  await page.waitForFunction(() => document.querySelectorAll('.dc-tenor-card').length >= 40)
  await picker.locator('.dc-tenor-surface').evaluate((el) => (el.scrollTop = 900))
  await drawn()
  assert.deepEqual(await places(), before)
  assert.equal((await harness('tenorSearches'))[1], 'more trending')
  const names = await tiles.evaluateAll((all) => all.map((el) => el.title))
  assert.equal(new Set(names).size, names.length, 'No GIF is listed twice')

  // Search while typing. Persian works like any other word.
  const search = picker.getByRole('textbox', { name: 'Search Tenor GIFs' })
  await search.fill('خنده')
  await button('Send خنده 1', picker).waitFor()
  await drawn()
  await shot('tenor-search')
  assert.ok(!(await harness('tenorSearches')).includes('خن'), 'Unfinished words are not searched')
  await search.fill('nothing')
  await picker.getByRole('alert').filter({ hasText: 'No GIFs found' }).waitFor()
  await picker.getByRole('button', { name: 'happy', exact: true }).click()
  await button('Send happy 2', picker).waitFor()
  assert.equal(await search.inputValue(), 'happy')

  // The star keeps a GIF in the personal library and removes it again.
  const card = picker.locator('.dc-tenor-card', { has: button('Send happy 2') })
  const star = card.locator('.dc-tenor-card-star')
  await card.hover()
  await star.click()
  await page.waitForFunction(() => document.querySelector('.dc-tenor-card-star[aria-pressed="true"]'))
  await button('My GIFs', picker).click()
  await button('Send happy 2', picker).waitFor()
  await button('Tenor', picker).click()
  await search.fill('happy')
  await card.hover()
  await page.waitForFunction(() => document.querySelector('.dc-tenor-card-star[aria-pressed="true"]'))
  await star.click()
  await page.waitForFunction(() => !document.querySelector('.dc-tenor-card-star[aria-pressed="true"]'))

  // One click sends. The MP4 that Tenor serves plays as a silent loop in the chat.
  const video = await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 240 })
    const ctx = canvas.getContext('2d')
    const type = 'video/mp4'
    if (!MediaRecorder.isTypeSupported(type)) return false
    // The first recordings of a new browser can be empty while its encoder starts.
    for (let attempt = 0; attempt < 8; attempt++) {
      const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: type })
      const parts = []
      recorder.ondataavailable = (e) => parts.push(e.data)
      const done = new Promise((resolve) => (recorder.onstop = resolve))
      recorder.start()
      for (let i = 0; i < 18; i++) {
        ctx.fillStyle = `hsl(${i * 20} 70% 50%)`
        ctx.fillRect(0, 0, 320, 240)
        await new Promise((resolve) => setTimeout(resolve, 33))
      }
      recorder.stop()
      await done
      const bytes = new Uint8Array(await new Blob(parts).arrayBuffer())
      if (bytes.length < 2000) continue
      window.__harness.tenorVideo = bytes
      return true
    }
    return false
  })
  await $('.dc-input-row textarea').fill('my draft')
  await button('Send happy 3', picker).click()
  await picker.waitFor({ state: 'detached' })
  const sent = $('.dc-row.dc-own').last()
  await sent.locator(video ? 'video' : 'img').waitFor()
  const call = await page.evaluate(() => window.__harness.calls.findLast((c) => c.action === 'send').body)
  assert.equal(call.file.name, video ? 'gif-happy-3.mp4' : 'Tenor-happy-3.gif')
  assert.equal(call.text, '')
  assert.equal(await $('.dc-input-row textarea').inputValue(), 'my draft', 'The draft stays')
  if (video)
    assert.deepEqual(
      await sent
        .locator('video')
        .evaluate((el) => ({ muted: el.muted, loop: el.loop, width: el.videoWidth, height: el.videoHeight })),
      { muted: true, loop: true, width: 320, height: 240 },
    )
  // A clip plays only while somebody can see it, because each playing clip keeps a decoder busy.
  if (video) {
    const plays = (wanted) =>
      page.waitForFunction(
        (on) => [...document.querySelectorAll('.dc-row.dc-own video')].at(-1).paused !== on,
        wanted,
      )
    await plays(true)
    for (const [hide, show] of [
      [
        () => document.documentElement.setAttribute('data-art-paused', ''),
        () => document.documentElement.removeAttribute('data-art-paused'),
      ],
      [
        () => ([...document.querySelectorAll('.dc-row.dc-own video')].at(-1).style.translate = '0 -4000px'),
        () => ([...document.querySelectorAll('.dc-row.dc-own video')].at(-1).style.translate = ''),
      ],
    ]) {
      await page.evaluate(hide)
      await plays(false)
      await page.evaluate(show)
      await plays(true)
    }
  }
  await page.waitForTimeout(300)
  await shot('tenor-sent')
  console.log('Tenor GIFs are browsed, searched, saved and sent inside Lucid')

  // After a restart everything seen before opens from this PC, even without a connection.
  await start(true)
  await openPicker()
  await drawn()
  assert.deepEqual(await harness('tenorSearches'), [], 'Saved results open without a request')
  await button('Recent', picker).click()
  await button('Send happy 3', picker).waitFor()
  assert.equal(await tiles.count(), 1)
  await page.waitForFunction(() => document.querySelector('.dc-tenor-card img')?.naturalWidth > 1)
  await shot('tenor-recent')
  await button('Send happy 3', picker).click()
  await picker.waitFor({ state: 'detached' })
  await $('.dc-row.dc-own')
    .last()
    .locator(video ? 'video' : 'img')
    .waitFor()
  assert.deepEqual(await harness('tenorMedia'), [], 'Nothing is downloaded a second time')
  await openPicker()
  await search.fill('unseen words')
  await picker.getByRole('alert').filter({ hasText: 'Tenor could not load' }).waitFor()
  await shot('tenor-offline')
  await page.evaluate(() => (window.__harness.tenorDown = false))
  await button('Try again', picker).click()
  await button('Send unseen words 1', picker).waitFor()

  // Results from another day are shown at once and renewed for the next time.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('driftcall-tenor', 1)
        open.onsuccess = () => {
          const read = open.result.transaction('blobs').objectStore('blobs').get('search:')
          read.onsuccess = async () => {
            const saved = JSON.parse(await read.result.text())
            saved.at -= 864e5
            const write = open.result.transaction('blobs', 'readwrite')
            write.objectStore('blobs').put(new Blob([JSON.stringify(saved)]), 'search:')
            write.oncomplete = resolve
          }
        }
      }),
  )
  await start()
  // Someone who uses the picker finds it ready. The preload starts after a few quiet seconds.
  await page.waitForFunction(() => window.__harness.tenorSearches?.length === 1, undefined, {
    timeout: 15_000,
  })
  await page.waitForTimeout(500)
  assert.deepEqual(await harness('tenorSearches'), [''])
  await openPicker()
  await drawn()
  assert.deepEqual(
    (await harness('tenorSearches')).filter((q) => q === ''),
    [''],
  )
  console.log('GIFs that were shown once open from this PC, also after a restart and offline')

  // The picker fits a small window, and a narrow one gets two columns.
  await page.setViewportSize({ width: 620, height: 560 })
  await page.waitForFunction(() => document.querySelectorAll('.dc-tenor-grid > div').length === 2)
  await page.waitForTimeout(200)
  await shot('tenor-narrow')

  assert.deepEqual(errors, [])
} catch (error) {
  console.error(error)
  if (process.env.DRIFTCALL_SCREENSHOTS)
    await browser
      .contexts()[0]
      ?.pages()[0]
      ?.screenshot({ path: join(process.env.DRIFTCALL_SCREENSHOTS, 'gifs-failed.png') })
  process.exitCode = 1
} finally {
  await browser.close()
  server.httpServer.closeAllConnections()
  await server.close()
}
