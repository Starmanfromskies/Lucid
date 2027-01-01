// Run against the local Vite fixture only. Neither Electron nor the live chat service is needed.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { PATCH_NOTES } from '../../src/patchNotes.ts'
import { executablePath } from './browser.mjs'

const { version: pkgVersion } = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
)

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
})
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false, ws: false, watch: null },
  logLevel: 'error',
})
try {
  await server.listen()
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  const page = await browser.newPage({
    viewport: { width: 1000, height: 660 },
    reducedMotion: 'no-preference',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(5000)
  // Vite prepares its packages before the first page after a change, which takes longer on a busy PC.
  page.setDefaultNavigationTimeout(30000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.route('**/*', (route) => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    errors.push('Unexpected request outside fixture')
    return route.abort()
  })
  await page.routeWebSocket('**/*', (socket) => {
    const url = new URL(socket.url())
    // Vite can still inject its development client for CSS. Simulate only its
    // loopback handshake so closing a pending socket cannot race page startup.
    if (
      url.origin === origin.replace('http:', 'ws:') &&
      url.pathname === '/' &&
      url.searchParams.has('token')
    ) {
      socket.send(JSON.stringify({ type: 'connected' }))
      return
    }
    return socket.close()
  })
  const $ = (selector) => page.locator(selector)
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const shot = async (name) => {
    if (process.env.DRIFTCALL_SCREENSHOTS)
      await page.screenshot({ path: join(process.env.DRIFTCALL_SCREENSHOTS, name + '.png') })
  }
  const url = origin + '/tests/ui/index.html'
  await page.setViewportSize({ width: 420, height: 310 })
  await page.goto(url + '?intro')
  await page.waitForFunction(() => window.__harness.showMessages)
  assert.equal(await $('.launch').getAttribute('data-phase'), 'loading')
  assert.equal(await $('#root').evaluate((el) => el.inert), true)
  await page.waitForTimeout(650)
  const released = await page.evaluate(() => {
    window.__harness.showMessages()
    return performance.now()
  })
  await $('.launch[data-phase="ready"]').waitFor()
  const first = await $('.launch-phrase').innerText()
  await page.waitForFunction((text) => document.querySelector('.launch-phrase')?.innerText !== text, first)
  await page.waitForTimeout(550)
  await page.evaluate(() => document.body.classList.add('intro-layer'))
  await page.setViewportSize({ width: 1260, height: 824 })
  await page.waitForTimeout(700)
  assert.deepEqual(await $('.launch').boundingBox(), { x: 420, y: 257, width: 420, height: 310 })
  await shot('launch')
  await page.waitForFunction(() => window.__harness.finishExpansion)

  await page.waitForTimeout(300)
  assert.equal(await $('.launch-center').evaluate((el) => getComputedStyle(el).opacity), '1')
  const opening = await $('.launch').boundingBox()
  assert.ok(opening.width > 420 && opening.width <= 1260)
  assert.ok(Math.abs(opening.x * 2 + opening.width - 1260) < 1)
  await shot('expanding')
  await page.waitForTimeout(400)
  assert.deepEqual(await $('.launch').boundingBox(), { x: 0, y: 0, width: 1260, height: 824 })
  await page.evaluate(() => document.body.classList.remove('intro-layer'))
  await page.evaluate(() => window.__harness.finishExpansion())
  await $('.launch').waitFor({ state: 'detached' })
  const delay = (await page.evaluate(() => window.__harness.expanded)) - released
  assert.ok(delay >= 4990 && delay < 7500, 'Delay after initial history in ms ' + delay)
  assert.equal(await $('#root').evaluate((el) => el.inert), false)
  console.log('Launch hold after initial history', Math.round(delay), 'ms')
  // Regression: launching with chat pane closed (chatOpen=false) must still signal ready instead of hanging on splash.
  await page.evaluate(() => localStorage.setItem('chatOpen', 'false'))
  await page.setViewportSize({ width: 420, height: 310 })
  await page.goto(url + '?intro')
  await $('.launch[data-phase="ready"]').waitFor({ timeout: 3000 })
  await page.evaluate(() => localStorage.removeItem('chatOpen'))
  console.log('Launch ready with closed chat pane passed')
  // Ten seconds of loading bring the Support button, and its details hold the launch until they are closed.
  await page.goto(url + '?intro')
  await page.evaluate(() => {
    window.drift.openSupport = async () => (window.__harness.supportOpened = true)
  })
  await page.waitForFunction(() => window.__harness.showMessages)
  const help = page.getByRole('button', { name: 'Support', exact: true })
  await page.waitForTimeout(8000)
  assert.equal(await help.isVisible(), false)
  await help.click()
  await page.getByText('@lucid_support', { exact: true }).waitFor()
  await page.waitForTimeout(700)
  await shot('launch-support')
  assert.equal(await $('.launch-support video').evaluate((el) => !el.paused && el.currentTime > 0), true)
  await button('Open Telegram').click()
  assert.equal(await page.evaluate(() => window.__harness.supportOpened), true)
  await page.evaluate(() => window.__harness.showMessages())
  await button('Continue to Lucid').waitFor()
  await page.waitForTimeout(5300)
  assert.equal(await $('.launch').getAttribute('data-phase'), 'ready')
  await button('Continue to Lucid').click()
  await page.waitForFunction(() => window.__harness.finishExpansion)
  await page.evaluate(() => window.__harness.finishExpansion())
  await $('.launch').waitFor({ state: 'detached' })
  console.log('Launch support passed')
  // A locked Linux keyring shows its own screen, then opens the account or the sign-in form.
  await page.setViewportSize({ width: 1000, height: 660 })
  await page.goto(url + '?keyring')
  await page.getByRole('heading', { name: 'Unlock your keyring', exact: true }).waitFor()
  await shot('keyring-locked')
  await page.evaluate(() => window.__harness.answerKeyring('a'.repeat(43)))
  await $('.auth').waitFor({ state: 'detached' })
  await page.goto(url + '?keyring')
  await page.waitForFunction(() => window.__harness.answerKeyring)
  await page.evaluate(() => window.__harness.answerKeyring(''))
  await page.getByRole('heading', { name: 'Welcome back', exact: true }).waitFor()
  await page.goto(url + '?keyring')
  await button('Sign in with password').click()
  await page.getByRole('heading', { name: 'Welcome back', exact: true }).waitFor()
  await page.evaluate(() => window.__harness.answerKeyring('a'.repeat(43)))
  await $('.auth').waitFor({ state: 'detached' })
  console.log('Locked keyring screen, unlock, dismissal and password sign-in passed')
  // Accounts are made on the website. Its link signs in only after a question with the name.
  await page.goto(url + '?signin')
  await button('Sign up').click()
  await page.getByText('Continue in your browser').waitFor()
  assert.equal(await page.evaluate(() => window.__harness.opened), 'https://lucidapp.ir/signup')
  await button('Forgot password?').click()
  await page.getByText('Set it in your browser, then sign in.').waitFor()
  assert.equal(await page.evaluate(() => window.__harness.opened), 'https://lucidapp.ir/forgot')
  await page.keyboard.press('Control+a')
  assert.equal(await page.evaluate(() => getSelection().toString()), '', 'no text of the page is selected')
  await page.evaluate(() => window.__harness.openLink('old'))
  await page.getByText('This link has expired. Sign in with your password.').waitFor()
  await page.evaluate(() => window.__harness.openLink('new'))
  await button('This is not my account').click()
  await page.getByRole('heading', { name: 'Welcome back', exact: true }).waitFor()
  await page.waitForFunction(() => window.__harness.calls.at(-1).action === 'logout')
  await page.evaluate(() => window.__harness.openLink('new'))
  await button('Sign in as nova').waitFor()
  await shot('sign-in-link')
  await button('Sign in as nova').click()
  await $('.auth').waitFor({ state: 'detached' })
  console.log('Sign-up page, expired link, refusal and sign-in by link passed')
  await page.setViewportSize({ width: 1000, height: 660 })
  await page.goto(url)
  await $('.dc-row').first().waitFor()
  await page.waitForFunction(() => window.__harness.tray?.signedIn && window.__harness.trayArt)
  assert.equal(await page.evaluate(() => window.__harness.trayArt.frames.length), 24)
  for (const [action, field, value] of [
    ['mute', 'manualMute', true],
    ['deafen', 'deafened', true],
    ['deafen', 'deafened', false],
    ['mute', 'manualMute', false],
  ]) {
    await page.evaluate((a) => window.__harness.trayAction(a), action)
    await page.waitForFunction(([key, expected]) => window.__harness.tray[key] === expected, [field, value])
  }
  console.log('Pre-call tray microphone and speaker controls passed')
  // The member list starts closed and slides over the conversation.
  await $('.ld-members-tab').click()
  await $('.roster [data-member-id="2"]').waitFor()
  await $('.roster [data-member-id="2"]').click({ button: 'right' })
  assert.match(await $('.roster [data-member-id="2"]').innerText(), /Lucid Kart/)
  assert.match(await $('.roster [data-member-id="4"]').innerText(), /Last online/)
  const userGain = page.getByLabel('User volume')
  await userGain.press('End')
  assert.equal(await userGain.inputValue(), '200')
  await page.keyboard.press('Escape')
  const grip = page.getByRole('separator', { name: 'Channel sidebar width' })
  await grip.press('ArrowRight')
  assert.ok(await $('.sidebar').evaluate((el) => el.offsetWidth >= 206))
  await grip.press('Home')
  const indicators = $('.roster .member-name .clearwave')
  assert.equal(await indicators.count(), await $('.roster .person').count())
  const dots = $('.roster [data-member-id="3"] .clearwave')
  assert.equal(await dots.getAttribute('data-state'), 'muted')
  assert.equal(await dots.locator('rect[height="10"]').count(), 4)
  assert.equal(await $('.speaker .clearwave[data-state="muted"]').count(), 1)
  const wave = $('.roster [data-member-id="2"] .clearwave')
  assert.equal(await wave.getAttribute('data-state'), 'idle')
  await wave.evaluate((el) => (el.dataset.state = 'speaking'))
  assert.equal(
    await wave.evaluate(
      (el) => el.getAnimations({ subtree: true }).filter((a) => a instanceof CSSAnimation).length,
    ),
    4,
  )
  await shot('clearwave')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await wave.evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
  await wave.evaluate((el) => (el.dataset.state = 'idle'))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  console.log('Clearwave indicators, mute dots and reduced motion passed')
  await $('.ld-rooms-tab').click()
  await $('.roster').waitFor({ state: 'detached' })
  await page.evaluate(() => {
    const { messages } = window.__harness
    const event = () =>
      window.dispatchEvent(
        new CustomEvent('drift-event', {
          detail: { type: 'messages', channelId: 10, messageId: 4, action: 'send' },
        }),
      )
    messages.push({ ...messages[0], id: 4, text: 'Only the new row' })
    event()
  })
  await page.getByText('Only the new row', { exact: true }).waitFor()
  assert.equal(
    await page.evaluate(() => window.__harness.calls.findLast((c) => c.action === 'messages').body.after),
    3,
  )
  await page.evaluate(() => {
    const { messages } = window.__harness
    for (let id = 5; id <= 119; id++) messages.push({ ...messages[0], id, text: 'Burst ' + id })
    window.dispatchEvent(
      new CustomEvent('drift-event', {
        detail: { type: 'messages', channelId: 10, messageId: 119, action: 'send' },
      }),
    )
  })
  await page.getByText('Burst 119', { exact: true }).waitFor()
  assert.equal(await $('.dc-row').count(), 119)
  await page.evaluate(() => {
    const { messages } = window.__harness
    messages[1].text = 'Earlier row edited'
    window.dispatchEvent(
      new CustomEvent('drift-event', {
        detail: { type: 'messages', channelId: 10, messageId: 2, action: 'edit' },
      }),
    )
  })
  await page.getByText('Earlier row edited', { exact: true }).waitFor()
  console.log('Incremental fetch, a 115-message burst and an older edit passed')
  await page.reload()
  await page.locator('.ld-self .person').click()
  await button('Settings').click()
  const tabs = $('.st-tab')
  assert.equal(await tabs.count(), 9)
  for (const tab of await tabs.all()) {
    await tab.click()
    const label = await tab.innerText()
    assert.equal(await $('.st-head h2').innerText(), label)
    assert.ok(
      await $('.st-main').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      label + ' overflows',
    )
    if (label === 'Privacy & safety') {
      const sharing = page.getByRole('switch', { name: 'Show what I’m playing' })
      assert.ok(await sharing.isChecked())
      await sharing.click()
      await page.waitForFunction(() => window.__harness.watchGames === null)
      await sharing.click()
      await page.waitForFunction(() => !!window.__harness.watchGames)
      await page.evaluate(() => window.__harness.sample('Lucid Kart'))
      await page.getByText('Play history on this PC · 1').waitFor()
      await page.evaluate(() => window.__harness.sample(''))
    }
    if (label === 'My account') {
      await shot('account')
      const fields = $('.st-form input')
      await fields.nth(0).fill('example-old')
      await fields.nth(1).fill('example-new')
      await fields.nth(2).fill('example-mismatch')
      await button('Change password').click()
      await page.getByText('The new passwords do not match.').waitFor()
      assert.equal(
        await page.evaluate(() => window.__harness.calls.some((c) => c.action === 'password')),
        false,
      )
      await fields.nth(2).fill('example-new')
      await button('Change password').click()
      await page.getByText('Password changed.', { exact: false }).waitFor()
      assert.equal(await fields.first().inputValue(), '')
      // A core before 1.0.50 sends no subscriptions, so the card stays away until one does.
      const code = page.getByLabel('Activation code')
      assert.equal(await code.count(), 0)
      await page.evaluate(() => {
        window.__harness.state.subscriptions = []
        window.__harness.emit({ type: 'state' })
      })
      await page.getByText('You have no active subscription.').waitFor()
      assert.ok(await button('Activate code').isDisabled())
      await code.fill('LUCID-WRONG')
      await button('Activate code').click()
      await page.getByRole('alert').filter({ hasText: 'This code is not valid.' }).waitFor()
      assert.equal(await code.inputValue(), 'LUCID-WRONG')
      await code.fill('LUCID-TEST0-TEST0-TEST0-TEST0')
      await button('Activate code').click()
      await page.getByText('Code accepted. Added 30 days of Pro.').waitFor()
      await page.getByText(/^Active until /).waitFor()
      assert.equal(await code.inputValue(), '')
      await shot('subscription')
    }
    if (label === 'Voice & video') {
      const noise = page.getByLabel('Noise cancellation')
      await noise.selectOption('gtcrn')
      await page.getByLabel('Listening enhancement').selectOption('studio')
      await page.evaluate(async () => {
        await import('/tests/ui/sounds.ts')
        window.__harness.installMonitor()
      })
      await button('Test mic').click()
      await page.waitForFunction(() => document.querySelector('.vc-meter div')?.style.transform)
      await button('Before · Original').click()
      await page.waitForFunction(() => window.__harness.monitor.peak() > 0.18)
      await button('After · Processed').click()
      await page.waitForTimeout(300)
      await shot('voice-processing')
      const mode = page.getByLabel('Listening enhancement')
      await noise.selectOption('rnnoise')
      await mode.selectOption('clarity')
      await noise.selectOption('off')
      await mode.selectOption('off')
      // The reference is a 0.2 peak tone. A stale filter, double playback or
      // complete drop-out must fail even when the controls appear correct.
      await page.waitForFunction(() => Math.abs(window.__harness.monitor.peak() - 0.2) < 0.003)
      await mode.selectOption('clarity')
      await page.waitForTimeout(140)
      assert.ok(await page.evaluate(() => Math.abs(window.__harness.monitor.peak() - 0.2) < 0.003))
      await page.getByLabel('Test path').selectOption('playback')
      await page.waitForFunction(() => window.__harness.monitor.peak() > 0.24)
      await noise.selectOption('dfn3')
      await page.waitForTimeout(120)
      assert.ok(await page.evaluate(() => window.__harness.monitor.peak() > 0.24))
      await button('Before · Original').click()
      await page.waitForFunction(() => Math.abs(window.__harness.monitor.peak() - 0.2) < 0.003)
      await button('After · Processed').click()
      await page.waitForFunction(() => window.__harness.monitor.peak() > 0.24)
      await page.getByLabel('Test path').selectOption('mic')
      await page.waitForFunction(() => {
        const level = window.__harness.monitor.peak()
        return level > 0 && level < 0.15 && !document.body.innerText.includes('Preparing audio…')
      })
      assert.equal(await page.evaluate(() => window.__harness.monitor.tracks.length), 1)
      // Use Chromium's virtual capture, including its real constraints. The
      // old applyConstraints path reported success but left suppression on.
      await noise.selectOption('system')
      const checkFilter = async (count, value) => {
        await page.waitForFunction(
          ([n, expected]) => {
            const tracks = window.__harness.monitor.tracks
            if (tracks.length !== n || tracks.at(-1).readyState !== 'live') return false
            const s = tracks.at(-1).getSettings()
            return (
              s.echoCancellation === false &&
              s.autoGainControl === false &&
              s.noiseSuppression === expected &&
              tracks.slice(0, -1).every((t) => t.readyState === 'ended')
            )
          },
          [count, value],
        )
      }
      await checkFilter(2, true)
      await button('Before · Original').click()
      await checkFilter(3, false)
      await button('After · Processed').click()
      await checkFilter(4, true)
      await button('Stop test').click()
      await page.waitForFunction(() => window.__harness.monitor.tracks.every((t) => t.readyState === 'ended'))
      await page.evaluate(() => window.__harness.monitor.restore())
      assert.deepEqual(await page.evaluate(() => window.__harness.captureModes()), [
        false,
        true,
        false,
        false,
        true,
        true,
      ])
      console.log('Live monitor levels, filter changes, dry/system capture and LiveKit switches passed')
      await button('Revert').click()
      assert.equal(await noise.inputValue(), 'rnnoise')
      assert.equal(await page.getByLabel('Listening enhancement').inputValue(), 'off')
      const smartUpload = page.getByRole('switch', { name: 'Smart voice upload' })
      assert.equal(await smartUpload.getAttribute('aria-checked'), 'true')
      await smartUpload.click()
      assert.equal(await smartUpload.getAttribute('aria-checked'), 'false')
      await button('Revert').click()
      assert.equal(await smartUpload.getAttribute('aria-checked'), 'true')
      await smartUpload.click()
      await page.getByLabel('Push to talk', { exact: true }).check()
      const threshold = page.getByLabel('Microphone threshold')
      await threshold.fill('35')
      await $('.vc-eq-canvas').waitFor()
      await button('Apply changes').click()
      await page.getByText('Changes saved.', { exact: true }).waitFor()
      assert.ok(await page.evaluate(() => JSON.parse(localStorage['driftcall.av']).pushToTalk))
      assert.equal(await page.evaluate(() => JSON.parse(localStorage['driftcall.av']).micThreshold), 35)
      assert.equal(
        await page.evaluate(() => JSON.parse(localStorage['driftcall.av']).smartAudioUpload),
        false,
      )
      await smartUpload.click()
      await button('Apply changes').click()
      await page.getByText('Changes saved.', { exact: true }).waitFor()
      assert.equal(await page.evaluate(() => JSON.parse(localStorage['driftcall.av']).smartAudioUpload), true)
    }
    if (label === 'About') {
      assert.match(await $('.st-about').innerText(), /Beta/)
      const patchCard = $('.st-patch-card')
      await patchCard.waitFor()
      assert.equal(await $('.st-diag-card').count(), 0, 'The Lucid Diagnostic card stays hidden')
      await shot('about-patch-notes')
      const initialPatchText = await patchCard.innerText()
      assert.match(initialPatchText, new RegExp('v' + pkgVersion.replace(/\./g, '\\.')))
      assert.equal(await patchCard.locator('.st-patch-item').count(), 4)
      assert.ok(initialPatchText.includes('v' + PATCH_NOTES[3].version))
      assert.ok(!initialPatchText.includes('v' + PATCH_NOTES[4].version))
      await patchCard.getByRole('button', { name: /earlier updates/i }).click()
      const expandedPatchText = await patchCard.innerText()
      assert.match(expandedPatchText, /v1\.0\.34/)
      assert.match(expandedPatchText, /v1\.0\.22/)
      assert.ok(
        await $('.st-main').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        'About overflows after expanding patch notes',
      )
      await patchCard.getByRole('button', { name: /Show fewer updates/i }).click()
      await page.evaluate(async () => {
        window.__harness.update = { version: '9.0.0', size: 200000 }
        const state = await import('/src/callState.ts')
        state.setInCall(true)
      })
      await button('Check for updates', $('.st-page')).click()
      await button('Install and restart', $('.st-page')).click()
      await button('End call and install').waitFor()
      await button('Cancel', $('.st-page')).click()
      await page.evaluate(async () => {
        ;(await import('/src/callState.ts')).setInCall(false)
      })
    }
    if (label === 'Windows') {
      const login = page.getByRole('switch', { name: 'Open at login' })
      await login.click()
      await page.getByRole('switch', { name: 'Open at login', checked: true }).waitFor()
    }
    if (label === 'Notifications') {
      await page.evaluate(async () => {
        await import('/tests/ui/sounds.ts')
      })
      const choices = page.getByLabel('Choose sound')
      assert.equal(await choices.locator('option').count(), 20)
      await choices.selectOption('stream')
      await button('Preview').click()
      await page.waitForFunction(() => window.__harness.starts.length === 1)
      assert.equal(await page.getByRole('switch', { name: 'In-app notification cards' }).count(), 0)
      await button('Test card').click()
      await page.waitForFunction(() =>
        window.__harness.notifications.some((n) => n.kind === 'mention' && n.id?.startsWith('test:')),
      )
      assert.equal(await $('.ln-card').count(), 0)
      const testNote = await page.evaluate(() =>
        window.__harness.notifications.findLast((n) => n.kind === 'mention' && n.id?.startsWith('test:')),
      )
      assert.equal(testNote.badge, 'MENTIONED YOU')
      assert.equal(testNote.title, 'Alex')
      assert.equal(testNote.forceDesktop, true)
      const volume = page.getByLabel('Sound volume')
      await volume.press('Home')
      assert.ok(await button('Preview').isDisabled())
      await volume.press('End')
      assert.equal(await page.evaluate(() => localStorage.getItem('lucid.sounds')), '100')
      await shot('sounds')
      const mute = page.getByRole('switch', { name: 'Mute #clips' })
      await mute.click()
      assert.equal(await page.evaluate(() => localStorage.getItem('silent:1:12')), 'true')
    }
    if (label === 'Keybinds') {
      await $('.st-key').click()
      await page.keyboard.press('Escape')
      await $('.st-key').click()
      await page.keyboard.press('v')
      assert.equal(await page.evaluate(() => JSON.parse(localStorage['driftcall.av']).pushToTalkKey), 'KeyV')
    }
  }
  console.log('Settings sections, notification storage, key recording and login selection passed')
  await button('Profile', $('.st-nav')).click()
  await button('Edit profile').click()
  const editor = $('.pc-editor')
  await editor.waitFor()
  const choose = (name) => button(name, editor).click()
  const groups = (label) => editor.getByRole('group', { name: label + ' collections' }).getByRole('button')
  async function checkGroups(label, selector, count) {
    const labels = new Set()
    for (const chip of await groups(label).all()) {
      await chip.click()
      for (const key of await editor
        .locator(selector)
        .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))) {
        assert.ok(key && !labels.has(key), key)
        labels.add(key)
      }
      assert.ok(
        await editor.locator('fieldset').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        label + ' overflows',
      )
      if (label === 'Banner')
        assert.equal(await $('.pc-scenes svg[data-scene]').count(), await $(selector).count())
      if (label === 'Frame')
        assert.equal(await $('.pc-frame-grid svg[data-frame]').count(), await $(selector).count())
      if (label === 'Banner effects')
        assert.equal(
          await $('.pc-picks .pc-effect').count(),
          (await $(selector).count()) - Number((await chip.innerText()) === 'Classic'),
        )
    }
    assert.equal(labels.size, count, label)
    console.log(label, labels.size)
  }
  await choose('Artwork')
  assert.equal(await $('.pc-palettes button').count(), 21)
  await page.waitForFunction(() => document.querySelector('.pc-scenes [data-art-paused]'))
  assert.ok(
    await $('.pc-scenes [data-art-paused]')
      .first()
      .evaluate((el) => el.getAnimations({ subtree: true }).every((a) => a.playState === 'paused')),
  )
  const motion = await page.evaluate(() => {
    const root = document.documentElement
    const sample = document.createElement('span')
    sample.className = 'dc-display'
    sample.dataset.style = 'prism'
    sample.dataset.cosmetic = ''
    document.body.append(sample)
    const read = () => sample.getAnimations()[0]?.playState
    const states = [read()]
    for (const attr of ['data-inactive', 'data-art-paused']) {
      root.setAttribute(attr, '')
      states.push(read())
      root.removeAttribute(attr)
      states.push(read())
    }
    sample.remove()
    return states
  })
  assert.deepEqual(motion, ['running', 'paused', 'running', 'paused', 'running'])
  const perfMotion = await page.evaluate(() => {
    const root = document.documentElement
    const slBlur = document.querySelectorAll('.status-line feGaussianBlur').length
    const sl = document.querySelector('.status-line')
    const badge = document.createElement('span')
    badge.className = 'rb-badge'
    badge.dataset.style = 'royal-crown'
    badge.innerHTML = '<span class="rb-sheen"></span><span class="rb-emoji">👑</span>'
    const row = document.createElement('article')
    row.className = 'dc-row'
    row.append(badge)
    document.body.append(row)
    const rowPaused = badge.getAnimations({ subtree: true }).every((a) => a.playState === 'paused')
    document.body.append(badge)
    const activeRunning = badge.getAnimations({ subtree: true }).some((a) => a.playState === 'running')
    root.setAttribute('data-inactive', '')
    const inactiveBadgePaused = badge.getAnimations({ subtree: true }).every((a) => a.playState === 'paused')
    // The shared clock holds the animations of the line, so its styles say what may run.
    const inactiveSlPaused = [...(sl?.querySelectorAll('.sl-pulse') ?? [])].every(
      (el) => getComputedStyle(el).animationPlayState === 'paused',
    )
    root.removeAttribute('data-inactive')
    badge.remove()
    row.remove()
    return { slBlur, rowPaused, activeRunning, inactiveBadgePaused, inactiveSlPaused }
  })
  assert.deepEqual(perfMotion, {
    slBlur: 0,
    rowPaused: true,
    activeRunning: true,
    inactiveBadgePaused: true,
    inactiveSlPaused: true,
  })
  await checkGroups('Banner', '.pc-scenes button', 30)
  await choose('Deep space')
  await choose('Orbital station')
  await shot('artwork')
  await choose('Frames')
  await checkGroups('Frame', '.pc-frame-grid button', 50)
  await choose('Mythic')
  await choose('Spirit Wisps')
  await shot('frames')
  await choose('Effects')
  await checkGroups('Banner effects', '.pc-picks button', 35)
  await checkGroups('Display name', '.pc-names button', 36)
  await choose('Star map')
  await choose('Spectrum')
  await $('.pc-settings fieldset').evaluate((el) => el.scrollTo(0, 0))
  await shot('effects')
  await choose('Entrance')
  assert.ok(
    await editor.locator('fieldset').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    'Entrance overflows',
  )
  await choose('Car Engine')
  await choose('V12 Engine Rev')
  await shot('entrance')
  assert.ok(
    await $('.pc-preview-header + .pc-card').evaluate((el) => el.getAnimations({ subtree: true }).length > 0),
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await editor.evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
  await choose('Save changes')
  await $('.pc-view [data-scene="spacestation"]').waitFor()
  const look = await page.evaluate(() => window.__harness.calls.findLast((c) => c.action === 'profile').body)
  assert.deepEqual(
    [look.scope, look.scene, look.decoration, look.effect, look.nameStyle, look.entranceSound],
    ['global', 'spacestation', 'wisps', 'chart', 'spectrum', 'car-01'],
  )
  await button('Edit profile').click()
  await choose('Artwork')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), choose('Upload banner')])
  await chooser.setFiles({
    name: 'pixel.gif',
    mimeType: 'image/gif',
    buffer: Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'),
  })
  await $('.pc-cover canvas').waitFor()
  assert.equal(await $('.pc-cover .sc-scene').count(), 0)
  await choose('Remove banner')
  await $('.pc-cover [data-scene="spacestation"]').waitFor()
  await choose('Use Horizon')
  await $('.pc-cover .pc-horizon').waitFor()
  await choose('Cancel')
  await button('Close profile').click()
  await page.locator('.ld-self .person').click()
  await button('Settings').click()
  await button('Profile', $('.st-nav')).click()
  await $('.st-profile [data-effect="chart"]').waitFor()
  await page.keyboard.press('Escape')
  await page.getByTitle('Friends and direct messages').click()
  await $('.fr .person.blocked').click()
  await $('.dc-blocked').waitFor()
  assert.equal(await $('.dc-chat textarea, .dc-chat [title="Start a voice call"]').count(), 0)
  await page.getByTitle('The Hangout', { exact: true }).first().click()
  await button('Server settings').click()
  await button('Voice', $('.sq-tabs')).click()
  const selector = page.getByRole('radiogroup', { name: 'Call server' })
  assert.match(await selector.innerText(), /Frankfurt\s+37 ms/)
  assert.match(await selector.innerText(), /Offline node\s+Offline/)
  await selector.getByRole('radio').nth(1).check()
  assert.ok(await button('Save changes', $('.sq-dialog')).isEnabled())
  await shot('call-servers')
  await selector.getByRole('radio').first().check()
  await button('General', $('.sq-tabs')).click()
  assert.equal(await $('.sq-danger .sq-destroy').count(), 0)
  await button('Transfer…').click()
  assert.ok(await button('Transfer ownership').isDisabled())
  await page.keyboard.press('Escape')
  console.log('Save, image priority, reduced motion, blocked DMs and ownership confirmation passed')
  await page.keyboard.press('Escape')
  assert.equal(await $('.channel-settings').count(), 0)
  await $('.ld-rooms-tab').click()
  await $('[data-channel-id="11"]').click({ button: 'right' })
  const channelGain = page.getByRole('slider', { name: 'Channel volume' })
  await channelGain.press('End')
  assert.equal(await channelGain.inputValue(), '200')
  await shot('channel-actions')
  await button('Invite members').click()
  await page.keyboard.press('Escape')
  await button('Move members here').click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await $('[data-channel-id="12"]').click({ button: 'right' })
  await button('Channel settings').click()
  await shot('channel-settings')
  await button('Delete channel').click()
  await button('Cancel').click()
  assert.equal(
    await page.evaluate(() => window.__harness.calls.some((c) => c.action === 'deleteChannel')),
    false,
  )
  await page.keyboard.press('Escape')
  await page.getByTitle('Raid Night', { exact: true }).first().click()
  await button('Server settings').click()
  await button('Delete…').click()
  assert.ok(await button('Delete server').isDisabled())
  await page.getByLabel('Type Raid Night to confirm').fill('Raid Night')
  assert.ok(await button('Delete server').isEnabled())
  await button('Cancel', $('.sq-confirm')).click()
  assert.equal(
    await page.evaluate(() => window.__harness.calls.some((c) => c.action === 'deleteServer')),
    false,
  )
  await page.goto(url + '?standard')
  await page.locator('.ld-self .person').click()
  await button('Settings').click()
  await button('Profile', $('.st-nav')).click()
  await button('Edit profile').click()
  await choose('Frames')
  assert.ok(await button('Royal', editor).isEnabled())
  await choose('Effects')
  assert.ok(await button('Eclipse', editor).isEnabled())
  assert.ok(await button('Prism', editor).isEnabled())
  await choose('Details')
  await editor.locator('input[name=displayName]').fill('آرش علی')
  await editor.locator('select').selectOption('server')
  await choose('Artwork')
  await choose('Cyber')
  await choose('Circuit board')
  await editor.locator('select').selectOption('global')
  await choose('Details')
  assert.equal(await editor.locator('input[name=displayName]').inputValue(), 'آرش علی')
  await editor.locator('select').selectOption('server')
  await choose('Save changes')
  await $('.pc-view').waitFor()
  const scoped = await page.evaluate(
    () => window.__harness.calls.findLast((c) => c.action === 'profile').body,
  )
  assert.deepEqual([scoped.serverId, scoped.scene, scoped.scope], [1, 'circuit', 'server'])
  console.log('Open looks and separate global and server drafts passed')

  // Verify animated role badges and 4-state (enabled/locked/disabled/hidden) APP feature gates
  await page.evaluate(() => {
    window.__harness.state.users[0].role = {
      id: 'founder',
      name: 'Founder',
      badgeStyle: 'royal-crown',
      badgeEmoji: '👑',
      badgeText: 'Founder',
      badgePlacement: 'everywhere',
      badgeSize: 'prominent',
    }
    window.__harness.state.features = {
      'profile.scenes': 'locked',
      'profile.colors': 'disabled',
      'profile.frames': 'hidden',
      'stream.uhd4k': 'locked',
      'stream.qhd1440': 'disabled',
      'stream.fps60': 'hidden',
      'audio.smartUpload': 'locked',
    }
    window.__harness.emit({ type: 'state' })
  })
  await $('.pc-view .rb-badge[data-style="royal-crown"]').waitFor()
  await button('Edit profile').click()
  assert.equal(await editor.getByRole('button', { name: 'Frames', exact: true }).count(), 0)
  await choose('Artwork')
  await editor.getByText('This feature is currently unavailable.').waitFor()
  await editor.locator('.fg-state-locked').waitFor()
  await choose('Cancel')
  await button('Close profile').click()
  await button('Server settings').click()
  await button('Screen sharing', $('.sq-tabs')).click()
  const resSelect = $('.sq-dialog .vc-quality select').nth(0)
  assert.match(await resSelect.innerText(), /🔒 4K · 2160p/)
  assert.match(await resSelect.innerText(), /1440p \(Currently unavailable\)/)
  const fpsSelect = $('.sq-dialog .vc-quality select').nth(1)
  assert.doesNotMatch(await fpsSelect.innerText(), /60 FPS/)
  await page.keyboard.press('Escape')
  await page.locator('.ld-self .person').click()
  await button('Settings').click()
  await $('.st-tab').filter({ hasText: 'Voice & video' }).click()
  assert.ok(await page.getByRole('switch', { name: 'Smart voice upload' }).isDisabled())
  await page.evaluate(() => {
    window.__harness.state.features['audio.smartUpload'] = 'hidden'
    window.__harness.emit({ type: 'state' })
  })
  await page.getByRole('switch', { name: 'Smart voice upload' }).waitFor({ state: 'detached' })
  await button('Close settings').click()
  console.log('Animated role badges and 4-state APP feature gates passed')
  await page.goto(url)
  await $('.dc-row').first().waitFor()
  await page.evaluate(async () => {
    await import('/tests/ui/sounds.ts')
    localStorage.setItem('silent:1:30', 'true')
    window.__harness.state.users[1].voiceId = 30
    window.__harness.emit({ type: 'state' })
  })
  assert.equal(await $('.ln-card').count(), 0)
  assert.equal(await page.evaluate(() => window.__harness.starts.length), 0)
  assert.equal(
    await page.evaluate(() => window.__harness.notifications.some((n) => n.kind === 'call')),
    false,
  )
  await page.evaluate(() => {
    localStorage.removeItem('silent:1:30')
    window.dispatchEvent(new Event('lucid-alerts'))
  })
  await page.waitForFunction(() => window.__harness.starts.some((node) => node.loop))
  await page.waitForFunction(() =>
    window.__harness.notifications.some((n) => n.kind === 'call' && n.id === 'call:30'),
  )
  assert.equal(await $('.ln-card').count(), 0)
  const callNote = await page.evaluate(() =>
    window.__harness.notifications.findLast((n) => n.kind === 'call' && n.id === 'call:30'),
  )
  assert.equal(callNote.badge, 'INCOMING CALL')
  assert.equal(callNote.title, 'Mina')
  assert.equal(callNote.acceptLabel, 'Answer')
  assert.equal(callNote.declineLabel, 'Decline')
  assert.equal(callNote.persistent, true)
  await page.evaluate(() => {
    window.__harness.notificationAction?.({
      id: 'call:30',
      kind: 'call',
      action: 'decline',
      channelId: 30,
    })
  })
  await page.waitForFunction(() => window.__harness.ended === 1)
  assert.ok(await page.evaluate(() => window.__harness.dismissedNotifications.includes('call:30')))
  await page.evaluate(() => {
    window.__harness.state.users[1].voiceId = null
    window.__harness.emit({ type: 'state' })
  })
  // Verify mention & direct message dispatch to desktop overlay (not in-app cards) and click-to-jump IPC
  await page.evaluate(() => {
    localStorage.removeItem('silent:1:12')
    window.__harness.emit({
      type: 'messages',
      action: 'send',
      channelId: 10,
      userId: 2,
      messageId: 900,
      preview: 'Already reading #general right now',
    })
    window.__harness.emit({
      type: 'messages',
      action: 'send',
      channelId: 12,
      userId: 2,
      messageId: 901,
      preview: 'Hey @owner check out this clip!',
    })
    window.__harness.emit({
      type: 'messages',
      action: 'send',
      channelId: 30,
      userId: 2,
      messageId: 902,
      preview: 'سلام! آماده بازی هستی؟',
    })
  })
  await page.waitForFunction(
    () =>
      window.__harness.notifications.some((n) => n.kind === 'mention' && n.channelId === 12) &&
      window.__harness.notifications.some((n) => n.kind === 'message' && n.channelId === 30),
  )
  assert.equal(await $('.ln-card').count(), 0)
  const msgNotes = await page.evaluate(() => ({
    sameChannel: window.__harness.notifications.some((n) => n.channelId === 10),
    mention: window.__harness.notifications.findLast((n) => n.kind === 'mention' && n.channelId === 12),
    dm: window.__harness.notifications.findLast((n) => n.kind === 'message' && n.channelId === 30),
  }))
  assert.equal(msgNotes.sameChannel, false)
  // The page still believes it has the focus, but the desktop shell knows that another program is in front.
  const behind = await page.evaluate(async () => {
    const root = document.documentElement
    root.setAttribute('data-inactive', '')
    window.__harness.emit({
      type: 'messages',
      action: 'send',
      channelId: 10,
      userId: 2,
      messageId: 904,
      preview: 'Are you still there?',
    })
    await new Promise((done) => setTimeout(done, 300))
    root.removeAttribute('data-inactive')
    return {
      page: document.hasFocus(),
      told: window.__harness.notifications.some((n) => n.id === 'msg:10:904'),
    }
  })
  assert.deepEqual(behind, { page: true, told: true })
  assert.equal(msgNotes.mention.badge, 'MENTIONED YOU')
  assert.equal(msgNotes.mention.title, 'Mina')
  assert.equal(msgNotes.dm.badge, 'DIRECT MESSAGE')
  assert.equal(msgNotes.dm.title, 'Mina')
  await page.evaluate((note) => {
    window.__harness.notificationAction?.({
      id: note.id,
      kind: note.kind,
      action: 'open',
      serverId: note.serverId,
      channelId: note.channelId,
      messageId: note.messageId,
    })
  }, msgNotes.mention)
  await page.waitForFunction(() => document.querySelector('.dc-header')?.textContent?.includes('clips'))
  assert.ok(
    await page.evaluate((id) => window.__harness.dismissedNotifications.includes(id), msgNotes.mention.id),
  )
  await page.evaluate((note) => {
    window.__harness.notificationAction?.({
      id: note.id,
      kind: note.kind,
      action: 'open',
      serverId: note.serverId,
      channelId: note.channelId,
      messageId: note.messageId,
    })
  }, msgNotes.dm)
  await page.waitForFunction(() => document.querySelector('.dc-header')?.textContent?.includes('Mina'))
  assert.ok(await page.evaluate((id) => window.__harness.dismissedNotifications.includes(id), msgNotes.dm.id))
  // Verify desktop overlay action IPC opens the requested channel directly
  await page.evaluate(() => {
    window.__harness.notificationAction?.({
      id: 'desktop-test',
      kind: 'mention',
      action: 'open',
      serverId: 1,
      channelId: 10,
    })
  })
  await page.waitForFunction(() => document.querySelector('.dc-header')?.textContent?.includes('general'))
  // Verify opening a channel manually dismisses pending desktop notifications for that channel
  await page.evaluate(() => {
    window.__harness.emit({
      type: 'messages',
      action: 'send',
      channelId: 12,
      userId: 2,
      messageId: 903,
      preview: 'New clip posted',
    })
  })
  await page.waitForFunction(() => window.__harness.notifications.some((n) => n.id === 'msg:12:903'))
  await $('[data-channel-id="12"]').click()
  await page.waitForFunction(() => window.__harness.dismissedNotifications.includes('msg:12:903'))
  await $('[data-channel-id="10"]').click()
  await $('.spaces [title="Friends and direct messages"]').click()
  await $('.fr .person[data-member-id="2"]').click()
  await page.locator('.dc-menu-button').click()
  await button('Start a voice call').click()
  await page.waitForFunction(() => window.__harness.starts.filter((node) => node.loop).length === 2)
  await page.evaluate(() => {
    window.__harness.answer()
  })
  await page.waitForFunction(() => window.__harness.ended === 2)
  await page.evaluate(() => window.__harness.stream(true))
  await button('Watch stream').waitFor()
  // Unjoined stream tile omits the redundant bottom-left LIVE tag and keeps Watch stream fully visible inside the tile.
  assert.equal(await $('.vc-tile.vc-stream-unjoined .vc-tag').count(), 0)
  const unjoinedTileBox = await $('.vc-tile.vc-stream-unjoined').boundingBox()
  const watchBtnBox = await button('Watch stream').boundingBox()
  assert.ok(
    unjoinedTileBox &&
      watchBtnBox &&
      watchBtnBox.y >= unjoinedTileBox.y &&
      watchBtnBox.y + watchBtnBox.height <= unjoinedTileBox.y + unjoinedTileBox.height + 1,
    'Watch stream button must stay completely visible inside unjoined stream tile',
  )
  // Bottom .vc-actions buttons must never overlap each other even in narrow call layouts.
  const actionsOverlap = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('.vc-actions > *')).map((el) =>
      el.getBoundingClientRect(),
    )
    for (let i = 0; i < els.length; i++) {
      for (let j = i + 1; j < els.length; j++) {
        const a = els[i]
        const b = els[j]
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left)
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
        if (overlapX > 1 && overlapY > 1) return true
      }
    }
    return false
  })
  assert.equal(actionsOverlap, false, '.vc-actions buttons must not overlap')
  await shot('stream-unjoined')
  // Room keeps dynacast off for single-layer hardware screen sharing and unsubscribes once on publish.
  assert.deepEqual(await page.evaluate(() => window.__harness.roomOptions), {
    dynacast: false,
    adaptiveStream: false,
  })
  assert.deepEqual(await page.evaluate(() => window.__harness.subCalls), [false])
  await button('Watch stream').click()
  await page.getByText('Waiting for stream…').waitFor()
  // Joining must subscribe cleanly once (even with synchronous TrackSubscribed) and ignore speaker churn.
  await page.evaluate(() => {
    window.__harness.bumpSpeakers()
    window.__harness.bumpSpeakers()
  })
  assert.deepEqual(await page.evaluate(() => window.__harness.subCalls), [false, true])
  await page.locator('[aria-label="Mute stream audio"]').click()
  await page.locator('[aria-label="Unmute stream audio"]').waitFor()
  await page.locator('[aria-label="Adjust stream volume"]').click()
  await page.locator('[aria-label="Stream volume"]').waitFor()
  await page.locator('[aria-label="Open in another window"]').waitFor()
  // StreamDock Audience Tools button is icon-only (red circular highlight, no label text) and prompts
  // for full screen or a new window when clicked in inline non-expanded mode.
  await page.locator('[data-audience-btn="true"] .sd-red-halo').waitFor({ state: 'attached' })
  assert.equal(
    (await page.locator('[data-audience-btn="true"]').innerText()).includes('Audience Tools'),
    false,
  )
  await page.locator('[aria-label="Audience Tools"]').click()
  const audPrompt = page.locator('[data-audience-prompt="true"]')
  await audPrompt.waitFor()
  assert.match(await audPrompt.innerText(), /Open in full screen or a new window to use Audience Tools/)
  await button('Full screen', audPrompt).waitFor()
  await button('Open window', audPrompt).waitFor()
  assert.equal(await page.locator('.aud-palette[role="toolbar"]').count(), 0)
  const promptBounds = await audPrompt.boundingBox()
  const tileBounds = await page.locator('.vc-tile[data-stream-id]').boundingBox()
  assert.ok(
    promptBounds &&
      tileBounds &&
      promptBounds.x >= tileBounds.x &&
      promptBounds.x + promptBounds.width <= tileBounds.x + tileBounds.width + 1,
    'Audience Tools inline prompt must stay within its stream tile',
  )
  await shot('stream-audience-prompt')
  await button('Close', audPrompt).click()
  await audPrompt.waitFor({ state: 'detached' })
  await page.locator('[aria-label="Leave stream"]').click()
  await button('Watch stream').waitFor()
  assert.deepEqual(await page.evaluate(() => window.__harness.subCalls), [false, true, false])
  // A watched stream returns by itself after a reconnect, also when its owner publishes again a
  // little later. A stream that was left stays left.
  await button('Watch stream').click()
  await page.getByText('Waiting for stream…').waitFor()
  await page.evaluate(() => window.__harness.drop())
  await button('Reconnect').click()
  await button('Reconnect').waitFor({ state: 'detached' })
  await page.waitForFunction(() => window.__harness.subCalls.length === 0)
  await page.evaluate(() => window.__harness.answer())
  await page.waitForTimeout(300)
  await page.evaluate(() => window.__harness.stream(true))
  await page.getByText('Waiting for stream…').waitFor()
  assert.equal(await button('Watch stream').count(), 0)
  // LiveKit subscribes to a new publication by default, so a watched one needs no call at all.
  assert.deepEqual(await page.evaluate(() => window.__harness.subCalls), [])
  await page.locator('[aria-label="Leave stream"]').click()
  await button('Watch stream').waitFor()
  await page.evaluate(() => window.__harness.drop())
  await button('Reconnect').click()
  await button('Reconnect').waitFor({ state: 'detached' })
  await page.waitForFunction(() => window.__harness.subCalls.length === 0)
  await page.evaluate(() => window.__harness.answer())
  await page.evaluate(() => window.__harness.stream(true))
  await button('Watch stream').waitFor()
  await page.evaluate(() => window.__harness.stream(false))
  await button('Watch stream').waitFor({ state: 'hidden' })
  // The microphone and the speakers are controlled in the dock only.
  assert.equal(
    await $('.vc-actions')
      .getByTitle(/mute|deafen|soundboard/i)
      .count(),
    0,
  )
  await $('.ld-dock [aria-label="Toggle microphone"]').click()
  await $('.ld-dock [aria-label="Toggle microphone"][aria-pressed="true"]').click()
  await $('.vc-actions [title="Leave voice"]').click()
  await page.waitForFunction(() => window.__harness.starts.length >= 8)
  console.log('Call sounds, incoming dismissal and outgoing answer passed')
  await page.getByTitle('The Hangout', { exact: true }).first().click()
  // Verify Voice Settings app & feature sound mixer (Entrance, Soundboard, Call, Notifications)
  await page.locator('.ld-self .person').click()
  await button('Settings').click()
  await $('.st-tab').filter({ hasText: 'Voice & video' }).click()
  await page.getByText('App & feature sounds').waitFor()
  await page.locator('[aria-label="Entrance sounds volume"]').fill('40')
  await page.locator('[aria-label="Soundboard clips volume"]').fill('75')
  await page.locator('[aria-label="Mute Entrance sounds"]').click()
  await page.locator('[aria-label="Unmute Entrance sounds"]').waitFor()
  await page.locator('[aria-label="Unmute Entrance sounds"]').click()
  await button('Close settings').click()

  // Verify right-click context menus in chat and on messages (including LTR left-aligned items)
  await $('.dc-row').first().click({ button: 'right' })
  await page.locator('.chat-menu[aria-label="Message options"]').waitFor()
  const menuAlign = await page
    .locator('.chat-menu button.chat-menu-item')
    .first()
    .evaluate((el) => {
      const cs = getComputedStyle(el)
      const btnRect = el.getBoundingClientRect()
      const iconRect = el.querySelector('svg')?.getBoundingClientRect()
      return {
        justifyContent: cs.justifyContent,
        direction: cs.direction,
        textAlign: cs.textAlign,
        iconOffset: iconRect ? Math.round(iconRect.left - btnRect.left) : -1,
      }
    })
  assert.notEqual(menuAlign.justifyContent, 'center', 'Chat menu items must not be centered')
  assert.ok(
    menuAlign.iconOffset >= 6 && menuAlign.iconOffset <= 18,
    `Expected left-aligned icon near left edge, got offset ${menuAlign.iconOffset}px`,
  )
  assert.equal(menuAlign.direction, 'ltr', 'Chat menu must be LTR')
  await page.locator('.chat-menu').getByRole('menuitem', { name: 'Copy message text' }).click()
  assert.equal(await page.evaluate(() => window.__harness.copied), 'Who is up for a match tonight?')
  await $('.dc-row').first().click({ button: 'right' })
  await page.locator('.chat-menu').getByRole('menuitem', { name: 'Reply' }).click()
  await $('.dc-context')
    .getByText(/Replying to/)
    .waitFor()
  await button('Cancel reply').click()
  await $('.dc-input-row textarea').click({ button: 'right' })
  await page.locator('.chat-menu[aria-label="Message input options"]').waitFor()
  await page.locator('.chat-menu').getByRole('menuitem', { name: 'Paste' }).click()
  assert.equal(await $('.dc-input-row textarea').inputValue(), 'Who is up for a match tonight?')
  await $('.dc-input-row textarea').fill('')
  await $('.dc-feed').click({ button: 'right', position: { x: 12, y: 12 } })
  await page.locator('.chat-menu[aria-label="Chat options"]').waitFor()
  await page.locator('.chat-menu').getByRole('menuitem', { name: 'Copy channel name' }).click()
  assert.equal(await page.evaluate(() => window.__harness.copied), '#general')
  console.log('Voice sound mixer and chat/message right-click context menus passed')
  await page.evaluate(() => {
    window.__harness.state.servers[0].channels.push({
      id: 15,
      name: 'Sofa',
      type: 'voice',
      topic: '',
      audioBitrate: 64,
    })
    window.__harness.emit({ type: 'state' })
  })
  await $('[data-channel-id="15"]').waitFor()
  await page.evaluate(() => window.__harness.emit({ type: 'inviteVoice', userId: 2, channelId: 11 }))
  await page.waitForFunction(() =>
    window.__harness.notifications.some((n) => n.kind === 'invite' && n.channelId === 11),
  )
  assert.equal(await $('.ln-card').count(), 0)
  const inviteNote = await page.evaluate(() =>
    window.__harness.notifications.findLast((n) => n.kind === 'invite' && n.channelId === 11),
  )
  assert.equal(inviteNote.badge, 'VOICE INVITE')
  assert.equal(inviteNote.title, 'Mina')
  assert.equal(inviteNote.acceptLabel, 'Join voice')
  assert.equal(inviteNote.declineLabel, 'Decline')
  await page.evaluate((note) => {
    window.__harness.notificationAction?.({
      id: note.id,
      kind: 'invite',
      action: 'join',
      serverId: note.serverId,
      channelId: note.channelId,
      userId: note.userId,
    })
  }, inviteNote)
  await $('.vc-call .vc-status:not(.off)').waitFor()
  assert.ok(await page.evaluate((id) => window.__harness.dismissedNotifications.includes(id), inviteNote.id))
  await page.evaluate(() => window.__harness.quality('poor'))
  await $('.vc-smart-pill').waitFor()
  assert.match(await $('.vc-smart-pill').innerText(), /Smart · 48 kbps/)
  await page.evaluate(() => window.__harness.quality('lost'))
  await page.waitForFunction(() => document.querySelector('.vc-smart-pill')?.classList.contains('critical'))
  assert.match(await $('.vc-smart-pill').innerText(), /Smart · 16 kbps/)
  // The server names the limit that ended a stream. A notice for another room is not shown here.
  await page.evaluate(() => {
    window.__harness.emit({ type: 'streamStopped', channelId: 999, height: 720, mbps: 0 })
    window.__harness.emit({ type: 'streamStopped', channelId: 11, height: 1080, mbps: 8 })
  })
  await $('.vc-alert').getByText('Your role allows up to 1080p and 8 Mbps.', { exact: false }).waitFor()
  await $('.vc-alert [title="Dismiss"]').click()
  // The floating member panel stays as the user left it; open it for this check.
  if (!(await $('.roster').isVisible())) await $('.ld-members-tab').click()
  await $('.roster').waitFor()
  assert.ok(await $('.roster').isVisible())
  await shot('voice-roster')
  await button('Toggle members').click()
  await $('.roster').waitFor({ state: 'detached' })
  await button('Toggle members').click()
  await $('.roster').waitFor()
  await page.evaluate(() => window.__harness.emit({ type: 'moveVoice', from: 11, channelId: 15, userId: 2 }))
  await page.waitForFunction(() => document.querySelector('.vc-head strong')?.textContent === 'Sofa')
  assert.ok(await $('.roster').isVisible())
  await $('.vc-actions [title="Leave voice"]').click()
  assert.deepEqual(await page.evaluate(() => window.__harness.audioGraph()), [
    'live',
    'live',
    'live',
    2,
    true,
  ])
  console.log('Voice invitations, move, persistent member list and local LiveKit graph passed')
  if (process.env.DRIFTCALL_SCREENSHOTS) {
    await page.setViewportSize({ width: 1200, height: 1350 })
    await page.evaluate(async () => {
      await import('/tests/ui/catalog.tsx')
    })
    for (const name of ['scenes', 'frames', 'effects']) {
      await page.evaluate((key) => window.showCatalog(key), name)
      await $('.catalog > div').first().waitFor()
      await shot('all-' + name)
    }
  }
  await page.goto(url + '?linux')
  await page.locator('.ld-self .person').click()
  // The route of the connection is for Lucid Diagnostic only.
  assert.equal(await page.getByText(/gateway\.example\.org|relayed|Iran/i).count(), 0)
  await button('Settings').click()
  await $('.st-tab').filter({ hasText: 'Linux' }).click()
  await page.getByText('Start Lucid when you sign in to Linux.').waitFor()
  await $('.st-tab').filter({ hasText: 'About' }).click()
  await page.getByText(/Linux x64/).waitFor()
  await page.evaluate(async () => {
    window.__harness.update = { version: '9.0.0', size: 100 }
    const call = await import('/src/callState.ts')
    call.setInCall(true)
  })
  await button('Check for updates', $('.st-page')).click()
  await button('Install and restart', $('.st-page')).click()
  await button('End call and install').waitFor()
  await button('Cancel').click()
  console.log('Linux in-call update confirmation passed')

  assert.deepEqual(errors, [])
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await browser.close()
  server.httpServer.closeAllConnections()
  await server.close()
}
