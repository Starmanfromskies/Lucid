// Watches the Lucid Status Line, the dock and the messages above the conversation frame by frame.
// A change between call states must never jump, and every change must take the same time.
// Also checks that an entrance sound follows a voice entry and never a member who comes online.
import assert from 'node:assert/strict'
import { basename } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { executablePath } from './browser.mjs'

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
  page.setDefaultNavigationTimeout(30000)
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

  // Endless decorations share one clock, so a fast display does not redraw them hundreds of times a second.
  const clock = await page.evaluate(async () => {
    const root = document.documentElement
    const pulse = document.querySelector('.status-line .sl-rest .sl-pulse').getAnimations()[0]
    const watch = async (ms) => {
      const from = pulse.currentTime
      const seen = new Set()
      for (const start = performance.now(); performance.now() - start < ms;)
        seen.add(await new Promise((resolve) => requestAnimationFrame(() => resolve(pulse.currentTime))))
      return { steps: seen.size, passed: pulse.currentTime - from }
    }
    await watch(200)
    const running = await watch(1000)
    // Pausing must hold the brightness. A single frame of the start of the pulse would be a flash.
    const opacity = () => +getComputedStyle(document.querySelector('.status-line .sl-rest .sl-pulse')).opacity
    while (opacity() < 0.6) await new Promise(requestAnimationFrame)
    root.setAttribute('data-inactive', '')
    let dimmest = 1
    for (let i = 0; i < 6; i++) {
      await new Promise(requestAnimationFrame)
      dimmest = Math.min(dimmest, opacity())
    }
    const held = pulse.currentTime
    const resting = await watch(300)
    root.removeAttribute('data-inactive')
    const resumed = await watch(300)
    return { state: pulse.playState, dimmest, running, resting, resumed, jump: pulse.currentTime - held }
  })
  // The styles alone decide what rests. A spinner is no decoration and keeps turning without the focus.
  const spinner = await page.evaluate(async () => {
    const root = document.documentElement
    const el = document.createElement('i')
    el.style.animation = 'dc-turn 1s linear infinite'
    document.body.append(el)
    await new Promise((done) => setTimeout(done, 300))
    root.setAttribute('data-inactive', '')
    const from = el.getAnimations()[0].currentTime
    await new Promise((done) => setTimeout(done, 500))
    const passed = el.getAnimations()[0].currentTime - from
    root.removeAttribute('data-inactive')
    el.remove()
    return passed
  })
  assert.ok(spinner > 350 && spinner < 700, `a spinner without the focus moved ${spinner} ms in 500`)
  assert.equal(clock.state, 'paused', 'the display does not drive the pulse')
  assert.ok(clock.dimmest > 0.5, `losing the focus flashes at ${clock.dimmest}`)
  assert.ok(clock.running.steps > 12 && clock.running.steps < 36, `${clock.running.steps} steps a second`)
  assert.ok(Math.abs(clock.running.passed - 1000) < 200, `${clock.running.passed} ms passed in a second`)
  assert.equal(clock.resting.steps, 1, 'an unfocused window rests')
  assert.ok(clock.resumed.steps > 3 && clock.jump < 450, `resumes after ${clock.jump} ms without a jump`)

  // An animated Portal frame follows the same clock. As an <img> nothing could slow it down or pause it.
  const frame = await page.evaluate(async () => {
    const item = {
      id: 'spin',
      section: 'frame',
      label: 'Spin',
      group: 'Test',
      config: { mode: 'asset', scale: 1.5 },
    }
    localStorage.fixtureDrawing =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 150" width="150" height="150"><style>@keyframes spin{to{transform:rotate(360deg)}}#a{transform-origin:75px 75px;animation:spin 1.7s linear infinite}</style><rect id="a" x="65" y="2" width="20" height="30" fill="#f00"/></svg>'
    localStorage.fixturePortal = JSON.stringify({
      revision: 1,
      updatedAt: Date.now(),
      frames: [
        {
          ...item,
          assetId: 'pa_1',
          assetUrl: '/portal/asset/pa_1',
          sortOrder: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    })
    const { refreshPortal } = await import('/src/portal.ts')
    await refreshPortal(true)
    const { state, emit } = window.__harness
    const before = state.users[0].decoration
    state.users[0].decoration = 'spin'
    emit({ type: 'state' })
    const root = document.documentElement
    const pause = (ms) => new Promise((done) => setTimeout(done, ms))
    const find = () => document.querySelector('canvas[data-portal-frame="spin"]')
    for (let i = 0; i < 100 && !find(); i++) await pause(50)
    const canvas = find()
    const look = () => canvas.toDataURL()
    const count = async (ms) => {
      const seen = new Set()
      for (const start = performance.now(); performance.now() - start < ms;)
        seen.add(await new Promise((resolve) => requestAnimationFrame(() => resolve(look()))))
      return seen.size
    }
    await pause(300)
    const running = await count(1000)
    root.setAttribute('data-inactive', '')
    await pause(100)
    const resting = await count(400)
    // A frame that appears while everything rests is still drawn.
    state.users[0].decoration = before
    emit({ type: 'state' })
    await pause(300)
    state.users[0].decoration = 'spin'
    emit({ type: 'state' })
    for (let i = 0; i < 100 && !find(); i++) await pause(50)
    await pause(300)
    const late = find()
    const pixels = late.getContext('2d').getImageData(0, 0, late.width, late.width).data
    const drawn = pixels.some((value) => value > 0)
    const sharp = late.width === Math.round(late.clientWidth * devicePixelRatio)
    root.removeAttribute('data-inactive')
    state.users[0].decoration = before
    delete localStorage.fixturePortal
    delete localStorage.fixtureDrawing
    emit({ type: 'state' })
    return {
      running,
      resting,
      drawn,
      sharp,
      images: document.querySelectorAll('img.af-portal-img').length,
    }
  })
  assert.ok(
    frame.running > 12 && frame.running < 36,
    `a Portal frame was drawn ${frame.running} times a second`,
  )
  assert.equal(frame.resting, 1, 'a Portal frame rests without the focus')
  assert.ok(frame.drawn, 'a Portal frame that appears at rest is drawn')
  assert.ok(frame.sharp && frame.images === 0, 'a Portal frame has the pixels of the display')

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
  for (const { state, jump } of line.result) {
    assert.ok(jump < 0.12, `${state} jumps by ${jump.toFixed(2)}`)
    assert.ok(jump > 0.01, `${state} stands still`)
  }
  assert.deepEqual(line.times, ['0.7s 0s'])
  const moved = line.result.filter((s) => s.settled)
  assert.equal(moved.length, 4)
  for (const { state, settled } of moved)
    assert.ok(settled > 500 && settled < 900, `${state} settles after ${Math.round(settled)} ms`)

  // Neighbours glide when a call starts or ends and when a message opens above the conversation.
  // With `line` it watches until the dock shows that state, at most ten seconds, and then for `ms` more.
  // The first call loads the encryption worker, which takes longer on a slow PC.
  const glide = (selector, axis, action, ms, line) =>
    page.evaluate(
      async ([selector, axis, action, ms, line]) => {
        const reached = () => !line || document.querySelector('.ld-dock').dataset.line === line
        const place = () => document.querySelector(selector).getBoundingClientRect()[axis]
        const from = place()
        if (action.click) document.querySelector(action.click).click()
        if (action.emit) window.__harness.emit(action.emit)
        const start = performance.now()
        let since = reached() ? start : 0
        let last = from
        let at = start
        let step = 0
        while (since ? performance.now() - since < ms : performance.now() - start < 10000) {
          await new Promise(requestAnimationFrame)
          const now = performance.now()
          const next = place()
          step = Math.max(step, Math.abs(next - last) / Math.max(1, (now - at) / 16.7))
          last = next
          at = now
          if (!since && reached()) since = now
        }
        return { moved: Math.abs(last - from), step }
      },
      [selector, axis, action, ms, line],
    )
  const mic = '.ld-dock [aria-label="Toggle microphone"]'
  const joined = await glide(mic, 'x', { click: '[data-channel-id="11"]' }, 1100, 'connected')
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
