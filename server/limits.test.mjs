import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { request } from 'node:https'
import { tmpdir } from 'node:os'
import { connect } from 'node:tls'
import { join } from 'node:path'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { WebSocket } from 'ws'
import { start } from './index.mjs'
import {
  createLanes,
  createLimits,
  MAX_OWNED_SERVERS,
  MAX_SOCKETS,
  MAX_UPLOADS,
  RULES,
  watchStall,
} from './limits.mts'

test('a limit allows a burst, refuses the rest and refills over time', () => {
  const limits = createLimits()
  const { burst, ms } = RULES.send
  for (let i = 0; i < burst; i++) assert.equal(limits.take('send', 1, 1000), true)
  assert.equal(limits.take('send', 1, 1000), false)
  assert.equal(limits.take('send', 2, 1000), true)
  assert.equal(limits.take('message', 1, 1000), true)
  assert.equal(limits.take('send', 1, 1000 + Math.ceil(ms / burst)), true)
  assert.equal(limits.take('send', 1, 1000 + Math.ceil(ms / burst)), false)
  // A clock that jumps back never adds or removes an allowance.
  assert.equal(limits.take('send', 1, 0), false)
})

const random = () => randomBytes(32).toString('hex')
async function core(t, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-limits-'))
  const config = {
    HOST: '127.0.0.1',
    PORT: 0,
    DB: join(dir, 'test.sqlite'),
    UPDATES: dir,
    TLS_CERT: join(dir, 'cert.pem'),
    TLS_KEY: join(dir, 'key.pem'),
    INVITE: random(),
    LK_KEY: random(),
    LK_SECRET: random(),
    MIN_FREE_BYTES: 0,
    ...extra,
  }
  const git = 'C:/Program Files/Git/usr/bin/openssl.exe'
  const args = '-x509 -newkey rsa:2048 -nodes -days 1'.split(' ')
  const names = ['-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1']
  execFileSync(
    existsSync(git) ? git : 'openssl',
    ['req', ...args, '-keyout', config.TLS_KEY, '-out', config.TLS_CERT, ...names],
    { stdio: 'pipe' },
  )
  const ca = readFileSync(config.TLS_CERT)
  const app = start(config)
  await once(app, 'listening')
  const { port } = app.address()
  const sockets = []
  t.after(async () => {
    for (const ws of sockets) ws.terminate()
    app.close()
    await once(app, 'close')
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  function call(action, body = {}, token, { from, headers = {} } = {}) {
    return new Promise((resolve, reject) => {
      const data = JSON.stringify(body)
      const req = request(
        {
          host: config.HOST,
          port,
          ca,
          agent: false,
          localAddress: from,
          method: 'POST',
          path: '/api/' + action,
          headers: {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(data),
            ...(token ? { authorization: 'Bearer ' + token } : {}),
            ...headers,
          },
        },
        (res) => {
          const parts = []
          res.on('data', (part) => parts.push(part))
          res.on('end', () => {
            const raw = Buffer.concat(parts)
            const text = res.headers['content-encoding'] === 'gzip' ? gunzipSync(raw) : raw
            resolve({ status: res.statusCode, headers: res.headers, size: raw.length, ...JSON.parse(text) })
          })
        },
      )
      req.on('error', reject)
      req.end(data)
    })
  }
  async function socket(token) {
    const ws = new WebSocket(`wss://127.0.0.1:${port}/ws`, { ca })
    sockets.push(ws)
    ws.events = []
    await once(ws, 'open')
    ws.send(JSON.stringify({ type: 'auth', token }))
    await new Promise((resolve) =>
      ws.on('message', (raw) => {
        const event = JSON.parse(raw)
        ws.events.push(event.type)
        if (event.type === 'ready') resolve()
      }),
    )
    return ws
  }
  const password = 'correct-horse-1'
  const join_ = async (username, invite) => (await call('register', { username, password, invite })).token
  const owner = await join_('owner', config.INVITE)
  return { config, port, ca, call, socket, password, register: join_, owner }
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('an unknown gateway gets no socket', { timeout: 30000 }, async (t) => {
  const { port, ca, call, owner } = await core(t)
  const ws = new WebSocket(`wss://127.0.0.1:${port}/node`, {
    ca,
    headers: { authorization: 'Bearer ' + 'a'.repeat(64) },
  })
  let opened = false
  ws.on('open', () => (opened = true))
  await once(ws, 'error')
  assert.equal(opened, false)
  assert.equal((await call('state', {}, owner)).status, 200)
})

test('wrong passwords lock only the address they came from', { timeout: 30000 }, async (t) => {
  const { call, password } = await core(t)
  const wrong = { username: 'owner', password: 'not-the-password' }
  for (let i = 0; i < 10; i++)
    assert.equal((await call('login', wrong, null, { from: '127.0.0.2' })).status, 401)
  const right = { username: 'owner', password }
  assert.equal((await call('login', right, null, { from: '127.0.0.2' })).status, 429)
  const { token, status } = await call('login', right, null, { from: '127.0.0.3' })
  assert.equal(status, 200)
  // The lockout above does not stop the member from changing the password either.
  assert.equal((await call('password', { current: password, next: 'another-pass-2' }, token)).status, 200)
})

test(
  'small attachments respect the member quota and the free space reserve',
  { timeout: 30000 },
  async (t) => {
    const { config, call, owner } = await core(t, { USER_QUOTA_BYTES: 2500 })
    const channelId = (await call('state', {}, owner)).servers[0].channels[0].id
    const file = { name: 'a.bin', data: Buffer.alloc(1000, 7).toString('base64') }
    const send = () => call('send', { channelId, file }, owner)
    const first = await send()
    assert.equal(first.status, 200)
    assert.equal((await send()).status, 200)
    const refused = await send()
    assert.equal(refused.status, 413)
    assert.match(refused.error, /Files you share are limited/)
    await call('delete', { messageId: first.message.id }, owner)
    assert.equal((await send()).status, 200)
    delete config.USER_QUOTA_BYTES
    config.MIN_FREE_BYTES = Number.MAX_SAFE_INTEGER
    assert.equal((await send()).status, 507)
    const pixel = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
    assert.equal((await call('uploadPicture', { data: pixel }, owner)).status, 507)
    // Text still works on a full disk.
    assert.equal((await call('send', { channelId, text: 'hi' }, owner)).status, 200)
  },
)

test('messages, servers and socket frames are limited per member', { timeout: 30000 }, async (t) => {
  const { call, socket, owner, register } = await core(t)
  const channelId = (await call('state', {}, owner)).servers[0].channels[0].id
  const sent = await Promise.all(
    Array.from({ length: 60 }, (_, i) => call('send', { channelId, text: 'n' + i }, owner)),
  )
  const accepted = sent.filter((r) => r.status === 200).length
  assert.ok(accepted >= RULES.send.burst && accepted < 60, String(accepted))
  assert.ok(sent.every((r) => r.status === 200 || r.status === 429))

  const guest = await register('guest')
  const made = []
  for (let i = 0; i <= RULES.createServer.burst; i++)
    made.push((await call('createServer', { name: 's' }, guest)).status)
  assert.equal(made.at(-1), 429)
  assert.ok(made.slice(0, -1).every((status) => status === 200))
  assert.ok(MAX_OWNED_SERVERS >= RULES.createServer.burst)

  const ws = await socket(guest)
  const closed = once(ws, 'close')
  for (let i = 0; i < 400; i++) ws.send('{"type":"clock","sent":1}')
  assert.equal((await closed)[0], 1008)
})

test('a change reloads only the members who can see it', { timeout: 30000 }, async (t) => {
  const { call, socket, owner, register } = await core(t)
  const { invite } = (await call('state', {}, owner)).servers[0]
  const friend = await register('friend', invite)
  const stranger = await register('stranger')
  const near = await socket(owner)
  const far = await socket(stranger)
  await pause(200)
  near.events.length = far.events.length = 0
  const member = await socket(friend)
  await pause(200)
  assert.ok(near.events.includes('state'))
  assert.ok(!far.events.includes('state'))
  const people = async () => (await call('state', {}, owner)).users
  const id = (await people()).find((u) => u.username === 'friend').id
  assert.equal((await people()).find((u) => u.id === id).online, true)

  near.events.length = far.events.length = 0
  await call('profile', { displayName: 'New name', status: 'hey' }, friend)
  await pause(200)
  assert.ok(near.events.includes('state'))
  assert.ok(!far.events.includes('state'))
  const shown = (await people()).find((u) => u.id === id)
  assert.equal(shown.displayName, 'New name')
  assert.equal(shown.status, 'hey')

  // Friend requests reach a member without a shared server.
  await call('friend', { username: 'stranger' }, friend)
  await pause(200)
  assert.ok(far.events.includes('state'))

  // Someone who is removed also reloads, and the others see that they left.
  near.events.length = member.events.length = 0
  await call('kick', { serverId: 1, userId: id }, owner)
  await pause(200)
  assert.ok(member.events.includes('state'))
  assert.equal((await call('state', {}, friend)).servers.length, 0)

  const closed = once(member, 'close')
  member.close()
  await closed
})

test('the state is compressed for clients that accept it', { timeout: 30000 }, async (t) => {
  const { call, owner } = await core(t)
  for (let i = 0; i < 30; i++)
    await call('createChannel', { serverId: 1, name: 'room-' + i, type: 'text' }, owner)
  const plain = await call('state', {}, owner)
  const packed = await call('state', {}, owner, { headers: { 'accept-encoding': 'gzip, deflate, br' } })
  assert.equal(plain.headers['content-encoding'], undefined)
  assert.equal(packed.headers['content-encoding'], 'gzip')
  assert.ok(packed.size < plain.size / 3)
  assert.deepEqual(packed.servers, plain.servers)
})

// Stands in for LiveKit. It reads a URL like Go: a part with ';' is skipped and '#' ends nothing.
async function mediaServer(t, roomNames) {
  const calls = []
  const admitted = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      const method = req.url.split('/').pop()
      calls.push({ method, ...JSON.parse(body || '{}') })
      const answer = method === 'ListRooms' ? { rooms: roomNames().map((name) => ({ name })) } : {}
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer))
    })
  })
  const sockets = new Set()
  server.on('upgrade', (req, socket) => {
    sockets.add(socket)
    socket.on('error', () => {})
    const tokens = req.url
      .slice(req.url.indexOf('?') + 1)
      .split('&')
      .filter((part) => !part.includes(';') && part.startsWith('access_token='))
    admitted.push(decodeURIComponent(tokens[0]?.slice(13) ?? ''))
    socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    for (const socket of sockets) socket.destroy()
    server.closeAllConnections()
    server.close()
  })
  return { calls, admitted, port: server.address().port }
}

