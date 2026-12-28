import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { allowed, createSpotify, readPlayer, readTrack, REDIRECT } from '../desktop/spotify-client.cjs'
import { spotifyRedirect } from '../src/spotifyRedirect.ts'

const CLIENT = 'a'.repeat(32)
const ID = '4uLU6hMCjMI75M1A2tKUQC'
const COVER = 'https://i.scdn.co/image/ab67616d0000b2735755e164993798e0c9ef7d7a'
const item = {
  id: ID,
  type: 'track',
  name: 'Song',
  duration_ms: 200000,
  artists: [{ name: 'One' }, { name: 'Two' }],
  album: {
    name: 'Album',
    images: [
      { url: COVER.replace('7d7a', '7d00'), width: 640 },
      { url: COVER, width: 300 },
    ],
  },
}

// A small Spotify. `answers` maps "METHOD path" to a response or a function that returns one.
function world(t, answers = {}, options = {}) {
  const calls = []
  let file = options.file ?? ''
  let time = 1_000_000
  let token = 0
  const json = (body, status = 200, headers) => new Response(JSON.stringify(body), { status, headers })
  const table = {
    'POST /api/token': () =>
      json({ access_token: 'access-' + ++token, refresh_token: 'refresh-' + token, expires_in: 3600 }),
    'GET /v1/me': () => json({ display_name: 'Ada' }),
    'GET /v1/me/player': () => new Response(null, { status: 204 }),
    ...answers,
  }
  const seen = { status: [], player: [] }
  const spotify = createSpotify({
    async fetcher(link, init) {
      const url = new URL(link)
      calls.push({ key: (init.method ?? 'GET') + ' ' + url.pathname, url, ...init })
      const answer = table[(init.method ?? 'GET') + ' ' + url.pathname]
      if (!answer) return json({ error: { message: 'Missing' } }, 400)
      const result = typeof answer === 'function' ? answer(init, url) : answer
      if (result instanceof Error) throw result
      return result.clone()
    },
    store: {
      load: async () => file,
      save: async (text) => (file = text),
      clear: () => (file = ''),
    },
    openBrowser: async (link) => {
      const url = new URL(link)
      calls.push({ key: 'BROWSER', url })
      await options.browser?.(url)
    },
    onStatus: (s) => seen.status.push(s),
    onPlayer: (p) => seen.player.push(p),
    port: 0,
    every: { live: 5, presence: 5, idle: 5 },
    now: () => time,
    ...options.client,
  })
  t.after(() => spotify.close())
  return {
    spotify,
    calls,
    seen,
    json,
    table,
    keys: () => calls.map((c) => c.key),
    file: () => file,
    pass: (ms) => (time += ms),
  }
}
const accept = (url) =>
  void fetch(url.searchParams.get('redirect_uri') + '?code=abc&state=' + url.searchParams.get('state'))
const saved = (more) => JSON.stringify({ owner: 7, clientId: CLIENT, name: 'Ada', refresh: 'old', ...more })

test('signs in with PKCE on the loopback address and keeps only the refresh token', async (t) => {
  const w = world(t, {}, { browser: accept })
  await w.spotify.open(7, CLIENT)
  const status = await w.spotify.connect()
  assert.deepEqual(status, { state: 'connected', name: 'Ada', problem: '' })
  const { url } = w.calls.find((c) => c.key === 'BROWSER')
  assert.equal(url.origin + url.pathname, 'https://accounts.spotify.com/authorize')
  assert.match(url.searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/callback$/)
  assert.equal(url.searchParams.get('client_secret'), null)
  const body = new URLSearchParams(w.calls.find((c) => c.key === 'POST /api/token').body)
  assert.equal(
    createHash('sha256').update(body.get('code_verifier')).digest('base64url'),
    url.searchParams.get('code_challenge'),
  )
  assert.equal(body.get('redirect_uri'), url.searchParams.get('redirect_uri'))
  assert.deepEqual(JSON.parse(w.file()), {
    owner: 7,
    clientId: CLIENT,
    name: 'Ada',
    refresh: 'refresh-1',
  })
  w.spotify.disconnect()
  assert.equal(w.file(), '')
  assert.equal(w.spotify.status().state, 'off')
})

