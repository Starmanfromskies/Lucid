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

test('the seen count follows how far each member has read', { timeout: 30000 }, async (t) => {
  const { call, register, owner } = await core(t)
  await call('createServer', { name: 'Readers' }, owner)
  const server = (await call('state', {}, owner)).servers[0]
  const channelId = server.channels.find((c) => c.type === 'text').id
  const friend = await register('friend', server.invite)
  await call('join', { invite: server.invite }, friend)
  await call('send', { channelId, text: 'first' }, owner)
  await call('send', { channelId, text: 'second' }, owner)
  const [first, second] = (await call('messages', { channelId }, owner)).messages
  const count = async (m) => (await call('seen', { messageId: m.id }, owner)).count
  assert.equal(await count(first), 0)
  // The author reading their own message does not count.
  await call('markRead', { channelId, messageId: second.id }, owner)
  assert.equal(await count(second), 0)
  assert.equal((await call('markRead', { channelId, messageId: first.id }, friend)).status, 200)
  assert.equal(await count(first), 1)
  assert.equal(await count(second), 0)
  await call('markRead', { channelId, messageId: second.id }, friend)
  // Reading an older message again never takes a count back.
  await call('markRead', { channelId, messageId: first.id }, friend)
  assert.equal(await count(second), 1)
  const stranger = await register('stranger', (await call('state', {}, owner)).servers[0].invite)
  await call('leave', { serverId: server.id }, stranger)
  assert.equal((await call('seen', { messageId: first.id }, stranger)).status, 403)
})
