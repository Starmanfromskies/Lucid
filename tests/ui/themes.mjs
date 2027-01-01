// Opens every main screen of the local fixture and repaints it with each app theme. A surface that keeps
// the default charcoal, an accent that stays lime, or text that loses contrast fails the run.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { executablePath } from './browser.mjs'

const shots = process.env.DRIFTCALL_SCREENSHOTS
// Text that is decorative, drawn on artwork or deliberately dimmed while it is unavailable.
const ignored =
  '.pc-cover, .pc-card, .pc-view, .member-menu, .role-badge, .dc-name-styled, .ap-size-chat b, .avatar, .launch, ' +
  ':disabled, [aria-disabled="true"], .portal-new-badge, option'
// Colors that belong to a person, a preview or a video rather than to the window.
const personal =
  '.avatar, .member-avatar, .pc-card, .st-profile-card, .dc-display, .ap-mini, .pc-palettes, .pc-names button > *, ' +
  '.vc-tag, .vc-tile video, .role-badge'

// Runs in the page. Returns the surfaces and text of the current screen with resolved colors.
function collect([ignored, personal]) {
  const ctx = (window.__paint ??= Object.assign(document.createElement('canvas'), {
    width: 1,
    height: 1,
  }).getContext('2d', { willReadFrequently: true }))
  const cache = (window.__colors ??= new Map())
  const rgba = (value) => {
    let out = cache.get(value)
    if (!out) {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = value
      ctx.fillRect(0, 0, 1, 1)
      const d = ctx.getImageData(0, 0, 1, 1).data
      cache.set(value, (out = [d[0], d[1], d[2], d[3] / 255]))
    }
    return out
  }
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1)
  const name = (el) => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''
    return el.tagName.toLowerCase() + (cls && '.' + cls)
  }
  const surfaces = []
  const texts = []
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest(personal) || el.matches('input[type="range"], input[type="checkbox"]')) continue
    const box = el.getBoundingClientRect()
    if (box.width < 2 || box.height < 2) continue
    if (box.bottom <= 0 || box.right <= 0 || box.top >= innerHeight || box.left >= innerWidth) continue
    const style = getComputedStyle(el)
    if (style.visibility === 'hidden' || style.display === 'none') continue
    if (!el.checkVisibility({ opacityProperty: true })) continue
    const entry = { el: name(el), where: el.parentElement ? name(el.parentElement) : '' }
    if (!(el instanceof SVGElement) || el.tagName === 'svg')
      surfaces.push({
        ...entry,
        bg: rgba(style.backgroundColor),
        image: /gradient/.test(style.backgroundImage) ? style.backgroundImage : '',
        border: parseFloat(style.borderTopWidth) > 0 ? rgba(style.borderTopColor) : [0, 0, 0, 0],
        ink: rgba(style.color),
        shadow: style.boxShadow === 'none' ? '' : style.boxShadow,
      })
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim())
    if (!own || el.closest(ignored)) continue
    let alpha = 1
    let layers = []
    let artwork = false
    for (let node = el; node; node = node.parentElement) {
      const s = node === el ? style : getComputedStyle(node)
      alpha *= Number(s.opacity)
      if (/url\(|gradient/.test(s.backgroundImage) && !node.matches('.workspace, #root, body')) artwork = true
      const bg = rgba(s.backgroundColor)
      if (bg[3] > 0) layers.push(bg)
      if (bg[3] === 1) break
    }
    if (artwork || alpha < 0.99) continue
    let base = [20, 21, 25, 1]
    for (const layer of layers.reverse()) base = over(layer, base)
    const ink = over(rgba(style.color), base)
    const lum = (c) =>
      [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => {
        const v = c[i] / 255
        return sum + k * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      }, 0)
    const [a, b] = [lum(ink), lum(base)].sort((x, y) => y - x)
    texts.push({
      ...entry,
      text: el.textContent.trim().slice(0, 28),
      ratio: Math.round(((a + 0.05) / (b + 0.05)) * 100) / 100,
      large:
        parseFloat(style.fontSize) >= 24 || (parseFloat(style.fontSize) >= 18.6 && style.fontWeight >= 700),
    })
  }
  return { surfaces, texts }
}

const near = (a, b, d = 3) => a.every((v, i) => Math.abs(v - b[i]) <= (i === 3 ? 0.02 : d))
const charcoal = ([r, g, b, a]) =>
  a > 0.6 && Math.max(r, g, b) <= 82 && Math.max(r, g, b) - Math.min(r, g, b) <= 14
