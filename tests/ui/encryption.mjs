// End-to-end encryption on the screen: the recovery key, the lock of a conversation and a changed key.
// The protocol itself is tested in tests/encryption.test.mjs.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { executablePath } from './browser.mjs'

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
  const shot = async (name) => {
    if (!process.env.DRIFTCALL_SCREENSHOTS) return
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(process.env.DRIFTCALL_SCREENSHOTS, name + '.png') })
  }

  const open = async (query) => {
    await page.goto(origin + '/tests/ui/index.html' + query)
    await $('.dc-row').first().waitFor()
  }
  const dialog = $('.en-dialog')

  // Signed in before the update: the password is needed once.
  await open('?unlinked')
  await page.getByText('Enter your password once').waitFor()
  await page.getByRole('button', { name: 'Enter password' }).click()
  await shot('secure-link')
  await dialog.getByLabel('Password').fill('my old password')
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await dialog.waitFor({ state: 'detached' })
  const linked = await page.evaluate(() => window.__harness.calls.find((c) => c.action === 'vaultSet').body)
  assert.equal(linked.password, 'my old password', 'an account from before sends it one last time')
  assert.ok(linked.vault && !linked.vault.includes('password'))
  await page.getByText('Forgot your password one day?').waitFor()
  console.log('Linking the chats to the password passed')

  // One small reminder of the recovery key.
  await open('?unsaved')
  await page.getByText('Forgot your password one day?').waitFor()
  await shot('secure-strip')
  await page.getByRole('button', { name: 'Show key' }).click()
  const shown = (await dialog.locator('.en-key').textContent()).trim()
  assert.match(shown, /^[0-9A-Z]{30}$/)
  await shot('secure-key')
  await dialog.getByRole('button', { name: 'Copy' }).click()
  assert.equal(await page.evaluate(() => window.__harness.copied), shown)
  await dialog.getByRole('button', { name: 'Done' }).click()
  await $('.en-strip').waitFor({ state: 'detached' })
  console.log('Showing the recovery key passed')

  // A PC without the key opens the chats with the password, or with the recovery key.
  const press = (name) => dialog.getByRole('button', { name }).click()
  await open('?recovery')
  await dialog.getByText('Your password opens').waitFor()
  await dialog.getByLabel('Password').fill('not this one')
  await press('Continue')
  await dialog.getByRole('alert').waitFor()
  await dialog.getByLabel('Password').fill('blue horse lamp')
  await press('Continue')
  await dialog.waitFor({ state: 'detached' })
  await open('?recovery')
  await press('Use my recovery key')
  await shot('secure-recovery')
  await dialog.getByLabel('Recovery key').fill('AAAABBBB')
  await press('Open chats')
  await dialog.getByRole('alert').waitFor()
  await press('I have neither')
  await shot('secure-lost')
  await press('Use my recovery key')
  await dialog.getByLabel('Recovery key').fill(shown.toLowerCase())
  await press('Open chats')
  await dialog.waitFor({ state: 'detached' })
  await $('.en-strip[data-tone="warn"]').waitFor({ state: 'detached' })
  console.log('Opening the chats on a new PC passed')

  // What leaves the PC is encrypted, and the chat shows where that began.
  await open('')
  const secret = 'meet at the lighthouse'
  await $('textarea').first().fill(secret)
  await page.keyboard.press('Enter')
  await $('.dc-row').filter({ hasText: secret }).waitFor()
  await $('.dc-from-here').waitFor()
  const sent = await page.evaluate(() => window.__harness.messages.at(-1).enc)
  assert.ok(sent && !sent.includes(secret))
  await shot('secure-chat')

  await page.locator('.dc-menu-button').click()
  await $('[aria-label="End-to-end encrypted"]').click()
  await dialog.getByText('Needs to update Lucid').first().waitFor()
  await dialog.getByRole('button', { name: /Mina/ }).click()
  await dialog
    .locator('.en-digits span')
    .filter({ hasText: /^\d{5}$/ })
    .first()
    .waitFor()
  await shot('secure-safety')
  await dialog.getByRole('button', { name: 'The numbers match' }).click()
  await dialog.getByText('Compared', { exact: true }).waitFor()
  await dialog.getByRole('button', { name: 'Close' }).click()

  // A swapped key stops the next message until the member decides.
  await page.evaluate(() => window.__changeMinaKey())
  await page.evaluate(() => window.__harness.emit({ type: 'keys' }))
  await page.waitForTimeout(300)
  const count = await page.evaluate(() => window.__harness.messages.length)
  await $('textarea').first().fill('is that you')
  await page.keyboard.press('Enter')
  await page
    .getByText(/safety number/i)
    .first()
    .waitFor()
  assert.equal(await page.evaluate(() => window.__harness.messages.length), count)
  await page.locator('.dc-menu-button').click()
  await $('[aria-label*="encryption key changed"]').click()
  await dialog.getByRole('button', { name: /Mina/ }).click()
  await dialog.getByText('This person has a new key').waitFor()
  await shot('secure-changed')
  await dialog.getByRole('button', { name: 'Go on without comparing' }).click()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await $('button[aria-label="End-to-end encrypted"]').waitFor({ state: 'attached' })
  console.log('Encrypted sending, safety numbers and a changed key passed')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
