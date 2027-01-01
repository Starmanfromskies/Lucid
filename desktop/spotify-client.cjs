// Talks to Spotify for one member of this PC. No Electron here, so the tests can run it.
//
// Sign-in uses Authorization Code with PKCE: there is no client secret, and the tokens stay in this
// process and in the encrypted file of `store`. They never reach the page or Lucid's servers.
const crypto = require('node:crypto')
const http = require('node:http')
const { setTimeout: wait } = require('node:timers/promises')

const ACCOUNTS = 'https://accounts.spotify.com/'
const API = 'https://api.spotify.com/v1/'
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing'
// The owner registers this address in the Spotify dashboard. Spotify accepts another port for the
// same loopback path, which helps when this one is taken.
const PORT = 43817
const REDIRECT_PATH = '/callback'
const REDIRECT = 'http://127.0.0.1:' + PORT + REDIRECT_PATH
const DASHBOARD = 'https://developer.spotify.com/dashboard/create'
const COVER_LIMIT = 2 * 1024 * 1024
// How often the current song is read: while listening together, for the profile, and with nothing playing.
const EVERY = { live: 4000, presence: 10000, idle: 30000 }

const isClientId = (value) => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)
const isItemId = (value) => typeof value === 'string' && /^[A-Za-z0-9]{22}$/.test(value)
const isCover = (value) =>
  typeof value === 'string' && /^https:\/\/i\.scdn\.co\/image\/[a-f0-9]{16,64}$/.test(value)

function allowed(link) {
  try {
    const url = new URL(link)
    return (
      url.protocol === 'https:' &&
      !url.port &&
      ['accounts.spotify.com', 'api.spotify.com', 'i.scdn.co'].includes(url.hostname)
    )
  } catch {
    return false
  }
}

class SpotifyError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}
const messages = {
  offline: 'Could not reach Spotify. Check your connection.',
  busy: 'Spotify asked Lucid to wait. It tries again shortly.',
  reconnect: 'Your Spotify sign-in has ended. Connect again.',
  setup: 'Spotify does not accept this Client ID. The Lucid owner needs to check it.',
  premium: 'Controlling playback needs Spotify Premium.',
  access: 'This Spotify account has no access yet. The Lucid owner adds it in the Spotify dashboard.',
  device: 'Open Spotify on this PC and play something once, then try again.',
  copied: 'That is not a Client ID Spotify knows. Copy the value named Client ID, not the secret.',
  refused: 'Spotify did not accept this action right now.',
}
const failure = (code) => new SpotifyError(code, messages[code])

function readTrack(item) {
  if (!item || !isItemId(item.id) || typeof item.name !== 'string' || !item.name.trim()) return null
  const episode = item.type === 'episode'
  const images = (episode ? item.images : item.album?.images) ?? []
  // About 300 pixels is enough for every place that shows a cover.
  const cover = [...images]
    .filter((image) => isCover(image?.url))
    .sort((a, b) => Math.abs((a.width || 0) - 300) - Math.abs((b.width || 0) - 300))[0]
  const names = episode ? [item.show?.name] : (item.artists ?? []).map((artist) => artist?.name)
  return {
    id: item.id,
    kind: episode ? 'episode' : 'track',
    title: item.name,
    artist: names.filter(Boolean).join(', '),
    album: (episode ? item.show?.name : item.album?.name) ?? '',
    cover: cover?.url ?? '',
    duration: Math.round(Number(item.duration_ms) || 0),
  }
}

/** The part of Spotify's playback state that Lucid uses. `private` is a private session in Spotify. */
function readPlayer(data, at) {
  const track = data ? readTrack(data.item) : null
  return {
    track,
    playing: !!track && data.is_playing === true,
    position: track ? Math.max(0, Math.min(track.duration, Math.round(Number(data.progress_ms) || 0))) : 0,
    private: data?.device?.is_private_session === true,
    at,
  }
}

const page = (title, text) =>
  `<!doctype html><meta charset="utf-8"><title>Lucid</title><style>body{font:16px system-ui;background:#16171c;color:#f2f3f5;display:grid;place-content:center;height:100vh;margin:0;text-align:center}p{color:#a4a6b0}</style><h1>${title}</h1><p>${text}</p>`

