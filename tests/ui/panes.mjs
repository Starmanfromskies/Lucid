// The call and the conversation keep their own places, empty or not. Also the profile cards of a call
// and pictures in a narrow conversation. Set DRIFTCALL_SCREENSHOTS to an existing folder for pictures.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { executablePath } from './browser.mjs'

const loop = readFileSync(new URL('../../src/expressions/gif-3.gif', import.meta.url)).toString('base64')
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false, ws: false, watch: null },
  logLevel: 'error',
})
const browser = await chromium.launch({ executablePath, headless: true, args: ['--mute-audio'] })
try {
  await server.listen()
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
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
  const stage = $('.ld-stage-pane')
  const chat = $('.ld-chat-pane')
  const card = (root, name) => root.locator('.ld-room-card', { has: page.getByText(name, { exact: true }) })
  const shot = async (name) => {
    if (!process.env.DRIFTCALL_SCREENSHOTS) return
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(process.env.DRIFTCALL_SCREENSHOTS, name + '.png') })
  }
  const places = async () =>
    JSON.stringify(
      await page.evaluate(() =>
        ['.ld-stage-pane', '.ld-chat-pane'].map((s) => {
          const r = document.querySelector(s).getBoundingClientRect()
          return [r.x, r.y, r.width, r.height].map(Math.round)
        }),
      ),
    )

  await page.goto(origin + '/tests/ui/index.html')
  await page.addScriptTag({ type: 'module', url: '/tests/ui/sounds.ts' })
  await $('.dc-row').first().waitFor()
  // The room list slides in first.
  await page.waitForTimeout(500)
  const home = await places()

  // No call: its place offers the voice rooms, with the people in them.
  await stage.getByRole('heading', { name: 'Join a voice room' }).waitFor()
  assert.match(await card(stage, 'Lounge').innerText(), /2 inside/)
  await shot('panes-no-call')

  // The member list takes the room list's place and gives it back.
  await $('.ld-members-tab').click()
  await $('.roster').waitFor()
  await page.waitForTimeout(400)
  const [list, side] = [await $('.roster').boundingBox(), await $('.sidebar').boundingBox()]
  assert.ok(list.x >= side.x && list.x + list.width <= side.x + side.width + 1, 'Members leave the sidebar')
  assert.equal(await places(), home, 'Showing the members moved a pane')
  await shot('panes-members')
  await $('.ld-rooms-tab').click()
  await $('.roster').waitFor({ state: 'detached' })
  await page.waitForTimeout(400)
  assert.equal(await places(), home)

  // Closed conversation: its place offers the rooms, the last one first.
  await page.locator('.dc-menu-button').click()
  await page.getByRole('button', { name: 'Close chat' }).click()
  await chat.getByRole('heading', { name: 'Open a room' }).waitFor()
  assert.equal(await places(), home, 'Closing the conversation moved a pane')
  assert.match(await chat.locator('.ld-room-card').first().innerText(), /general\s+Continue the conversation/)
  await shot('panes-both-empty')
  await card(chat, 'clips').click()
  await chat.locator('.dc-chat').waitFor()
  assert.equal(await places(), home, 'Opening the conversation moved a pane')

  // Friends and direct messages.
  await page.locator('.dc-menu-button').click()
  await page.getByRole('button', { name: 'Close chat' }).click()
  await $('.spaces [title="Friends and direct messages"]').click()
  // Alone at first. The conversation opens on its right, and no voice room waits there.
  await $('.fr-pane').waitFor()
  await stage.waitFor({ state: 'hidden' })
  await chat.waitFor({ state: 'hidden' })
  await shot('panes-direct')
  await $('.fr .person[data-member-id="2"]').click()
  await chat.locator('.dc-chat').waitFor()
  await page.waitForTimeout(500)
  const [people, talk] = [await $('.fr-pane').boundingBox(), await chat.boundingBox()]
  assert.ok(talk.x >= people.x + people.width && talk.width >= 354, 'The conversation opens on the right')
  assert.ok(await stage.isHidden())
  await $('.spaces [title="The Hangout"]').click()

  // The suggestion joins the call in the same place.
  await card(stage, 'Lounge').click()
  await $('.vc-tile').first().waitFor()
  assert.equal(await places(), home, 'Joining a call moved a pane')
  await page.evaluate(() => {
    const [me, mina, arash] = window.__harness.state.users
    Object.assign(me, { scene: 'synthgrid', decoration: 'royal' })
    Object.assign(mina, { scene: 'rooftops' })
    Object.assign(arash, { scene: 'warp', displayName: 'آرش با یک اسم خیلی خیلی طولانی برای کارت' })
    arash.deafened = true
    window.__harness.emit({ type: 'state' })
    window.__harness.enter([2, 3, 4], [2, 4])
    window.__harness.talking([2])
  })
  const tile = (id) => $('.vc-card[data-member-id="' + id + '"]')
  await tile(4).waitFor()
  assert.equal(await tile(2).locator('.vc-card-state').innerText(), 'Speaking')
  assert.ok(await tile(2).evaluate((el) => el.classList.contains('speaking')))
  assert.match(await tile(3).locator('.vc-card-state').innerText(), /Deafened|Muted/)
  await page.evaluate(() => window.__harness.talking([]))
  await page.waitForFunction(
    () => document.querySelector('.vc-card[data-member-id="2"] .vc-card-state').textContent === 'Lucid Kart',
  )
  await page.evaluate(() => window.__harness.talking([2]))
  // Nothing in a card leaves it, whatever the size of the window, the number of people or the focus.
  const inside = async (label) => {
    const bad = await page.evaluate(() =>
      [...document.querySelectorAll('.vc-card')].flatMap((tile) => {
        const t = tile.getBoundingClientRect()
        return [...tile.querySelectorAll('.vc-card-info, .vc-card-info .avatar, .vc-card-text')]
          .map((el) => [el.className, el.getBoundingClientRect()])
          .filter(
            ([, r]) =>
              r.left < t.left - 1 || r.right > t.right + 1 || r.top < t.top - 1 || r.bottom > t.bottom + 1,
          )
          .map(([name]) => tile.dataset.memberId + ' ' + name)
      }),
    )
    assert.deepEqual(bad, [], label)
  }
  await tile(1).locator('.pc-cover svg').first().waitFor()
  await inside('normal window')
  await shot('panes-call')
  await tile(2).hover()
  await tile(2).getByTitle('Focus').click()
  await inside('focus')
  await shot('panes-focus')
  await tile(2).hover()
  await tile(2).getByTitle('Back to grid').click()
  await $('.vc-stage:not(.focus)').waitFor()

  // The smallest window: the conversation is narrow and a picture stays in its bubble.
  await page.evaluate((gif) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 900 })
    canvas.getContext('2d').fillRect(0, 0, 900, 900)
    const files = {
      801: ['wide.gif', gif],
      802: ['square.png', canvas.toDataURL('image/png').split(',')[1]],
      803: ['own.png', canvas.toDataURL('image/png').split(',')[1]],
    }
    window.__harness.files = Object.fromEntries(Object.entries(files).map(([id, f]) => [id, f[1]]))
    for (const [id, [name, data]] of Object.entries(files))
      window.__harness.messages.push({
        id: Number(id),
        channelId: 12,
        userId: id === '803' ? 1 : 2,
        text: id === '802' ? 'A picture with a longer text below it, which wraps in the bubble' : '',
        createdAt: Date.now() - 1000,
        editedAt: null,
        pinned: false,
        replyTo: null,
        reactions: [],
        file: { name, size: atob(data).length },
      })
  }, loop)
  await $('.sidebar [data-channel-id="12"]').click()
  await $('[data-message-id="803"] .dc-media img').waitFor()
  for (const width of [1280, 1000]) {
    await page.setViewportSize({ width, height: 660 })
    await page.waitForTimeout(150)
    await inside('window of ' + width)
    const out = await page.evaluate(() => {
      const feed = document.querySelector('.dc-feed').getBoundingClientRect()
      return [801, 802, 803].flatMap((id) => {
        const row = document.querySelector('[data-message-id="' + id + '"]')
        const [bubble, media] = ['.dc-bubble', '.dc-media'].map((s) =>
          row.querySelector(s).getBoundingClientRect(),
        )
        const gap = [media.left - bubble.left, bubble.right - media.right].map(Math.round)
        return gap[0] < 2 || gap[1] < 2 || bubble.right > feed.right ? [[id, ...gap]] : []
      })
    })
    assert.deepEqual(out, [], 'A picture left its bubble in a window of ' + width)
  }
  // Every button of the message box fits, also in the smallest window.
  for (const title of ['Stickers', 'GIFs', 'Emoji'])
    assert.ok(await chat.getByTitle(title, { exact: true }).isVisible(), title + ' is hidden')
  await shot('panes-narrow')

  // Leaving gives the place back to the suggestions.
  await $('.vc-actions [title="Leave voice"]').click()
  await stage.getByRole('heading', { name: 'Join a voice room' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Fixed call and conversation places, profile cards and narrow pictures passed')
} finally {
  await browser.close()
  await server.close()
}