test('only members stay in a call, whatever their app sends', { timeout: 40000 }, async (t) => {
  let open = []
  const media = await mediaServer(t, () => open)
  const { port, ca, call, register, socket, owner } = await core(t, {
    LK_PORT: media.port,
    CALL_CHECK_MS: 300,
  })
  const clients = []
  const raw = (path) =>
    new Promise((resolve, reject) => {
      const client = connect({ host: '127.0.0.1', port, ca }, () =>
        client.write(
          `GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n` +
            'Sec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\nSec-WebSocket-Version: 13\r\n\r\n',
        ),
      )
      clients.push(client)
      client.on('error', reject)
      client.once('data', (data) => resolve(Number(/^HTTP\/1\.1 (\d+)/.exec(data)[1])))
    })
  const voice = (server) => server.channels.find((c) => c.type === 'voice').id
  const room = (await call('state', {}, owner)).servers[0]
  const mallory = await register('mallory', room.invite)
  await call('createServer', { name: 'Mine' }, mallory)
  const state = await call('state', {}, mallory)
  const own = voice(state.servers.find((s) => s.name === 'Mine'))
  const old = (await call('voice', { encrypted: true, channelId: voice(room) }, mallory)).token
  assert.equal(await raw('/rtc?access_token=' + old), 101)
  await call('kick', { serverId: room.id, userId: state.me }, owner)
  assert.equal(await raw('/rtc?access_token=' + old), 403)
  const { token } = await call('voice', { encrypted: true, channelId: own }, mallory)
  media.admitted.length = 0
  for (const trick of [
    `access_token=${token};#&access_token=${old}`,
    `access_token=${token}#&access_token=${old}`,
    `x=;#&access_token=${old}&access_token=${token}`,
    `access_token=${token}&access_token=${old}`,
    `access_token=${token}&a=%26access_token%3D${old}`,
    `access_token=${token}&a;access_token=${old}`,
  ]) {
    await raw('/rtc?' + trick)
    await raw('/rtc/v1?' + trick)
  }
  assert.ok(media.admitted.length)
  assert.ok(media.admitted.every((sent) => sent === token))
  const check = (query) =>
    new Promise((resolve, reject) =>
      request({ host: '127.0.0.1', port, ca, path: '/rtc/validate?' + query }, (res) =>
        resolve(res.resume().statusCode),
      )
        .on('error', reject)
        .end(),
    )
  assert.equal(await check('access_token=' + token), 200)
  assert.equal(await check(`access_token=${token}&access_token=${old}`), 400)

  // Mallory never reports the call. The suspension asks LiveKit for the rooms instead.
  const { token: panel } = await call('adminLogin', { username: 'owner', password: 'correct-horse-1' })
  open = ['channel-' + own, 'channel-4711', 'other']
  const removed = (channel) =>
    media.calls.some(
      (c) =>
        c.method === 'RemoveParticipant' &&
        c.room === 'channel-' + channel &&
        c.identity === String(state.me),
    )
  const until = async (done) => {
    for (let i = 0; i < 100 && !done(); i++) await pause(50)
    assert.ok(done())
  }
  media.calls.length = 0
  assert.equal((await call('admin', { op: 'suspend', userId: state.me }, panel)).status, 200)
  await until(() => removed(own) && removed(4711))
  await call('admin', { op: 'resume', userId: state.me }, panel)

  // A new password ends the calls of others, not the one of this session.
  const again = (await call('login', { username: 'mallory', password: 'correct-horse-1' })).token
  const ws = await socket(again)
  ws.send(JSON.stringify({ type: 'voice', channelId: own }))
  await pause(200)
  media.calls.length = 0
  const change = { current: 'correct-horse-1', next: 'correct-horse-2' }
  // LiveKit renews a token inside a call, so the time limit in it never ends one by itself.
  const mine = (await call('voice', { encrypted: true, channelId: own }, again)).token
  const stolen = (await call('login', { username: 'mallory', password: 'correct-horse-1' })).token
  const theirs = (await call('voice', { encrypted: true, channelId: own }, stolen)).token
  assert.equal(await raw('/rtc?access_token=' + theirs), 101)
  assert.equal((await call('password', change, again)).status, 200)
  assert.equal(await raw('/rtc?access_token=' + theirs), 403)
  assert.equal(await raw('/rtc?access_token=' + mine), 101)
  await until(() => removed(4711))
  assert.equal(removed(own), false)
  await call('logoutAll', {}, again)
  assert.equal(await raw('/rtc?access_token=' + mine), 403)
  await until(() => removed(own))
  for (const client of clients) client.destroy()
})

