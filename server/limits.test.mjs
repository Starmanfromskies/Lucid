import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { WebSocket } from 'ws'
import { start } from './index.mjs'
import { createLimits, MAX_OWNED_SERVERS, RULES } from './limits.mts'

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
