// Add-ons in the server settings, live songs, and the music panel of a call with real playback of a
// generated song. Spotify itself is replaced by a stand-in; nothing leaves the PC.
import assert from 'node:assert/strict'
import { join } from 'node:path'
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
    viewport: { width: 1180, height: 860 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(8000)
  page.setDefaultNavigationTimeout(30000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  const uploads = []
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin) return route.continue()
    if (url.pathname !== '/api/musicUpload') return route.abort()
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*, Authorization' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    uploads.push(JSON.parse(Buffer.from(request.headers()['x-drift-meta'], 'base64').toString('utf8')))
    return route.fulfill({ status: 200, headers, json: { trackId: 9 } })
  })
  await page.routeWebSocket('**/*', (socket) =>
    new URL(socket.url()).searchParams.has('token')
      ? socket.send(JSON.stringify({ type: 'connected' }))
      : socket.close(),
  )
  const $ = (selector) => page.locator(selector)
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const shot = async (name) => {
    if (process.env.DRIFTCALL_SCREENSHOTS)
      await page.screenshot({ path: join(process.env.DRIFTCALL_SCREENSHOTS, name + '.png') })
  }
  const calls = (action) =>
    page.evaluate(
      (action) => window.__harness.calls.filter((c) => c.action === action).map((c) => c.body),
      action,
    )
  await page.goto(origin + '/tests/ui/index.html', { timeout: 30000 })
  await $('.dc-row').first().waitFor({ timeout: 15000 })

  // A server without add-on support shows nothing.
  await button('Server settings').click()
  await $('.sq-dialog').waitFor()
  assert.equal(await $('.ad-section').count(), 0)
  await page.keyboard.press('Escape')

  await page.evaluate(() => {
    const h = window.__harness
    const answer = (value) => Promise.resolve({ value })
    h.did = []
    // Like the desktop process, it answers with the state of the moment.
    let status = { state: 'off', name: '', problem: '' }
    h.spotify = new Proxy(
      {
        open: () => answer(status),
        connect: () => {
          status = { state: 'connected', name: 'Alex', problem: '' }
          h.setStatus(status)
          return answer(status)
        },
        disconnect: () => {
          status = { state: 'off', name: '', problem: '' }
          h.setStatus(status)
          return answer()
        },
        // The owner copies something wrong first, then the right Client ID.
        find: (again) => {
          h.did.push(['find', again])
          return new Promise((done) => (h.copied = (id, problem = '') => done({ value: { id, problem } })))
        },
        findStop: () => {
          h.copied?.('')
          return answer()
        },
        onStatus: (cb) => ((h.setStatus = cb), () => {}),
        onPlayer: (cb) => ((h.setOwn = cb), () => {}),
        cover: async () => {
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = 300
          const ctx = canvas.getContext('2d')
          ctx.fillStyle = '#c4553b'
          ctx.fillRect(0, 0, 300, 300)
          ctx.fillStyle = '#f0d9a8'
          ctx.fillRect(60, 60, 180, 110)
          const blob = await new Promise((done) => canvas.toBlob(done))
          return { value: { bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png' } }
        },
      },
      {
        get: (target, name) =>
          target[name] ??
          ((...args) => {
            h.did.push([name, ...args])
            return answer()
          }),
      },
    )
    h.state.servers.forEach((s) => (s.addons = []))
    h.state.spotifyClientId = ''
    h.state.features = { 'addons.musicBot': 'enabled', 'addons.spotify': 'enabled' }
    h.emit({ type: 'state' })
  })

  // Installing, the owner's setup and connecting an account.
  await button('Server settings').click()
  await button('Add-ons', $('.sq-tabs')).click()
  const music = page.getByRole('article', { name: 'Music bot add-on' })
  const spotify = page.getByRole('article', { name: 'Spotify add-on' })
  await button('Install', music).click()
  await music.getByText(/Installed by Alex/).waitFor()
  await button('Install', spotify).click()
  await spotify.getByText('Set up Spotify once').waitFor()
  await spotify.scrollIntoViewIfNeeded()
  await shot('addons-setup')
  // One button leads through the setup. A wrong value keeps it waiting, Cancel ends it.
  await button('Open Spotify', spotify).click()
  await spotify.getByText('Waiting for the Client ID').waitFor()
  await shot('addons-waiting')
  await page.evaluate(() => window.__harness.copied('', 'That is not a Client ID'))
  await spotify.getByRole('alert').getByText('That is not a Client ID').waitFor()
  await spotify.getByText('Waiting for the Client ID').waitFor()
  assert.deepEqual(await page.evaluate(() => window.__harness.did.filter((d) => d[0] === 'find')), [
    ['find', false],
    ['find', true],
  ])
  await button('Cancel', spotify).click()
  await button('Open Spotify', spotify).waitFor()
  // By hand for someone who has the ID already.
  await button('I already have a Client ID', spotify).click()
  assert.ok(await button('Save', spotify).isDisabled())
  await spotify.getByLabel('Spotify Client ID').fill('not an id')
  assert.ok(await button('Save', spotify).isDisabled())
  await spotify.getByLabel('Spotify Client ID').fill('A'.repeat(32))
  // Enter saves the Client ID and must not close the server settings.
  await page.keyboard.press('Enter')
  // The sign-in follows without another click.
  await spotify.getByText('Connected as Alex').waitFor()
  assert.equal((await calls('spotifyApp'))[0].clientId, 'a'.repeat(32))
  await button('Change app', spotify).click()
  await button('Open Spotify', spotify).click()
  await page.evaluate(() => window.__harness.copied('b'.repeat(32)))
  await button('Change app', spotify).waitFor()
  assert.equal((await calls('spotifyApp'))[1].clientId, 'b'.repeat(32))
  await $('.ad-section').evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await shot('addons-installed')
  await button('Uninstall…', music).click()
  await music.getByText(/can’t be undone/).waitFor()
  assert.equal((await calls('addonInstall')).length, 2)
  await button('Uninstall Music bot', music).click()
  await button('Install', music).waitFor()

  // Locked, unavailable and hidden.
  const states = (features) =>
    page.evaluate((features) => {
      window.__harness.state.features = features
      window.__harness.emit({ type: 'state' })
    }, features)
  await states({ 'addons.musicBot': 'locked', 'addons.spotify': 'disabled' })
  await music.locator('.fg-locked').waitFor()
  assert.ok(await button('Install', music).isDisabled())
  await spotify.getByText('This feature is currently unavailable.').first().waitFor()
  // An installed add-on can be removed even without access to it.
  assert.ok(await button('Uninstall…', spotify).isEnabled())
  await states({ 'addons.musicBot': 'hidden', 'addons.spotify': 'enabled' })
  await music.waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')
  console.log('Installing, Spotify setup and the four feature states passed')

  // Live songs in the member list, the profile and the sidebar.
  await page.evaluate(() => {
    const h = window.__harness
    const song = {
      id: '4uLU6hMCjMI75M1A2tKUQC',
      kind: 'track',
      title: 'Midnight Drive',
      artist: 'The Paper Lanterns',
      album: 'Night Roads',
      cover: 'https://i.scdn.co/image/ab67616d0000b2735755e164993798e0c9ef7d7a',
      duration: 214000,
    }
    h.track = song
    h.state.users[1].listening = { ...song, startedAt: Date.now() - 83000 }
    h.state.users[2].listening = {
      ...song,
      title: 'یک شب مهتاب با یک نام بسیار طولانی',
      artist: 'گروه نمونه',
      startedAt: Date.now() - 5000,
    }
    h.state.servers[0].channels[2].player = {
      source: 'music',
      startedAt: Date.now() - 1000,
      position: 0,
      repeat: false,
      queue: [],
      current: { id: 1, trackId: 1, title: 'Shab Zade', artist: 'Ebi', duration: 200000, userId: 2 },
    }
    h.emit({ type: 'state' })
  })
  await $('.room-bot').getByText('Shab Zade').waitFor()
  await $('.ld-members-tab').click()
  await $('.roster .song-now').first().waitFor()
  await page.waitForTimeout(350)
  await shot('live-songs')
  await $('.roster [data-member-id="2"]').click()
  const card = $('.song-card')
  await card.locator('img').waitFor()
  assert.match(await card.locator('.song-time').innerText(), /^1:2\d/)
  await button('Open in Spotify', card).click()
  assert.equal(
    await page.evaluate(() => window.__harness.opened),
    'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
  )
  await page.waitForTimeout(250)
  await shot('profile-song')
  await page.reload()
  await $('.dc-row').first().waitFor()
  console.log('Live songs in lists, profile and sidebar passed')

  // The call. A quiet generated song is played for real and has to follow the clock.
  await page.evaluate(async () => {
    const h = window.__harness
    const rate = 8000
    const seconds = 40
    const view = new DataView(new ArrayBuffer(44 + rate * seconds * 2))
    const text = (at, value) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
    text(0, 'RIFF')
    view.setUint32(4, view.byteLength - 8, true)
    text(8, 'WAVEfmt ')
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true)
    view.setUint16(22, 1, true)
    view.setUint32(24, rate, true)
    view.setUint32(28, rate * 2, true)
    view.setUint16(32, 2, true)
    view.setUint16(34, 16, true)
    text(36, 'data')
    view.setUint32(40, rate * seconds * 2, true)
    for (let i = 0; i < rate * seconds; i++) view.setInt16(44 + i * 2, 900 * Math.sin(i / 6), true)
    h.song = view.buffer
    h.songs = ['Shab Zade|Ebi', 'Midnight Drive|The Paper Lanterns', 'یاور همیشه مومن|داریوش'].map(
      (s, i) => ({
        id: i + 1,
        title: s.split('|')[0],
        artist: s.split('|')[1],
        duration: 40000 + i * 61000,
        size: 6e6,
        userId: i + 1,
      }),
    )
    h.state.servers[0].addons = [
      { id: 'music', installedBy: 1, installedAt: 1 },
      { id: 'spotify', installedBy: 1, installedAt: 1 },
    ]
    const Real = window.Audio
    h.players = []
    window.Audio = function (...args) {
      const audio = new Real(...args)
      h.players.push(audio)
      return audio
    }
    await import('/tests/ui/music.tsx')
  })
  const enabled = { 'addons.musicBot': 'enabled', 'addons.spotify': 'enabled' }
  await page.waitForFunction(() => window.__harness.setFeatures)
  await page.evaluate((f) => window.__harness.setFeatures(f), enabled)
  const panel = page.getByRole('dialog', { name: 'Music' })
  await panel.getByText('Nothing is playing').waitFor()
  await button('Play: Shab Zade', panel).click()
  assert.deepEqual((await calls('player')).at(-1), { channelId: 11, op: 'add', trackId: 1 })
  const item = (id, title, artist, duration = 40000) => ({
    id,
    trackId: id,
    title,
    artist,
    duration,
    userId: 2,
  })
  const play = (more) =>
    page.evaluate((more) => {
      const { ago, ...player } = more
      window.__harness.setPlayer({
        source: 'music',
        position: 0,
        repeat: false,
        startedAt: ago === undefined ? null : Date.now() - ago,
        ...player,
      })
    }, more)
  const current = item(1, 'Shab Zade', 'Ebi')
  const queue = [item(2, 'Midnight Drive', 'The Paper Lanterns', 101000)]
  await play({ current, queue, ago: 6000 })
  const audio = () =>
    page.evaluate(() => {
      const a = window.__harness.players.find((p) => p.src)
      return a && { paused: a.paused, at: a.currentTime, rate: a.playbackRate, volume: a.volume }
    })
  await page.waitForTimeout(3000)
  const heard = await audio()
  assert.equal(heard.paused, false)
  assert.ok(Math.abs(heard.at - 9) < 0.6, 'Position ' + heard.at)
  assert.ok(Math.abs(heard.volume - 0.6) < 0.01)
  await shot('music-panel')
  // Everyone's seek, a pause and the end of the song.
  await play({ current, queue, ago: 30000 })
  await page.waitForTimeout(700)
  assert.ok(Math.abs((await audio()).at - 30.7) < 0.6)
  await play({ current, queue, position: 12000 })
  await page.waitForTimeout(200)
  assert.equal((await audio()).paused, true)
  await button('Resume', panel).click()
  assert.equal((await calls('player')).at(-1).op, 'resume')
  await play({ current, queue: [], ago: 39500 })
  await page.waitForTimeout(1800)
  assert.equal((await audio()).paused, true)
  await play({ current, queue, ago: 1000 })
  await page.getByRole('slider', { name: 'Position in the song' }).focus()
  await page.keyboard.press('ArrowRight')
  assert.equal((await calls('player')).at(-1).op, 'seek')
  await button('Remove Midnight Drive from the queue', panel).click()
  assert.deepEqual((await calls('player')).at(-1), { channelId: 11, op: 'remove', itemId: 2 })

  // Uploading reads the length and the name of the file.
  const wave = await page.evaluate(() => {
    let out = ''
    for (const byte of new Uint8Array(window.__harness.song, 0, 44 + 32000)) out += String.fromCharCode(byte)
    return btoa(out)
  })
  await $('input[aria-label="Song files"]').setInputFiles([
    { name: '01 - Ebi - Khalij.wav', mimeType: 'audio/wav', buffer: Buffer.from(wave, 'base64') },
    { name: 'notes.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('not a song at all') },
  ])
  await panel.getByText(/notes\.mp3: is not an audio file/).waitFor()
  assert.equal(uploads.length, 1)
  assert.deepEqual([uploads[0].title, uploads[0].artist, uploads[0].serverId], ['Khalij', 'Ebi', 1])
  assert.ok(uploads[0].duration >= 1900 && uploads[0].duration <= 40000, String(uploads[0].duration))
  await button('Delete Shab Zade', panel).click()
  await button('Delete', panel).click()
  assert.deepEqual(await calls('musicDelete'), [{ trackId: 1 }])
  await button('Close', panel).click()
  await $('.mb-bar').waitFor()
  await page.waitForTimeout(200)
  await shot('music-bar')

  // A member without access hears the song and sets their own volume, nothing else.
  await page.evaluate(() => {
    window.__harness.setMe(3)
    window.__harness.setFeatures({ 'addons.musicBot': 'locked', 'addons.spotify': 'locked' })
  })
  assert.equal(await button('Pause for everyone').count(), 0)
  await $('.mb-song').click()
  await panel.locator('.fg-notice').waitFor()
  assert.equal(await panel.getByRole('button', { name: /Add to queue|Skip|Add songs/ }).count(), 0)
  assert.ok(await page.getByRole('slider', { name: 'Position in the song' }).isDisabled())
  await panel.getByRole('slider', { name: 'Music volume for you' }).press('Home')
  await page.waitForTimeout(50)
  assert.equal((await audio()).volume, 0)
  await shot('music-locked')
  console.log('Synchronized playback, controls, upload and listening without access passed')

  // Spotify together: first as the person who shares.
  await page.evaluate((f) => {
    const h = window.__harness
    h.setMe(1)
    h.setPlayer(undefined)
    h.setFeatures(f)
    h.track = {
      id: '4uLU6hMCjMI75M1A2tKUQC',
      kind: 'track',
      title: 'Midnight Drive',
      artist: 'The Paper Lanterns',
      album: 'Night Roads',
      cover: 'https://i.scdn.co/image/ab67616d0000b2735755e164993798e0c9ef7d7a',
      duration: 214000,
    }
    // After a reload the stand-in of the page is gone. The panel reads the shared Spotify store.
    h.did = []
  }, enabled)
  await button('Spotify', panel).click()
  await panel.getByRole('button', { name: 'Connect Spotify' }).waitFor()
  await page.evaluate(async () => {
    const h = window.__harness
    const store = await import('/src/spotify.ts')
    h.store = store
    const answer = (value) => Promise.resolve({ value })
    h.spotify = {
      open: () => answer({ state: 'connected', name: 'Alex', problem: '' }),
      onStatus: () => () => {},
      onPlayer: (cb) => ((h.setOwn = cb), () => {}),
      cover: () => Promise.resolve({ error: 'none' }),
      ...Object.fromEntries(
        ['watch', 'play', 'pause', 'seek', 'next', 'previous'].map((name) => [
          name,
          (...args) => {
            h.did.push([name, ...args])
            return answer()
          },
        ]),
      ),
    }
    h.state.spotifyClientId = 'a'.repeat(32)
    h.state.features = { 'addons.musicBot': 'enabled', 'addons.spotify': 'enabled' }
    h.emit({ type: 'state' })
  })
  await panel.getByText('Play something in Spotify').waitFor()
  await page.evaluate(() => {
    const h = window.__harness
    h.own = (more) =>
      h.setOwn({ track: h.track, playing: true, position: 20000, private: false, at: Date.now(), ...more })
    h.own()
  })
  await button('Listen together', panel).click()
  const shared = (await calls('player')).at(-1)
  assert.deepEqual([shared.op, shared.playing, shared.track.title], ['spotify', true, 'Midnight Drive'])
  assert.ok(Math.abs(shared.position - 20000) < 1500)
  const room = (leader, more = {}) =>
    page.evaluate(
      ([leader, more]) =>
        window.__harness.setPlayer({
          source: 'spotify',
          leader,
          track: window.__harness.track,
          startedAt: Date.now() - 20000,
          position: 0,
          ...more,
        }),
      [leader, more],
    )
  await room(1)
  await panel.getByText('You share this').waitFor()
  await shot('spotify-leading')
  const before = (await calls('player')).length
  await page.evaluate(() => window.__harness.own())
  await page.waitForTimeout(100)
  assert.equal((await calls('player')).length, before, 'An unchanged song is not announced again')
  await page.evaluate(() => window.__harness.own({ playing: false }))
  await page.waitForTimeout(100)
  assert.equal((await calls('player')).at(-1).playing, false)

  // Then as somebody who joins in.
  await room(2)
  await page.evaluate(() => (window.__harness.did = []))
  await panel.getByText('Mina shares this').waitFor()
  await page.waitForTimeout(150)
  const commands = () => page.evaluate(() => window.__harness.did.filter(([name]) => name !== 'watch'))
  assert.deepEqual(await commands(), [], 'Nobody’s Spotify is touched without asking')
  await button('Listen along on my Spotify', panel).click()
  await page.waitForTimeout(150)
  const [[name, started]] = await commands()
  assert.equal(name, 'play')
  assert.equal(started.id, '4uLU6hMCjMI75M1A2tKUQC')
  assert.ok(Math.abs(started.position - 20500) < 1200, String(started.position))
  assert.equal((await commands()).length, 1)
  await shot('spotify-following')
  await page.evaluate(() => window.__harness.own())
  await room(2, { startedAt: null, position: 25000 })
  await page.waitForTimeout(150)
  assert.equal((await commands()).at(-1)[0], 'pause')
  await button('Stop listening along', panel).click()
  await button('Listen along on my Spotify', panel).waitFor()
  console.log('Sharing Spotify, joining in and leaving passed')

  const expected = errors.filter((e) => !/ERR_FAILED|Failed to load resource/.test(e))
  assert.deepEqual(expected, [])
} catch (e) {
  if (process.env.DRIFTCALL_SCREENSHOTS)
    for (const p of browser.contexts().flatMap((c) => c.pages()))
      await p.screenshot({ path: join(process.env.DRIFTCALL_SCREENSHOTS, 'failure.png') })
  throw e
} finally {
  await browser.close()
  await server.close()
}