const png = (width, height, bytes = 64) => {
  const file = Buffer.alloc(bytes)
  file.write('89504e470d0a1a0a0000000d49484452', 'hex')
  file.writeUInt32BE(width, 16)
  file.writeUInt32BE(height, 20)
  return file
}

test('picture bombs and disguised names reach nobody', { timeout: 30000 }, async (t) => {
  const { port, ca, call, owner } = await core(t)
  const channelId = (await call('state', {}, owner)).servers[0].channels[0].id
  const send = (name, data) =>
    call('send', { channelId, file: { name, data: data.toString('base64') } }, owner)
  assert.equal((await send('cat.png', png(16000, 16000))).status, 413)
  assert.equal((await send('CAT.JPG ', png(16000, 16000))).status, 413)
  assert.equal((await send('cat.png', png(4000, 3000))).status, 200)
  // Never opened by the app.
  assert.equal((await send('cat.bin', png(16000, 16000))).status, 200)
  const avatar = (data) =>
    call('uploadPicture', { data: 'data:image/png;base64,' + data.toString('base64') }, owner)
  assert.equal((await avatar(png(12000, 12000))).status, 413)
  assert.equal((await avatar(png(5712, 4284))).status, 200)
  // The same for a file that streams to the disk.
  const upload = (data) =>
    new Promise((resolve, reject) => {
      const meta = Buffer.from(JSON.stringify({ channelId, name: 'big.png' })).toString('base64')
      request(
        {
          host: '127.0.0.1',
          port,
          ca,
          method: 'POST',
          path: '/api/upload',
          headers: { authorization: 'Bearer ' + owner, 'content-length': data.length, 'x-drift-meta': meta },
        },
        (res) => resolve(res.resume().statusCode),
      )
        .on('error', reject)
        .end(data)
    })
  assert.equal(await upload(png(20000, 20000, 8388609)), 413)
  assert.equal(await upload(png(12000, 9000, 8388609)), 200)

  const tricky = await send('holiday\u202egpj.exe', Buffer.from('x'))
  assert.equal(tricky.message.file.name, 'holidaygpj.exe')
  await call('profile', { displayName: 'Ali\u202e nimdA\u2066' }, owner)
  const me = (await call('state', {}, owner)).users[0]
  assert.equal(me.displayName, 'Ali nimdA')
  await call('profile', { displayName: 'می\u200cخوام' }, owner)
  assert.equal((await call('state', {}, owner)).users[0].displayName, 'می\u200cخوام')
})

