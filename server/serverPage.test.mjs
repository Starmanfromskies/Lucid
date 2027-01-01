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

test('a server has its own picture and bio', { timeout: 30000 }, async (t) => {
  const { call, register, owner } = await core(t)
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  const { serverId } = await call('createServer', { name: 'Readers' }, owner)
  const read = async (token) => (await call('state', {}, token)).servers.find((s) => s.id === serverId)
  const fresh = await read(owner)
  assert.equal(fresh.picture, '')
  assert.equal(fresh.bio, '')
  const friend = await register('friend', fresh.invite)
  const stranger = await register('stranger', (await call('state', {}, owner)).servers[0].invite)
  if (await read(stranger)) await call('leave', { serverId }, stranger)
  const { id } = await call('uploadPicture', { data: png }, owner)
  assert.equal((await call('picture', { id }, stranger)).status, 404)
  const edit = (fields, token = owner) => call('editServer', { serverId, ...fields }, token)
  assert.equal((await edit({ picture: id, bio: 'Books and tea' })).status, 200)
  const shown = await read(friend)
  assert.equal(shown.picture, id)
  assert.equal(shown.bio, 'Books and tea')
  assert.equal((await call('picture', { id }, friend)).data, png)
  assert.equal((await call('picture', { id }, stranger)).status, 404)
  // Members without the role, other people's images and long texts are refused.
  assert.equal((await edit({ bio: 'Mine' }, friend)).status, 403)
  const other = (await call('uploadPicture', { data: png }, friend)).id
  assert.equal((await edit({ picture: other })).status, 403)
  assert.equal((await edit({ bio: 'x'.repeat(321) })).status, 400)
  // A rename keeps both. Saving a profile does not clean up the picture in use.
  await edit({ name: 'Readers club' })
  await call('profile', { bio: 'Hello' }, owner)
  assert.equal((await read(owner)).picture, id)
  assert.equal((await call('picture', { id }, friend)).status, 200)
  await edit({ picture: '', bio: '' })
  assert.equal((await read(friend)).picture, '')
  assert.equal((await call('picture', { id }, friend)).status, 404)
})
