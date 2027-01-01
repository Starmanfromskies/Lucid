// The core passes the key messages of an encrypted call on, and only between the people in it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { request } from 'node:https'
import { WebSocket } from 'ws'
import { start } from './index.mjs'

const random = () => randomBytes(32).toString('hex')

test('key messages reach only the people in the same call', { timeout: 60000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-callkeys-'))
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
    LK_PORT: 1,
  }
  const gitOpenSSL = 'C:/Program Files/Git/usr/bin/openssl.exe'
  execFileSync(
    existsSync(gitOpenSSL) ? gitOpenSSL : 'openssl',
    (
      'req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost -addext subjectAltName=IP:127.0.0.1' +
      ' -keyout'
    )
      .split(' ')
      .concat(config.TLS_KEY, '-out', config.TLS_CERT),
    { stdio: 'pipe' },
  )
  const core = start(config)
  await once(core, 'listening')
  const { port } = core.address()
  const ca = readFileSync(config.TLS_CERT)
  const sockets = []
  t.after(async () => {
    for (const s of sockets) s.terminate()
    await new Promise((resolve) => core.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  })
  const api = (action, body, token) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          ca,
          path: '/api/' + action,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token && { Authorization: 'Bearer ' + token }),
          },
        },
        async (res) => {
          let text = ''
          for await (const part of res) text += part
          const data = JSON.parse(text)
          if (res.statusCode === 200) resolve(data)
          else reject(Error(data.error))
        },
      )
      req.on('error', reject)
      req.end(JSON.stringify(body ?? {}))
    })
  async function person(username, invite) {
    const { token } = await api('register', { username, password: 'correct horse', invite })
    const { me } = await api('state', {}, token)
    return { token, me }
  }
  async function connect({ token, me }, channelId) {
    const ws = new WebSocket('wss://127.0.0.1:' + port + '/ws', { ca })
    sockets.push(ws)
    ws.got = []
    ws.on('message', (raw) => {
      const event = JSON.parse(raw)
      if (event.type === 'callKey') ws.got.push(event)
    })
    await once(ws, 'open')
    ws.say = (event) => ws.send(JSON.stringify(event))
    ws.say({ type: 'auth', token })
    if (channelId) ws.say({ type: 'voice', channelId, muted: false, streaming: false, deafened: false })
    ws.me = me
    return ws
  }
  const owner = await person('owner', config.INVITE)
  const mina = await person('mina', config.INVITE)
  const arash = await person('arash', config.INVITE)
  const outsider = await person('outsider')
  const { servers } = await api('state', {}, owner.token)
  const voice = servers[0].channels.find((c) => c.type === 'voice').id
  const { channelId: second } = await api(
    'createChannel',
    { serverId: servers[0].id, name: 'Second', type: 'voice' },
    owner.token,
  )
  const a = await connect(owner, voice)
  const b = await connect(mina, voice)
  const c = await connect(arash, voice)
  const idle = await connect(mina)
  const other = await connect(arash, second)
  const x = await connect(outsider, voice)
  await sleep(200)
  const everyone = [a, b, c, idle, other, x]
  // Waits for the frames that should come, however busy the PC is, and then a moment for wrong ones.
  async function result(say, frames = 0) {
    for (const ws of everyone) ws.got = []
    say()
    const late = Date.now() + 10000
    while (everyone.flatMap((ws) => ws.got).length < frames && Date.now() < late) await sleep(10)
    await sleep(150)
    return everyone.map((ws) => ws.got)
  }

  const data = 'k'.repeat(3800)
  const message = { type: 'callKey', channelId: voice, from: owner.me, data }
  // Everyone else in the room, and the sender comes from the session.
  assert.deepEqual(await result(() => a.say({ ...message, from: 99 }), 2), [
    [],
    [message],
    [message],
    [],
    [],
    [],
  ])
  // One person.
  assert.deepEqual(await result(() => a.say({ ...message, to: mina.me }), 1), [[], [message], [], [], [], []])
  // Someone outside the room, a room of which the sender is not part, and damaged frames.
  for (const event of [
    { ...message, to: outsider.me },
    { ...message, channelId: second },
    { ...message, data: { a: 1 } },
    { ...message, to: 'all' },
  ])
    assert.deepEqual(await result(() => a.say(event)), [[], [], [], [], [], []])
  // Without being in the call, as a member and as a stranger.
  for (const ws of [idle, x]) assert.deepEqual((await result(() => ws.say(message))).flat(), [])
  // After leaving.
  c.say({ type: 'voice', channelId: null })
  await sleep(100)
  assert.deepEqual(await result(() => a.say(message), 1), [[], [message], [], [], [], []])

  // A direct call ends with a block.
  const { channelId: dm } = await api('dm', { userId: mina.me }, owner.token)
  for (const ws of [a, b]) ws.say({ type: 'voice', channelId: dm })
  await sleep(100)
  const direct = { ...message, channelId: dm }
  assert.deepEqual((await result(() => a.say(direct), 1)).flat(), [direct])
  await api('block', { userId: owner.me, block: true }, mina.token)
  assert.deepEqual((await result(() => a.say(direct))).flat(), [])

  // Nothing of it is written down.
  for (const name of readdirSync(dir).filter((n) => n.startsWith('test.sqlite')))
    assert.equal(readFileSync(join(dir, name)).includes('k'.repeat(64)), false, name)

  // The frame limit of the chat socket counts them too, and a frame above 4096 bytes ends it.
  const big = once(b, 'close')
  b.say({ ...message, data: 'k'.repeat(5000) })
  assert.equal((await big)[0], 1009)
  const many = once(a, 'close')
  for (let i = 0; i < 260; i++) a.say(message)
  assert.equal((await many)[0], 1008)
})