test('idle uploads and large bodies of one member stop nobody else', { timeout: 30000 }, async (t) => {
  const { config, port, ca, call, register, owner } = await core(t)
  const server = (await call('state', {}, owner)).servers[0]
  const channelId = server.channels[0].id
  const eve = await register('eve', server.invite)
  const meta = Buffer.from(JSON.stringify({ channelId, name: 'big.bin' })).toString('base64')
  const upload = (token, size) => {
    const req = request({
      host: '127.0.0.1',
      port,
      ca,
      agent: false,
      method: 'POST',
      path: '/api/upload',
      headers: { authorization: 'Bearer ' + token, 'content-length': size, 'x-drift-meta': meta },
    })
    req.on('error', () => {})
    t.after(() => req.destroy())
    req.answer = once(req, 'response').then(([res]) => res.resume().statusCode)
    req.answer.catch(() => {})
    return req
  }
  for (let i = 0; i < MAX_UPLOADS; i++) upload(eve, 1_000_000_000).write('x')
  await pause(400)
  const fifth = upload(eve, 1_000_000_000)
  fifth.write('x')
  assert.equal(await fifth.answer, 429)
  // All free space above this reserve is promised to Eve four times over.
  const { bavail, bsize } = (await import('node:fs')).statfsSync(config.UPDATES)
  config.MIN_FREE_BYTES = Math.max(0, bavail * bsize - 1_500_000_000)
  const other = upload(owner, 8388609)
  other.end(Buffer.alloc(8388609))
  assert.equal(await other.answer, 200)
  // Only the panel may send large admin commands.
  const big = { op: 'dashboard', fill: 'x'.repeat(100000) }
  assert.equal((await call('admin', big, eve)).status, 413)
})