test('ignores answers with a wrong state and handles refusing and cancelling', async (t) => {
  const w = world(
    t,
    {},
    {
      browser: async (url) => {
        const back = url.searchParams.get('redirect_uri')
        assert.equal((await fetch(back + '?code=evil&state=guess')).status, 404)
        void fetch(back + '?error=access_denied&state=' + url.searchParams.get('state'))
      },
    },
  )
  await assert.rejects(w.spotify.connect(), { code: 'setup' })
  await w.spotify.open(7, CLIENT)
  assert.deepEqual(await w.spotify.connect(), { state: 'off', name: '', problem: '' })
  assert.ok(!w.keys().includes('POST /api/token'))
  const slow = world(t)
  await slow.spotify.open(7, CLIENT)
  const waiting = slow.spotify.connect()
  await sleep(30)
  assert.equal(slow.spotify.status().state, 'connecting')
  slow.spotify.cancel()
  assert.equal((await waiting).state, 'off')
})

test('explains an account that the owner has not added', async (t) => {
  const w = world(
    t,
    {
      'GET /v1/me': () => new Response('User not registered in the Developer Dashboard', { status: 403 }),
    },
    { browser: accept },
  )
  await w.spotify.open(7, CLIENT)
  const status = await w.spotify.connect()
  assert.equal(status.state, 'off')
  assert.match(status.problem, /no access yet/)
  assert.equal(w.file(), '')
})

test('restores the connection only for the same Lucid user and Client ID', async (t) => {
  for (const [user, client, state] of [
    [7, CLIENT, 'connected'],
    [8, CLIENT, 'off'],
    [7, 'b'.repeat(32), 'off'],
    [7, '', 'off'],
  ]) {
    const w = world(t, {}, { file: saved() })
    assert.equal((await w.spotify.open(user, client)).state, state)
  }
})

test('refreshes once for parallel requests, stores a new refresh token and survives outages', async (t) => {
  const w = world(t, { 'PUT /v1/me/player/pause': () => new Response(null, { status: 204 }) })
  const again = world(t, w.table, { file: saved() })
  await again.spotify.open(7, CLIENT)
  await Promise.all([again.spotify.pause(), again.spotify.pause()])
  assert.equal(again.keys().filter((k) => k === 'POST /api/token').length, 1)
  assert.equal(JSON.parse(again.file()).refresh, 'refresh-1')
  // Down for a while: the connection stays.
  again.pass(3600_000)
  again.table['POST /api/token'] = Error('no network')
  await assert.rejects(again.spotify.pause(), { code: 'offline' })
  again.table['POST /api/token'] = again.json({ error: 'invalid_client' }, 401)
  await assert.rejects(again.spotify.pause(), { code: 'setup' })
  assert.equal(again.spotify.status().state, 'connected')
  again.table['POST /api/token'] = again.json({ error: 'invalid_grant' }, 400)
  await assert.rejects(again.spotify.pause(), { code: 'reconnect' })
  assert.equal(again.spotify.status().state, 'off')
  assert.equal(again.file(), '')
})

test('waits as long as Spotify asks', async (t) => {
  const w = world(
    t,
    { 'PUT /v1/me/player/pause': new Response('', { status: 429, headers: { 'retry-after': '20' } }) },
    { file: saved() },
  )
  await w.spotify.open(7, CLIENT)
  await assert.rejects(w.spotify.pause(), { code: 'busy' })
  const before = w.calls.length
  w.pass(19000)
  await assert.rejects(w.spotify.pause(), { code: 'busy' })
  assert.equal(w.calls.length, before)
  w.pass(2000)
  w.table['PUT /v1/me/player/pause'] = new Response(null, { status: 204 })
  await w.spotify.pause()
})

