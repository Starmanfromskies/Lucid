// A real encrypted call and chat: two Lucid pages, the real core and a real LiveKit server, all on this
// PC. Needs LIVEKIT_SERVER with the path of livekit-server. Not part of `npm test`.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { RoomServiceClient } from 'livekit-server-sdk'
import { chromium } from 'playwright-core'
import { build } from 'vite'
import { start } from '../../server/index.mjs'
import { testCertificate } from '../certificate.mjs'
import { executablePath } from '../ui/browser.mjs'

const exe = process.env.LIVEKIT_SERVER
if (!exe) throw Error('Set LIVEKIT_SERVER to the path of livekit-server.')
const passwordKey = createRequire(import.meta.url)('../../desktop/passwordKey.cjs')
const dir = mkdtempSync(join(tmpdir(), 'lucid-real-'))
const [LK_KEY, LK_SECRET, LK_PORT] = ['testkey', 'local-test-secret-'.repeat(3), 17880]
// Chromium offers only the address of the default route. Nothing is sent to ask for it.
const probe = createSocket('udp4')
await new Promise((resolve) => probe.connect(9, '192.0.2.1', resolve))
const ip = probe.address().address
probe.close()
writeFileSync(
  join(dir, 'livekit.yaml'),
  `port: ${LK_PORT}\nbind_addresses: [127.0.0.1]\nrtc:\n  tcp_port: 17881\n  udp_port: 17882\n  node_ip: ${ip}\n  use_external_ip: false\n  ips:\n    includes: [${ip}/32]\nkeys:\n  ${LK_KEY}: ${LK_SECRET}\nlogging:\n  level: info\n`,
)
const livekit = spawn(exe, ['--config', join(dir, 'livekit.yaml')])
let log = ''
livekit.stdout.on('data', (d) => (log += d))
livekit.stderr.on('data', (d) => (log += d))
const config = {
  DB: join(dir, 'chat.db'),
  ...testCertificate(dir),
  UPDATES: dir,
  LK_KEY,
  LK_SECRET,
  LK_PORT,
  HOST: '127.0.0.1',
  PORT: 0,
  MIN_FREE_BYTES: '0',
  CALL_CHECK_MS: 1000,
}
const core = start(config)
await once(core, 'listening')
// The page of the app, with this core in place of the real one.
const host = JSON.stringify({ host: '127.0.0.1', port: core.address().port })
await build({
  logLevel: 'error',
  build: { outDir: join(dir, 'page'), emptyOutDir: true },
  plugins: [
    { name: 'local-core', enforce: 'pre', load: (id) => (id.endsWith('desktop/host.json') ? host : null) },
  ],
})
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: [
    '--mute-audio',
    '--disable-features=WebRtcHideLocalIpsWithMdns',
    '--allow-file-access-from-files',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--auto-select-desktop-capture-source=Lucid',
    '--autoplay-policy=no-user-gesture-required',
  ],
})
const shot = async (page, name) =>
  process.env.DRIFTCALL_SCREENSHOTS &&
  (await page.screenshot({ path: join(process.env.DRIFTCALL_SCREENSHOTS, name + '.png') }))