test('strangers stay unknown and sockets are limited per member', { timeout: 30000 }, async (t) => {
  const { call, register, socket, owner } = await core(t)
  const server = (await call('state', {}, owner)).servers[0]
  const eve = await register('eve')
  const far = await register('far', server.invite)
  await call('profile', { bio: 'Secret', status: 'Busy', displayName: 'Far' }, far)
  const online = await socket(far)
  const id = (await call('state', {}, far)).me
  assert.equal((await call('block', { userId: id, block: true }, eve)).status, 400)
  assert.deepEqual(
    (await call('state', {}, eve)).users.map((u) => u.username),
    ['eve'],
  )
  const seen = async () => (await call('state', {}, eve)).users.find((u) => u.id === id)
  await call('friend', { username: 'far' }, eve)
  const pending = await seen()
  assert.equal(pending.displayName, 'Far')
  assert.equal(pending.online, false)
  for (const key of ['bio', 'lastSeen', 'joined', 'role', 'game']) assert.equal(key in pending, false, key)
  assert.equal(pending.status, '')
  await call('friend', { username: 'eve' }, far)
  const friend = await seen()
  assert.equal(friend.online, true)
  assert.equal(friend.bio, 'Secret')
  assert.equal((await call('block', { userId: id, block: true }, eve)).status, 200)
  assert.equal((await seen()).online, false)
  assert.equal((await call('block', { userId: id, block: false }, eve)).status, 200)

  const closed = once(online, 'close')
  for (let i = 0; i < MAX_SOCKETS; i++) await socket(far)
  assert.equal((await closed)[0], 4000)
})

test('a stalled transfer ends and files wait for their lane', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let ended = 0
  const stall = watchStall(() => ended++, { ms: 1000, bytes: 10 })
  stall.seen(10)
  t.mock.timers.tick(1000)
  assert.equal(ended, 0)
  stall.seen(9)
  t.mock.timers.tick(1000)
  assert.equal(ended, 1)
  stall.stop()
  const enter = createLanes(1)
  const leave = await enter(1)
  let second = false
  const next = enter(1).then((done) => {
    second = true
    return done
  })
  const other = await enter(2)
  other()
  assert.equal(second, false)
  leave()
  leave()
  ;(await next)()
  ;(await enter(1))()
})