function createSpotify({
  fetcher,
  store,
  openBrowser,
  onStatus = () => {},
  onPlayer = () => {},
  port = PORT,
  clipboard,
  signInMs = 5 * 60000,
  findMs = 20 * 60000,
  lookMs = 600,
  every = EVERY,
  now = Date.now,
}) {
  // `account` is the Lucid user who connected. Another user of this PC never gets their Spotify.
  let owner = 0
  let clientId = ''
  let tokens = null
  let problem = ''
  let connecting = null
  let finding = null
  let copied = ''
  let refreshing = null
  let quietUntil = 0
  let mode = 'off'
  let timer
  let polling = false
  let lastPlaying = false
  let revision = 0

  const status = () => ({
    state: connecting ? 'connecting' : tokens ? 'connected' : 'off',
    name: tokens?.name ?? '',
    problem,
  })
  const announce = () => onStatus(status())

  async function request(url, options = {}) {
    if (now() < quietUntil) throw failure('busy')
    let response
    try {
      response = await fetcher(url, { ...options, signal: AbortSignal.timeout(15000), credentials: 'omit' })
    } catch {
      throw failure('offline')
    }
    if (response.status === 429) {
      const seconds = Number(response.headers.get('retry-after'))
      const text = await response.text().catch(() => '')
      // Quota errors do not clear within seconds.
      const pause = text.includes('QUOTA_EXCEEDED') ? 900 : Number.isFinite(seconds) ? seconds : 30
      quietUntil = now() + Math.max(1, Math.min(pause, 86400)) * 1000
      throw failure('busy')
    }
    if (response.status >= 500) throw failure('offline')
    return response
  }

  async function tokenRequest(fields) {
    const response = await request(ACCOUNTS + 'api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, ...fields }).toString(),
    })
    const data = await response.json().catch(() => ({}))
    if (response.ok && typeof data.access_token === 'string') return data
    if (data.error === 'invalid_grant') throw failure('reconnect')
    throw failure(data.error === 'invalid_client' ? 'setup' : 'refused')
  }

  async function keep(data, name) {
    tokens = {
      name: name ?? tokens?.name ?? '',
      refresh: data.refresh_token || tokens?.refresh,
      access: data.access_token,
      until: now() + (Number(data.expires_in) || 3600) * 1000,
    }
    await store.save(JSON.stringify({ owner, clientId, name: tokens.name, refresh: tokens.refresh }))
  }

  function drop(reason = '') {
    revision++
    tokens = null
    refreshing = null
    problem = reason
    store.clear()
    schedule()
    onPlayer(null)
    announce()
  }

  async function accessToken(force = false) {
    if (!tokens) throw failure('reconnect')
    if (!force && tokens.access && tokens.until - 60000 > now()) return tokens.access
    const own = revision
    // Two requests must not spend the same refresh token.
    refreshing ??= tokenRequest({ grant_type: 'refresh_token', refresh_token: tokens.refresh })
      .then(async (data) => {
        if (own === revision) await keep(data)
      })
      .finally(() => {
        if (own === revision) refreshing = null
      })
    try {
      await refreshing
    } catch (e) {
      // Only a refused refresh token ends the connection. An outage or a wrong setup keeps it.
      if (e.code === 'reconnect' && own === revision && tokens) drop(messages.reconnect)
      throw e
    }
    if (own !== revision || !tokens) throw failure('reconnect')
    return tokens.access
  }

  async function api(method, path, body) {
    const send = async (force) =>
      request(API + path, {
        method,
        headers: {
          Authorization: 'Bearer ' + (await accessToken(force)),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
    let response = await send(false)
    if (response.status === 401) response = await send(true)
    const text = await response.text().catch(() => '')
    if (response.ok) {
      try {
        return text ? JSON.parse(text) : null
      } catch {
        return null
      }
    }
    if (response.status === 401) throw failure('reconnect')
    if (text.includes('PREMIUM_REQUIRED')) throw failure('premium')
    if (response.status === 403 && /registered|dashboard|allowlist/i.test(text)) throw failure('access')
    if (response.status === 404 && path.startsWith('me/player')) throw failure('device')
    throw failure('refused')
  }

  // --- Reading what plays ----------------------------------------------------

  function schedule(wait) {
    clearTimeout(timer)
    if (mode === 'off' || !tokens) return
    const pause = mode === 'live' ? every.live : lastPlaying ? every.presence : every.idle
    timer = setTimeout(poll, Math.max(wait ?? pause, quietUntil - now()))
    timer.unref?.()
  }
  async function poll() {
    if (polling || mode === 'off' || !tokens) return
    polling = true
    const own = revision
    try {
      const asked = now()
      const data = await api('GET', 'me/player?additional_types=track,episode')
      if (own !== revision) return
      // The position was right about halfway through the request.
      const player = readPlayer(data, Math.round((asked + now()) / 2))
      lastPlaying = player.playing
      if (problem) {
        problem = ''
        announce()
      }
      onPlayer(player)
    } catch (e) {
      if (own === revision && tokens && problem !== e.message) {
        problem = e.message
        announce()
      }
      if (own === revision && e.code === 'access') onPlayer(null)
    } finally {
      polling = false
      schedule()
    }
  }

  // --- Sign-in ---------------------------------------------------------------

  function listen(state) {
    let settle
    const answer = new Promise((resolve, reject) => (settle = { resolve, reject }))
    answer.catch(() => {})
    const server = http.createServer((req, res) => {
      let url
      try {
        url = new URL(req.url, 'http://127.0.0.1')
      } catch {
        // A program on this PC can send anything here, for example '//'.
        return res.writeHead(400).end()
      }
      const given = url.searchParams.get('state')
      if (req.method !== 'GET' || url.pathname !== REDIRECT_PATH || given !== state) {
        res.writeHead(404).end()
        return
      }
      const code = url.searchParams.get('code')
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
        Connection: 'close',
      })
      res.end(
        code
          ? page('Spotify answered', 'You can close this tab. Lucid is ready.')
          : page('Not connected', 'Nothing was changed. You can close this tab.'),
      )
      if (code) settle.resolve(code)
      else settle.reject(new SpotifyError('cancelled', ''))
    })
    return new Promise((resolve, reject) => {
      const ready = () =>
        resolve({ answer, cancel: settle.reject, port: server.address().port, close: () => server.close() })
      server.once('error', () => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', ready)
      })
      server.listen(port, '127.0.0.1', ready)
    })
  }

  async function connect() {
    if (connecting) return status()
    if (!owner || !isClientId(clientId)) throw failure('setup')
    const own = ++revision
    problem = ''
    const attempt = (connecting = { cancel() {} })
    announce()
    let door
    try {
      const verifier = crypto.randomBytes(48).toString('base64url')
      const state = crypto.randomBytes(18).toString('base64url')
      door = await listen(state)
      attempt.cancel = () => door.cancel(new SpotifyError('cancelled', ''))
      if (own !== revision) return status()
      const redirect = 'http://127.0.0.1:' + door.port + REDIRECT_PATH
      const link = new URL(ACCOUNTS + 'authorize')
      link.search = new URLSearchParams({
        client_id: clientId,
        response_type: 'code',
        redirect_uri: redirect,
        scope: SCOPES,
        state,
        code_challenge_method: 'S256',
        code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
      }).toString()
      await openBrowser(link.href)
      const late = setTimeout(() => attempt.cancel(), signInMs)
      const code = await door.answer.finally(() => clearTimeout(late))
      const data = await tokenRequest({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirect,
        code_verifier: verifier,
      })
      if (own !== revision) return status()
      tokens = null
      await keep(data, '')
      // Spotify signs everybody in, but answers only accounts that the owner has added.
      const me = await api('GET', 'me')
      if (own !== revision) return status()
      await keep({ access_token: tokens.access, expires_in: (tokens.until - now()) / 1000 }, me?.display_name)
    } catch (e) {
      if (own === revision) {
        const reason = e.code === 'cancelled' ? '' : e.code ? e.message : messages.refused
        if (tokens) drop(reason)
        else problem = reason
      }
    } finally {
      door?.close()
      if (connecting === attempt) connecting = null
      announce()
      schedule(0)
    }
    return status()
  }

  // --- Setup by the Lucid owner ----------------------------------------------

  // Spotify answers a made-up code differently for an app it knows. The secret looks like an ID, and this
  // keeps it from being saved.
  async function known(id) {
    const response = await request(ACCOUNTS + 'api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: id,
        grant_type: 'authorization_code',
        code: 'lucid',
        redirect_uri: REDIRECT,
        code_verifier: crypto.randomBytes(48).toString('base64url'),
      }).toString(),
    })
    const { error } = await response.json().catch(() => ({}))
    // Any other complaint is about the made-up code, so the app exists.
    if (typeof error === 'string') return error !== 'invalid_client'
    throw failure('refused')
  }

  /**
   * Opens the page that creates an app and waits until its Client ID is copied. The clipboard is read
   * only while the owner waits for this, and nothing but a possible ID is used.
   */
  async function find(again = false) {
    finding?.abort()
    const mine = (finding = new AbortController())
    const none = { id: '', problem: '' }
    try {
      if (!again) {
        clipboard.write((copied = REDIRECT))
        await openBrowser(DASHBOARD)
      }
      for (const end = Date.now() + findMs; Date.now() < end;) {
        await wait(lookMs, undefined, { ref: false })
        if (mine.signal.aborted) return none
        const text = clipboard.read()
        if (text === copied) continue
        copied = text
        const id = text.trim().toLowerCase()
        if (!isClientId(id)) continue
        let right
        try {
          right = await known(id)
        } catch (e) {
          // Without a connection the same value is checked again a little later.
          await wait(lookMs * 5, undefined, { ref: false })
          copied = ''
          return mine.signal.aborted ? none : { id: '', problem: e.message }
        }
        if (mine.signal.aborted) return none
        return right ? { id, problem: '' } : { id: '', problem: messages.copied }
      }
      return none
    } finally {
      if (finding === mine) finding = null
    }
  }

  // --- What the page may ask -------------------------------------------------

  /** Restores the connection of this Lucid user. A new Client ID needs a new sign-in. */
  async function open(user, id) {
    const same = user === owner && id === clientId
    if (same) return status()
    connecting?.cancel()
    revision++
    const own = revision
    owner = Number.isSafeInteger(user) && user > 0 ? user : 0
    clientId = isClientId(id) ? id : ''
    tokens = null
    problem = ''
    if (!owner || !clientId) return status()
    let saved
    try {
      saved = JSON.parse((await store.load()) || 'null')
    } catch {}
    if (own !== revision || !saved) return status()
    if (saved.owner === owner && saved.clientId === clientId && typeof saved.refresh === 'string') {
      tokens = { name: String(saved.name ?? ''), refresh: saved.refresh, access: '', until: 0 }
      schedule(0)
    }
    announce()
    return status()
  }

  async function command(method, path, body) {
    try {
      await api(method, path, body)
    } finally {
      // Spotify needs a moment until the new state can be read.
      if (tokens) schedule(700)
    }
  }

  async function play(value) {
    if (!value) return command('PUT', 'me/player/play')
    const { kind, id, position } = value
    if (!isItemId(id)) throw failure('refused')
    const body = {
      uris: ['spotify:' + (kind === 'episode' ? 'episode' : 'track') + ':' + id],
      position_ms: Math.max(0, Math.round(Number(position) || 0)),
    }
    try {
      await command('PUT', 'me/player/play', body)
    } catch (e) {
      if (e.code !== 'device') throw e
      const found = ((await api('GET', 'me/player/devices'))?.devices ?? []).filter(
        (device) => typeof device?.id === 'string' && !device.is_restricted,
      )
      const device = found.find((d) => d.type === 'Computer') ?? found[0]
      if (!device) throw e
      await command('PUT', 'me/player/play?device_id=' + encodeURIComponent(device.id), body)
    }
  }

  async function cover(link) {
    if (!isCover(link)) throw failure('refused')
    let response
    try {
      response = await fetcher(link, {
        signal: AbortSignal.timeout(20000),
        credentials: 'omit',
        redirect: 'error',
      })
    } catch {
      throw failure('offline')
    }
    if (!response.ok || !(Number(response.headers.get('content-length') ?? 0) <= COVER_LIMIT))
      throw failure('refused')
    const bytes = Buffer.from(await response.arrayBuffer())
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8
    const png = bytes.toString('latin1', 1, 4) === 'PNG'
    if (bytes.length > COVER_LIMIT || !(jpeg || png)) throw failure('refused')
    return { bytes, mime: jpeg ? 'image/jpeg' : 'image/png' }
  }

  return {
    status,
    open,
    connect,
    find,
    findStop: () => finding?.abort(),
    cancel: () => connecting?.cancel(),
    disconnect() {
      connecting?.cancel()
      drop()
    },
    /** 'off', 'presence' for the profile, or 'live' while listening together. */
    watch(next) {
      if (!['off', 'presence', 'live'].includes(next) || next === mode) return
      const faster = next !== 'off' && mode !== 'live'
      mode = next
      schedule(faster ? 0 : undefined)
    },
    play,
    pause: () => command('PUT', 'me/player/pause'),
    seek: (ms) => command('PUT', 'me/player/seek?position_ms=' + Math.max(0, Math.round(Number(ms) || 0))),
    next: () => command('POST', 'me/player/next'),
    previous: () => command('POST', 'me/player/previous'),
    cover,
    close() {
      finding?.abort()
      connecting?.cancel()
      mode = 'off'
      clearTimeout(timer)
    },
  }
}

module.exports = { createSpotify, readTrack, readPlayer, allowed, REDIRECT, PORT }
