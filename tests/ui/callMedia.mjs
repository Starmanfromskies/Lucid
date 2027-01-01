// Encrypted calls with real media, built like the app. No LiveKit server and no network are needed.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { build, preview } from 'vite'
import { executablePath } from './browser.mjs'

const outDir = mkdtempSync(join(tmpdir(), 'lucid-call-media-'))
await build({
  logLevel: 'error',
  build: { outDir, emptyOutDir: true, rollupOptions: { input: 'tests/ui/callMedia.html' } },
})
const server = await preview({
  build: { outDir },
  preview: { host: '127.0.0.1', port: 0 },
  logLevel: 'error',
})
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
})
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/tests/ui/callMedia.html')
  await page.waitForFunction(() => window.run)
  const available = await page.evaluate(() => window.codecs())
  for (const kind of ['opus', 'vp8', 'vp9', 'h264']) {
    if (kind !== 'opus' && !available.includes('video/' + kind)) {
      console.log(kind, 'skipped: this browser cannot send it')
      continue
    }
    const r = await page.evaluate((k) => window.run(k), kind)
    const { wire } = r
    assert.ok(r.exchanged && r.works, kind + ' arrives with the right key: ' + JSON.stringify(r))
    assert.ok(wire.pairs > 10 && wire.hidden, kind + ' is unreadable on the way: ' + JSON.stringify(wire))
    assert.ok(r.closed, kind + ' stays closed without the key')
    assert.ok(r.refused, kind + ' without encryption is never shown')
    assert.deepEqual([r.data, r.hidden, r.strange], ['a drawing', true, 'closed'])
    if (kind !== 'opus') {
      const [red, green, blue] = r.color
      assert.ok(red > 180 && green < 90 && blue < 90, kind + ' picture ' + r.color)
      // LiveKit limits the size of a screen share by what it reads here.
      assert.deepEqual(wire.sizes, [640, 360], kind + ' size is visible to the call server')
    }
    if (kind === 'vp8') assert.equal(wire.readable <= 10, true, 'only the VP8 frame header is readable')
    if (kind === 'h264') {
      const nal = wire.header.findIndex(
        (n, i, a) => n === 1 && !a[i - 1] && !a[i - 2] && (a[i + 1] & 31) === 7,
      )
      assert.ok(nal > 0, 'the H.264 parameters are readable')
    }
    console.log(kind, 'passed, readable bytes per frame: up to', wire.readable)
  }
  const left = await page.evaluate(() => window.departure())
  assert.deepEqual(left, { all: true, changed: true, stays: true, gone: true })
  console.log('departure passed')
  assert.deepEqual(errors, [])
  console.log('encrypted call media passed')
} finally {
  await browser.close()
  await new Promise((resolve) => server.httpServer.close(resolve))
  rmSync(outDir, { recursive: true, force: true })
}