const pitch = ([r, g, b]) => Math.max(r, g, b) <= 15
const lime = ([r, g, b, a]) =>
  a > 0.02 && g > r && r > b && g - b > 0.3 * g && (g - r) / (g - b || 1) > 0.25 && g > 60

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
})
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false, ws: false, watch: null },
  logLevel: 'error',
})
const problems = new Map()
const errors = []
const covered = []
try {
  await server.listen()
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  const url = origin + '/tests/ui/index.html'

  async function open(viewport, query = '', init, arg) {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.setDefaultNavigationTimeout(30000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    )
    await page.routeWebSocket('**/*', (socket) =>
      new URL(socket.url()).searchParams.has('token')
        ? socket.send(JSON.stringify({ type: 'connected' }))
        : socket.close(),
    )
    if (init) await page.addInitScript(init, arg)
    await page.goto(url + query, { timeout: 30000 })
    await page.locator('.dc-row').first().waitFor({ timeout: 15000 })
    await page.addStyleTag({
      content: '*,*::before,*::after{transition:none!important;caret-color:transparent!important}',
    })
    return page
  }

  const themes = await (async () => {
    const page = await open({ width: 1000, height: 660 })
    const list = await page.evaluate(async () => (await import('/src/themes.ts')).appThemes)
    await page.context().close()
    return list
  })()

  // Paint one theme exactly as the app does, then read the screen.
  const paint = (page, theme) =>
    page.evaluate(async (t) => (await import('/src/themes.ts')).paintTheme(t), theme)
  async function audit(page, screen) {
    // Panels fill in over several frames on a busy PC. Start when two reads in a row have the same shape.
    const parts = async () => (await page.evaluate(collect, [ignored, personal])).surfaces.length
    for (let before = -1, now = await parts(), n = 0; before !== now && n < 20; n++) {
      await page.waitForTimeout(150)
      before = now
      now = await parts()
    }
    const states = []
    for (const theme of themes) {
      await paint(page, theme)
      states.push({ theme, ...(await page.evaluate(collect, [ignored, personal])) })
      if (shots) await page.screenshot({ path: join(shots, theme.id + '--' + screen + '.png') })
    }
    await paint(page, themes[0])
    covered.push(screen)
    const note = (kind, item, detail) => {
      const key = kind + ' ' + item.where + ' > ' + item.el
      if (!problems.has(key)) problems.set(key, screen + ': ' + detail)
    }
    const [plain, ...rest] = states
    // Live content can add or drop a node between two reads. Compare only screens with the same shape.
    const same = rest.filter((s) => s.surfaces.length === plain.surfaces.length)
    assert.ok(same.length > rest.length / 2, screen + ' keeps changing')
    plain.surfaces.forEach((item, i) => {
      const values = (key) => same.map((s) => s.surfaces[i][key])
      const stuck = (key) => values(key).every((v) => near(v, item[key]))
      if (charcoal(item.bg) && !pitch(item.bg) && stuck('bg'))
        note('charcoal', item, item.bg.slice(0, 3).join())
      if (lime(item.bg) && stuck('bg')) note('lime background', item, item.bg.join())
      if (lime(item.border) && stuck('border')) note('lime border', item, item.border.join())
      if (lime(item.ink) && stuck('ink')) note('lime text', item, item.ink.join())
      for (const key of ['image', 'shadow'])
        if (/181, 243, 105/.test(item[key]) && values(key).every((v) => v === item[key]))
          note('lime ' + key, item, item[key].slice(0, 60))
    })
    for (const { theme, texts } of states)
      for (const t of texts) {
        const floor = t.large ? 3 : 4.5
        if (t.ratio >= floor) continue
        const before = plain.texts.find((p) => p.el === t.el && p.where === t.where && p.text === t.text)
        // A label that is already soft in the default colors may stay soft, but a theme may not dim it further.
        if (before && before.ratio < floor && t.ratio >= before.ratio - 0.35) continue
        note('contrast', t, theme.id + ' ' + t.ratio + ' "' + t.text + '"')
      }
  }

  async function chatAndDialogs() {
    const page = await open({ width: 1180, height: 760 })
    const $ = (s) => page.locator(s)
    const button = (name, root = page) => root.getByRole('button', { name, exact: true })
    const escape = () => page.keyboard.press('Escape')
    await $('.dc-row').first().hover()
    // The seen count arrives a moment after the time.
    await $('.dc-when [aria-label]').waitFor()
    await audit(page, 'chat')
    await $('.dc-menu-button').click()
    await audit(page, 'chat-menu')
    await escape()
    await $('.dc-row').first().click({ button: 'right' })
    await audit(page, 'message-menu')
    await escape()
    for (const title of ['Stickers', 'GIFs', 'Emoji']) {
      await $('.dc-composer').getByTitle(title, { exact: true }).click()
      await audit(page, title.toLowerCase())
      await $('.dc-composer').getByTitle(title, { exact: true }).click()
    }
    await $('.ld-members-tab').click()
    await $('.roster [data-member-id="2"]').waitFor()
    await audit(page, 'members')
    await $('.roster [data-member-id="2"]').click({ button: 'right' })
    await $('.member-menu').waitFor()
    await audit(page, 'member-menu')
    await escape()
    await $('.ld-rooms-tab').click()
    await $('[data-channel-id="11"]').click({ button: 'right' })
    await page.getByRole('slider', { name: 'Channel volume' }).waitFor()
    await audit(page, 'channel-menu')
    await escape()
    await $('[data-channel-id="12"]').click({ button: 'right' })
    await button('Channel settings').click()
    await audit(page, 'channel-settings')
    await escape()
    await button('Server settings').click()
    await $('.sq-dialog').waitFor()
    await audit(page, 'server-settings')
    await escape()
    await page.getByTitle('Friends and direct messages').click()
    await audit(page, 'friends')
    await page.evaluate(() => window.dispatchEvent(new Event('session-expired')))
    await $('.auth').waitFor()
    await audit(page, 'sign-in')
    await page.context().close()
  }

  async function settings() {
    const page = await open({ width: 1180, height: 1500 })
    const $ = (s) => page.locator(s)
    await page.locator('.ld-self .person').click()
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    for (const tab of await $('.st-tab').all()) {
      await tab.click()
      const label = (await tab.innerText()).toLowerCase().replace(/[^a-z]+/g, '-')
      await page.waitForTimeout(150)
      await audit(page, 'settings-' + label)
    }
    await page.context().close()
  }

  async function profile() {
    const page = await open({ width: 1180, height: 860 })
    const $ = (s) => page.locator(s)
    const button = (name, root = page) => root.getByRole('button', { name, exact: true })
    await page.locator('.ld-self .person').click()
    await button('Settings').click()
    await button('Profile', $('.st-nav')).click()
    await button('Edit profile').click()
    const editor = $('.pc-editor')
    await editor.waitFor()
    for (const tab of await $('.pc-settings nav button').all()) {
      await tab.click()
      const label = (await tab.innerText()).trim().toLowerCase()
      await page.waitForTimeout(120)
      await audit(page, 'profile-' + label)
    }
    await page.context().close()
  }

  async function call() {
    const page = await open({ width: 1280, height: 820 })
    const $ = (s) => page.locator(s)
    const button = (name, root = page) => root.getByRole('button', { name, exact: true })
    await page.evaluate(async () => {
      await import('/tests/ui/sounds.ts')
    })
    await page.getByTitle('Friends and direct messages').click()
    await $('.fr .person[data-member-id="2"]').click()
    await page.locator('.dc-menu-button').click()
    await button('Start a voice call').click()
    await page.waitForFunction(() => window.__harness.answer)
    await page.evaluate(() => {
      window.__harness.answer()
      window.__harness.stream(true)
    })
    await button('Watch stream').waitFor()
    await audit(page, 'call')
    await button('Watch stream').click()
    await page.getByText('Waiting for stream…').waitFor()
    await page.locator('[aria-label="Adjust stream volume"]').click()
    await audit(page, 'stream')
    await page.locator('[aria-label="Audience Tools"]').click()
    await $('[data-audience-prompt="true"]').waitFor()
    await audit(page, 'audience')
    await button('Close', $('[data-audience-prompt="true"]')).click()
    await $('.vc-actions button.share').click()
    await page.getByRole('dialog', { name: 'Share your screen' }).waitFor()
    await audit(page, 'share')
    await button('Counter-Strike 2').click()
    assert.ok(await button('Start streaming').isEnabled())
    await page.getByRole('button', { name: /Displays/ }).click()
    assert.ok(await button('Start streaming').isDisabled(), 'the other tab starts without a choice')
    await button('Screen 2').click()
    await audit(page, 'share-chosen')
    await page.keyboard.press('Escape')
    await page.context().close()
  }

  // Saved choices, picking a theme, custom colors and Portal themes, at the smallest window size.
  async function choices() {
    const portal = {
      revision: 1,
      appThemes: [{ id: 'p1', label: 'Short hex', isNew: true, config: { accent: '#35f', base: '#fff' } }],
    }
    const page = await open(
      { width: 1000, height: 660 },
      '',
      ({ portal }) => {
        if (localStorage.seeded) return
        localStorage.seeded = '1'
        localStorage.theme = '5'
        localStorage.fixturePortal = JSON.stringify(portal)
      },
      { portal },
    )
    const $ = (s) => page.locator(s)
    const css = (name) =>
      page.evaluate((n) => document.documentElement.style.getPropertyValue(n).toLowerCase(), name)
    const saved = (key) => page.evaluate((k) => localStorage.getItem(k), key)
    assert.equal(await saved('theme'), 'sakura-night', 'A retired theme moves to its closest new one')
    assert.equal(await css('--green'), themes.find((t) => t.id === 'sakura-night').accent)

    for (const title of ['GIFs', 'Stickers', 'Emoji']) {
      await $('.dc-composer').getByTitle(title, { exact: true }).click()
      const panel = $(title === 'Emoji' ? '.dc-composer .dc-picker' : '.dc-expressions')
      const [box, chat] = [await panel.boundingBox(), await $('.dc-chat').boundingBox()]
      assert.ok(box.y >= chat.y, title + ' panel stays inside the chat')
      await page.keyboard.press('Escape')
      await panel.waitFor({ state: 'detached' })
    }

    await page.locator('.ld-self .person').click()
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: 'Appearance', exact: true }).click()
    const cards = $('.ap-theme')
    assert.equal(await cards.count(), themes.length + 1)
    for (const theme of themes) {
      await cards.filter({ hasText: theme.name }).first().click()
      assert.equal(await saved('theme'), theme.id)
      assert.equal(await css('--tone'), theme.base)
      assert.equal(await $('.ap-theme[aria-pressed="true"] .ap-name').innerText(), theme.name)
      assert.equal(
        await page.evaluate(() => document.documentElement.hasAttribute('data-tinted')),
        theme.id !== 'lucid',
      )
    }
    // Changing one custom color starts from the theme, so the other one stays as it was.
    const reef = themes.find((t) => t.id === 'deep-reef')
    await cards.filter({ hasText: reef.name }).click()
    await $('.ap-colors input').first().fill('#ffcc00')
    assert.equal(await css('--green'), '#ffcc00')
    const tone = await css('--tone')
    for (const i of [1, 3, 5])
      assert.ok(
        Math.abs(parseInt(tone.slice(i, i + 2), 16) - parseInt(reef.base.slice(i, i + 2), 16)) <= 1,
        'Custom accent keeps the background: ' + tone,
      )
    await $('.ap-colors input').nth(1).fill('#ffffff')
    assert.ok(parseInt((await css('--tone')).slice(1, 3), 16) < 80, 'A white tint stays dark enough to read')
    await page.locator('.ap-reset', { hasText: 'Use Deep Reef colors' }).click()
    assert.equal(await css('--tone'), reef.base)
    await cards.last().click()
    assert.equal(await saved('theme'), 'portal:p1')
    assert.match(await $('.ap-colors input').first().inputValue(), /^#[0-9a-f]{6}$/)
    assert.ok(parseInt((await css('--tone')).slice(1, 3), 16) < 80, 'A white Portal base stays readable')
    await page.reload()
    await $('.dc-row').first().waitFor()
    assert.equal(await saved('theme'), 'portal:p1')
    await page.context().close()
    console.log('Saved themes, custom colors, Portal themes and panel bounds passed')
  }

  // The screens are independent, so each group drives its own page.
  const runs = await Promise.allSettled([chatAndDialogs(), settings(), profile(), call(), choices()])
  for (const run of runs) if (run.status === 'rejected') errors.push(run.reason.stack)
  console.log(themes.length + ' themes checked on ' + covered.length + ' screens: ' + covered.join(', '))
  for (const [key, detail] of [...problems].sort()) console.log(key + '  [' + detail + ']')
  assert.equal(problems.size, 0, problems.size + ' parts of the interface do not follow the theme')
  assert.deepEqual(errors, [])
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await browser.close()
  server.httpServer.closeAllConnections()
  await server.close()
}