test('starts a song on this PC when no device is active', async (t) => {
  let tries = 0
  const w = world(
    t,
    {
      'PUT /v1/me/player/play': () =>
        ++tries === 1
          ? new Response('{"error":{"reason":"NO_ACTIVE_DEVICE"}}', { status: 404 })
          : new Response(null, { status: 204 }),
      'GET /v1/me/player/devices': () =>
        new Response(
          JSON.stringify({
            devices: [
              { id: 'phone', type: 'Smartphone' },
              { id: 'pc', type: 'Computer' },
            ],
          }),
        ),
    },
    { file: saved() },
  )
  await w.spotify.open(7, CLIENT)
  await w.spotify.play({ kind: 'track', id: ID, position: 1234.4 })
  const last = w.calls.findLast((c) => c.key === 'PUT /v1/me/player/play')
  assert.equal(last.url.searchParams.get('device_id'), 'pc')
  assert.deepEqual(JSON.parse(last.body), { uris: ['spotify:track:' + ID], position_ms: 1234 })
  await assert.rejects(w.spotify.play({ kind: 'track', id: '../me' }), { code: 'refused' })
  w.table['PUT /v1/me/player/play'] = new Response('{"error":{"reason":"PREMIUM_REQUIRED"}}', { status: 403 })
  await assert.rejects(w.spotify.play(), { code: 'premium' })
})

test('reads the current song only while someone watches', async (t) => {
  const w = world(
    t,
    {
      'GET /v1/me/player': () => new Response(JSON.stringify({ is_playing: true, progress_ms: 5000, item })),
    },
    { file: saved() },
  )
  await w.spotify.open(7, CLIENT)
  await sleep(20)
  assert.equal(w.seen.player.length, 0)
  w.spotify.watch('presence')
  await sleep(40)
  assert.ok(w.seen.player.length >= 2)
  assert.deepEqual(w.seen.player[0], {
    track: {
      id: ID,
      kind: 'track',
      title: 'Song',
      artist: 'One, Two',
      album: 'Album',
      cover: COVER,
      duration: 200000,
    },
    playing: true,
    position: 5000,
    private: false,
    at: 1_000_000,
  })
  w.spotify.watch('off')
  await sleep(15)
  const count = w.seen.player.length
  await sleep(30)
  assert.equal(w.seen.player.length, count)
})

test('the setup opens Spotify once and takes only a copied Client ID that Spotify knows', async (t) => {
  let board = 'private note'
  let answer = 'offline'
  const w = world(
    t,
    {
      'POST /api/token': () =>
        answer === 'offline' ? new Error('no network') : w.json({ error: answer }, 400),
    },
    { client: { lookMs: 2, clipboard: { read: () => board, write: (text) => (board = text) } } },
  )
  const asked = () => w.calls.filter((c) => c.key === 'POST /api/token')
  const first = w.spotify.find()
  await sleep(15)
  assert.equal(board, REDIRECT)
  assert.equal(w.calls[0].url.href, 'https://developer.spotify.com/dashboard/create')
  board = 'something else'
  await sleep(15)
  assert.equal(asked().length, 0, 'Other clipboard texts go nowhere')
  board = ' ' + 'B'.repeat(32) + ' '
  assert.match((await first).problem, /Could not reach Spotify/)
  // The same value is checked again once Spotify answers. The secret looks like an ID.
  answer = 'invalid_client'
  assert.match((await w.spotify.find(true)).problem, /not a Client ID/)
  answer = 'invalid_grant'
  const last = w.spotify.find(true)
  await sleep(15)
  assert.equal(asked().length, 2, 'A refused value is not checked twice')
  board = CLIENT
  assert.deepEqual(await last, { id: CLIENT, problem: '' })
  assert.equal(new URLSearchParams(asked().at(-1).body).get('client_id'), CLIENT)
  assert.equal(w.keys().filter((k) => k === 'BROWSER').length, 1)
  const stopped = w.spotify.find()
  w.spotify.findStop()
  assert.deepEqual(await stopped, { id: '', problem: '' })
})

test('checks what it reads and where it may connect', () => {
  assert.equal(spotifyRedirect, REDIRECT)
  assert.equal(readTrack({ ...item, id: null }), null)
  assert.equal(readTrack({ ...item, album: { images: [{ url: 'http://i.scdn.co/image/x' }] } }).cover, '')
  assert.equal(readTrack({ id: ID, type: 'episode', name: 'E', show: { name: 'Show' } }).artist, 'Show')
  assert.equal(readPlayer(null, 1).track, null)
  assert.equal(readPlayer({ item, device: { is_private_session: true } }, 1).private, true)
  assert.ok(allowed('https://api.spotify.com/v1/me'))
  for (const link of [
    'http://api.spotify.com/',
    'https://api.spotify.com.evil.example/',
    'https://api.spotify.com:8443/',
    'x',
  ])
    assert.ok(!allowed(link))
})