const pages = []
async function open(name) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 800 },
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.errors = []
  page.on('pageerror', (e) => page.errors.push(e.message))
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && page.errors.push(m.text()))
  await page.exposeFunction('__derive', passwordKey)
  await page.addInitScript(() => {
    const disk = new Map()
    const known = {
      platform: 'win32',
      init: async () => ({ version: '1.0.61', token: '', invite: '' }),
      route: async () => ({ reachable: true }),
      probeNodes: async () => ({}),
      appSettings: async () => ({}),
      sources: async () => [{ id: 'screen:0', name: 'Screen 1', thumbnail: '' }],
      check: async () => null,
      encryptionKey: {
        load: async (id) => ({ secret: disk.get(id) ?? '', locked: false }),
        save: async (id, secret) => !!disk.set(id, secret),
        derive: (...a) => window.__derive(...a),
      },
      spotify: undefined,
      expand: undefined,
      recoverLaunch: undefined,
      tenorSearch: undefined,
    }
    window.drift = new Proxy(known, {
      get: (target, key) =>
        key in target
          ? target[key]
          : /^on[A-Z]|[pP]rogress$/.test(String(key))
            ? () => () => {}
            : // Only what the page calls without asking whether it exists.
              ['session', 'select', 'chrome', 'zoom', 'trayState', 'notify', 'icon', 'trackGames'].includes(
                  key,
                )
              ? async () => undefined
              : undefined,
    })
    // What the page opens, to explain a failed run.
    window.__trace = []
    for (const name of ['Worker', 'WebSocket']) {
      const Real = window[name]
      window[name] = class extends Real {
        constructor(url, ...more) {
          super(url, ...more)
          const say = (what) => window.__trace.push([name, String(url).slice(0, 90), what].join(' '))
          say('opened')
          this.addEventListener('error', (e) => say('error ' + (e.message ?? '')))
          this.addEventListener('close', (e) => say('closed ' + e.code))
        }
      }
    }
    const Real = window.RTCPeerConnection
    window.__lines = []
    window.RTCPeerConnection = class extends Real {
      constructor(...a) {
        super(...a)
        window.__lines.push(this)
      }
    }
    // Lucid mutes the player of the browser and plays through its own mixer, so the statistics of the
    // connection show no level. This listens to the received track itself.
    const ears = new Map()
    window.__loud = async () => {
      let peak = 0
      for (const line of window.__lines)
        for (const { track } of line.getReceivers()) {
          if (track.kind !== 'audio' || track.readyState !== 'live') continue
          if (!ears.has(track)) {
            const context = new AudioContext()
            await context.resume()
            const ear = new AnalyserNode(context, { fftSize: 32768 })
            context.createMediaStreamSource(new MediaStream([track])).connect(ear)
            ears.set(track, ear)
          }
          const wave = new Float32Array(32768)
          ears.get(track).getFloatTimeDomainData(wave)
          for (const n of wave) peak = Math.max(peak, Math.abs(n))
        }
      return peak
    }
    window.__heard = async () => {
      const sum = { energy: 0, audio: 0, frames: 0, codecs: [] }
      for (const line of window.__lines)
        for (const s of [...(await line.getStats()).values()])
          if (s.type === 'inbound-rtp') {
            if (s.kind === 'audio') {
              sum.energy += s.totalAudioEnergy ?? 0
              sum.audio += s.packetsReceived
            } else sum.frames += s.framesDecoded ?? 0
          }
      return sum
    }
  })
  await page.goto(pathToFileURL(join(dir, 'page/index.html')).href)
  pages.push(page)
  // Accounts are made on the website, so the app only signs in.
  const { proof } = await passwordKey(name, 'blue horse lamp ' + name)
  await page.evaluate(
    async ({ body, host }) => {
      const r = await fetch('https://127.0.0.1:' + JSON.parse(host).port + '/api/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!r.ok) throw Error('Register: ' + r.status)
    },
    { body: { username: name, proof }, host },
  )
  await page.locator('input[name=username]').fill(name)
  await page.locator('input[name=password]').fill('blue horse lamp ' + name)
  await page.locator('form button.primary').click()
  return page
}
async function until(what, check, ms = 15000) {
  const late = Date.now() + ms
  let last
  while (!(last = await check())) {
    if (Date.now() > late) throw Error('Timed out: ' + what)
    await new Promise((r) => setTimeout(r, 150))
  }
  return last
}
try {
  await until('LiveKit starts', () =>
    fetch('http://127.0.0.1:' + LK_PORT).then(
      () => true,
      () => false,
    ),
  )
  const ada = await open('ada')
  await ada.getByText('The Hangout').first().waitFor()
  const call = (action, body, page) =>
    page.evaluate(
      async ({ action, body, host }) => {
        const r = await fetch('https://127.0.0.1:' + JSON.parse(host).port + '/api/' + action, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + window.__token },
          body: JSON.stringify(body),
        })
        return r.json()
      },
      { action, body, host },
    )
  const kai = await open('kai')
  await kai
    .getByText(/friends/i)
    .first()
    .waitFor()
  // Kai joins with the invite, by a session of the test itself.
  for (const [page, name] of [
    [ada, 'ada'],
    [kai, 'kai'],
  ]) {
    const { proof } = await passwordKey(name, 'blue horse lamp ' + name)
    const { token } = await call('login', { username: name, proof }, page)
    await page.evaluate((token) => void (window.__token = token), token)
  }
  const { servers } = await call('state', {}, ada)
  await call('join', { invite: servers[0].invite }, kai)
  await kai.getByTitle('The Hangout').first().click()
  await ada.getByTitle('The Hangout').first().click()

  for (const page of [ada, kai]) await page.getByText('general', { exact: true }).first().click()
  const secret = 'the lighthouse at nine'
  await ada.locator('textarea').first().fill(secret)
  await ada.keyboard.press('Enter')
  await kai.locator('.dc-row').filter({ hasText: secret }).waitFor()
  assert.equal(readFileSync(config.DB).indexOf(secret), -1)
  console.log('A message between two Lucid pages passed')

  for (const page of [ada, kai]) await page.getByText('Lounge', { exact: true }).first().click()
  for (const page of [ada, kai]) await page.locator('.vc-secure:not(.wait)').waitFor({ timeout: 20000 })
  for (const page of [ada, kai])
    await until('sound arrives', async () => (await page.evaluate(() => window.__loud())) > 0.02)
  await shot(ada, 'real-call')
  console.log('Voice in both directions passed, peak', await ada.evaluate(() => window.__loud()))

  await ada
    .getByTitle(/camera/i)
    .first()
    .click()
  const confirm = ada.getByRole('button', { name: /turn on|start camera/i })
  if (
    await confirm
      .first()
      .isVisible()
      .catch(() => false)
  )
    await confirm.first().click()
  await until('the camera arrives', async () => (await kai.evaluate(() => window.__heard())).frames > 20)
  await until('the picture is shown', () =>
    kai.evaluate(() =>
      [...document.querySelectorAll('video')].some((v) => v.videoWidth > 100 && v.currentTime > 0),
    ),
  )
  await shot(kai, 'real-camera')
  // Longer than several checks of the call guard, which reads the size of the picture from the video.
  await new Promise((r) => setTimeout(r, 5000))
  const before = (await kai.evaluate(() => window.__heard())).frames
  await new Promise((r) => setTimeout(r, 1500))
  assert.ok((await kai.evaluate(() => window.__heard())).frames > before, 'the camera goes on')
  const rooms = new RoomServiceClient('http://127.0.0.1:' + LK_PORT, LK_KEY, LK_SECRET)
  const [room] = await rooms.listRooms()
  const tracks = (await rooms.listParticipants(room.name)).flatMap((p) => p.tracks)
  for (const t of tracks)
    console.log('track', t.mimeType, t.width + 'x' + t.height, 'encryption', t.encryption)
  assert.ok(
    tracks.length >= 3 && tracks.every((t) => t.encryption === 1),
    'LiveKit sees only encrypted tracks',
  )
  console.log('Camera through the call server passed')

  // The screen with both formats that Lucid picks. The app announces a smaller picture than it sends, as
  // a changed app could, and the call server has to notice the real one in the encrypted video.
  for (const format of ['H264', 'VP9']) {
    await ada.evaluate((format) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 })
      const draw = canvas.getContext('2d')
      let n = 0
      setInterval(() => {
        draw.fillStyle = `hsl(${n++ % 360} 80% 50%)`
        draw.fillRect(0, 0, 1280, 720)
      }, 40)
      const real =
        RTCRtpSender.__real ?? (RTCRtpSender.__real = RTCRtpSender.getCapabilities.bind(RTCRtpSender))
      const other = format === 'H264' ? 'VP9' : 'H264'
      RTCRtpSender.getCapabilities = (kind) => {
        const all = real(kind)
        return { ...all, codecs: all.codecs.filter((c) => c.mimeType !== 'video/' + other) }
      }
      navigator.mediaDevices.getDisplayMedia = async () => {
        const stream = canvas.captureStream(25)
        const [track] = stream.getVideoTracks()
        track.getSettings = () => ({ width: 640, height: 360, frameRate: 25 })
        return stream
      }
    }, format)
    await ada.getByRole('button', { name: 'Share screen' }).first().click()
    await ada.getByText('Screen 1').first().click()
    await ada.locator('.vc-sources + * ~ .vc-primary, button.vc-primary').last().click()
    await until(format + ' is published', async () =>
      (await rooms.listParticipants(room.name)).some((p) => p.tracks.some((t) => t.source === 3)),
    )
    const watch = kai.getByRole('button', { name: /watch/i }).first()
    if (await watch.isVisible().catch(() => false)) await watch.click()
    await until(format + ' is shown', () =>
      kai.evaluate(
        () =>
          [...document.querySelectorAll('video')].filter((v) => v.videoWidth > 300 && v.currentTime > 0.5)
            .length > 1,
      ),
    )
    await shot(kai, 'real-screen-' + format)
    await new Promise((r) => setTimeout(r, 1500))
    const live = (await rooms.updateParticipant(room.name, '1', {})).tracks.find((t) => t.source === 3)
    console.log(
      'screen',
      live.mimeType,
      'encryption',
      live.encryption,
      'size seen by the call server',
      live.width + 'x' + live.height,
      'layers',
      live.layers.map((l) => l.width + 'x' + l.height).join(),
    )
    assert.equal(live.encryption, 1)
    await ada.getByRole('button', { name: 'Stop sharing' }).first().click()
    await until('the share ends', async () =>
      (await rooms.listParticipants(room.name)).every((p) => p.tracks.every((t) => t.source !== 3)),
    )
  }
  console.log('Screen sharing through the call server passed')

  await kai.getByTitle('Leave voice').first().click()
  await new Promise((r) => setTimeout(r, 3500))
  await kai.getByText('Lounge', { exact: true }).first().click()
  await kai.locator('.vc-secure:not(.wait)').waitFor({ timeout: 20000 })
  await until('the picture returns', async () => {
    const n = (await kai.evaluate(() => window.__heard())).frames
    await new Promise((r) => setTimeout(r, 500))
    return (await kai.evaluate(() => window.__heard())).frames > n
  })
  console.log('Leaving and joining again with new keys passed')
} catch (error) {
  for (const [i, page] of pages.entries()) {
    await shot(page, 'real-failed-' + i).catch(() => {})
    console.log('page', i, page.errors.slice(-12))
    console.log(await page.evaluate(() => window.__heard()).catch(String))
    console.log(
      await page
        .evaluate(async () => {
          const out = []
          for (const l of window.__lines)
            for (const s of [...(await l.getStats()).values()])
              if (s.type === 'media-source' || (s.type === 'outbound-rtp' && s.kind === 'audio'))
                out.push([s.type, s.audioLevel, s.totalAudioEnergy, s.packetsSent])
          return out
        })
        .catch(String),
    )
    console.log(await page.evaluate(() => window.__trace.slice(-25).join('\n')).catch(String))
  }
  console.log(log.split('\n').slice(-8).join('\n').slice(0, 2500))
  throw error
} finally {
  await browser.close()
  livekit.kill()
  await once(livekit, 'exit').catch(() => {})
  await new Promise((resolve) => core.close(resolve))
  rmSync(dir, { recursive: true, force: true })
  setTimeout(() => process.exit(), 500)
}
