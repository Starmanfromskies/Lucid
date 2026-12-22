// Watches the Lucid Status Line, the dock and the messages above the conversation frame by frame.
// A change between call states must never jump, and every change must take the same time.
// Also checks that an entrance sound follows a voice entry and never a member who comes online.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { basename } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const executablePath = [
  process.env.DRIFTCALL_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && existsSync(p))
if (!executablePath) throw Error('Set DRIFTCALL_BROWSER to your Chromium executable.')
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false, ws: false, watch: null },
  logLevel: 'error',
})
const browser = await chromium.launch({
  executablePath,
  args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'],
})
try {
  await server.listen()
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  const page = await browser.newPage({
    viewport: { width: 1260, height: 824 },
    reducedMotion: 'no-preference',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  )
  // The fixture page lives in its own folder, so its clip addresses miss the public folder.
  await page.route('**/tests/ui/sounds/*.ogg', (route) =>
    route.fulfill({ path: 'public/sounds/' + basename(new URL(route.request().url()).pathname) }),
  )
  await page.routeWebSocket('**/*', (socket) =>
    new URL(socket.url()).searchParams.has('token')
      ? socket.send(JSON.stringify({ type: 'connected' }))
      : socket.close(),
  )
  await page.goto(origin + '/tests/ui/index.html', { timeout: 30000 })
  await page.locator('.dc-row').first().waitFor({ timeout: 15000 })
  await page.evaluate(() => import('/tests/ui/sounds.ts'))

  // The line itself. The pulse speed differs by state, so only sudden steps count.
  const line = await page.evaluate(async () => {
    const svg = document.querySelector('.status-line')
    const opacity = (el) => {
      let value = 1
      for (let n = el; n !== svg.parentElement; n = n.parentElement) value *= +getComputedStyle(n).opacity
      return value
    }
    const read = () => {
      const paths = [...svg.querySelectorAll('.sl-edge')]
      return {
        faint: opacity(paths[0]),
        bright: opacity(paths[1]),
        glow: opacity(svg.querySelector('.sl-rest .sl-pulse')),
        core: opacity(svg.querySelector('.sl-core')),
        length: parseFloat(getComputedStyle(paths[0]).strokeDasharray) / 100,
      }
    }
    const show = (detail) => dispatchEvent(new CustomEvent('lucid-status-line-preview', { detail }))
    const steps = ['joining', 'connected', 'interrupted', 'connected', 'error', 'idle', 'connected', 'idle']
    show('idle')
    await new Promise((done) => setTimeout(done, 900))
    const result = []
    let last = read()
    let at = performance.now()
    for (const state of steps) {
      show(state)
      const start = performance.now()
      let jump = 0
      let settled = 0
      while (performance.now() - start < 1000) {
        await new Promise(requestAnimationFrame)
        const now = performance.now()
        const next = read()
        const frames = Math.max(1, (now - at) / 16.7)
        for (const key in next) jump = Math.max(jump, Math.abs(next[key] - last[key]) / frames)
        if (Math.abs(next.length - last.length) > 0.0005) settled = now - start
        last = next
        at = now
      }
      result.push({ state, jump, settled })
    }
    const times = new Set()
    for (const el of svg.querySelectorAll('.sl-rest, .sl-ring, .sl-beat, .sl-edge')) {
      const style = getComputedStyle(el)
      times.add(style.transitionDuration.split(', ')[0] + ' ' + style.transitionDelay.split(', ')[0])
    }
    show(null)
    return { result, times: [...times] }
  })
  for (const { state, jump } of line.result) assert.ok(jump < 0.12, `${state} jumps by ${jump.toFixed(2)}`)
  assert.deepEqual(line.times, ['0.7s 0s'])
  const moved = line.result.filter((s) => s.settled)
  assert.equal(moved.length, 4)
  for (const { state, settled } of moved)
    assert.ok(settled > 500 && settled < 900, `${state} settles after ${Math.round(settled)} ms`)

  // Neighbours glide when a call starts or ends and when a message opens above the conversation.
  const glide = (selector, axis, action, ms) =>
    page.evaluate(
      async ([selector, axis, action, ms]) => {
        const place = () => document.querySelector(selector).getBoundingClientRect()[axis]
        const from = place()
        if (action.click) document.querySelector(action.click).click()
        if (action.emit) window.__harness.emit(action.emit)
        const start = performance.now()
        let last = from
        let at = start
        let step = 0
        while (performance.now() - start < ms) {
          await new Promise(requestAnimationFrame)
          const now = performance.now()
          const next = place()
          step = Math.max(step, Math.abs(next - last) / Math.max(1, (now - at) / 16.7))
          last = next
          at = now
        }
        return { moved: Math.abs(last - from), step }
      },
      [selector, axis, action, ms],
    )
  const mic = '.ld-dock [aria-label="Toggle microphone"]'
  const joined = await glide(mic, 'x', { click: '[data-channel-id="11"]' }, 1100)
  assert.equal(await page.locator('.ld-dock').getAttribute('data-line'), 'connected')
  await page.locator('.ld-dock').getByRole('button', { name: 'Leave call', exact: true }).waitFor()
  const left = await glide(mic, 'x', { click: '.ld-dock [aria-label="Leave call"]' }, 1100)
  assert.equal(await page.locator('.ld-dock').getAttribute('data-line'), 'idle')
  assert.equal(await page.locator('.ld-dock [aria-label="Leave call"]').count(), 0)
  for (const m of [joined, left])
    assert.ok(m.moved > 20 && m.step < 20, `microphone moves ${m.moved} px in steps of ${m.step} px`)

  // Servers before 1.0.47 also announce members who come online or join. Those have no channel.
  const sounds = () => page.evaluate(() => window.__harness.starts.length)
  const before = await sounds()
  const entrance = { type: 'entrance', serverId: 1, soundId: 'car-01' }
  const online = await glide('.ld-panes', 'y', { emit: { ...entrance, userId: 3 } }, 600)
  assert.equal(online.moved, 0)
  assert.equal(await page.locator('.entrance-strip').count(), 0)
  assert.equal(await sounds(), before)
  const entered = await glide('.ld-panes', 'y', { emit: { ...entrance, userId: 2, channelId: 11 } }, 1000)
  assert.ok(entered.moved > 30 && entered.step < 12, `message opens in steps of ${entered.step} px`)
  assert.equal(await page.locator('.entrance-strip').innerText(), 'Mina entered Lounge · V12 Engine Rev')
  await page.waitForFunction((count) => window.__harness.starts.length === count, before + 1)
  await page.locator('.entrance-strip').waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
  console.log('Status Line, dock and message motion and entrance sounds passed')
} finally {
  await browser.close()
  server.httpServer?.closeAllConnections()
  await server.close()
}
