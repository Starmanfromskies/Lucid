import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  rmdirSync,
  existsSync,
  readdirSync,
} from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:https'
import { createServer } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import { TokenVerifier } from 'livekit-server-sdk'
import { start } from './index.mjs'
import { X509Certificate } from 'node:crypto'
import transport from '../desktop/transport.cjs'
import desktopNetwork from '../desktop/network.cjs'
import { startFakeMail } from '../tests/fakeMail.mjs'
import { startNode } from './node.mjs'
import { bestRoute } from './fleet.mjs'

test('automatic routing minimizes worst latency over the intersection', () => {
  const nodes = [{ id: 0 }, { id: 1 }, { id: 2 }]
  const samples = [
    { 0: 80, 1: 11, 2: 4 },
    { 0: 60, 1: 190 },
  ]
  assert.equal(bestRoute(nodes, samples, -1).id, 0)
  assert.equal(bestRoute(nodes, samples, 2).id, 0)
  assert.equal(bestRoute(nodes, samples, 1).id, 1)
  assert.equal(bestRoute(nodes, [{ 0: 8 }, { 1: 4 }]), undefined)
})
const random = () => randomBytes(32).toString('hex')

test('Driftcall HTTPS integration', { timeout: 60000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'driftcall-test-'))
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
    CALL_CHECK_MS: 150,
  }
  const exe = join(dir, 'Setup-1.0.exe')
  const manifest = join(dir, 'latest.json')
  const gitOpenSSL = 'C:/Program Files/Git/usr/bin/openssl.exe'
  execFileSync(
    existsSync(gitOpenSSL) ? gitOpenSSL : 'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-keyout',
      config.TLS_KEY,
      '-out',
      config.TLS_CERT,
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    { stdio: 'pipe' },
  )
  writeFileSync(exe, 'installer')
  writeFileSync(manifest, '{"version":"1.0"}')
  const ca = readFileSync(config.TLS_CERT)
  const mail = await startFakeMail(readFileSync(config.TLS_KEY), ca)
  t.after(() => mail.server.close())
  Object.assign(config, {
    MAIL_HOST: config.HOST,
    MAIL_PORT: mail.port,
    MAIL_USER: 'user',
    MAIL_PASS: 'secret',
    MAIL_FROM: 'no-reply@lucidapp.ir',
    MAIL_CA: config.TLS_CERT,
  })
  // Records LiveKit room service calls such as RemoveParticipant and DeleteRoom.
  const roomCalls = []
  // The people in a room. The list of LiveKit keeps the size that a sender announced, here a small
  // one. The answer to an update has the size in the video.
  let inRoom = []
  const announced = (person) => ({
    ...person,
    tracks: person.tracks.map((track) => ({ ...track, width: 1280, height: 720 })),
  })
  const upstream = createServer((req, res) => {
    if (req.url.startsWith('/rtc')) return res.end('valid')
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      const method = req.url.split('/').pop()
      const sent = JSON.parse(body || '{}')
      roomCalls.push({ method, ...sent })
      const answer =
        method === 'ListParticipants'
          ? { participants: inRoom.map(announced) }
          : (method === 'UpdateParticipant' && inRoom.find((p) => p.identity === sent.identity)) || {}
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer))
    })
  })
  const media = new WebSocketServer({ server: upstream })
  media.on('connection', (ws) => ws.on('message', (data) => ws.send(data)))
  upstream.listen(0, config.HOST)
  await once(upstream, 'listening')
  config.LK_PORT = upstream.address().port
  let app = start(config)
  await once(app, 'listening')
  const sockets = new Set()
  t.after(async () => {
    for (const ws of sockets) ws.terminate()
    for (const ws of media.clients) ws.terminate()
    app.close()
    await once(app, 'close')
    upstream.close()
    await once(upstream, 'close')
    for (const path of [exe, manifest, config.DB, config.TLS_CERT, config.TLS_KEY]) unlinkSync(path)
    for (const name of ['attachments', 'music']) if (existsSync(join(dir, name))) rmdirSync(join(dir, name))
    rmdirSync(dir)
  })
  function fetch(path, body, token, expected = 200, meta) {
    return new Promise((resolve, reject) => {
      const headers = { 'content-type': 'application/json', origin: 'null' }
      if (token) headers.authorization = 'Bearer ' + token
      if (meta) {
        headers['content-type'] = 'application/octet-stream'
        headers['x-drift-meta'] = Buffer.from(JSON.stringify(meta)).toString('base64')
        headers['content-length'] = body.length
      }
      const req = request(
        {
          host: config.HOST,
          port: app.address().port,
          ca,
          path,
          headers,
          method: body ? 'POST' : 'GET',
        },
        (res) => {
          let data = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => {
            data += chunk
          })
          res.on('end', () => {
            if (res.statusCode !== expected)
              return reject(new Error(`${path} got ${res.statusCode} expected ${expected} ${data}`))
            if (res.headers['access-control-allow-origin'] !== '*') return reject(new Error('CORS'))
            resolve(data)
          })
        },
      )
      req.on('error', reject)
      req.end(meta ? body : body ? JSON.stringify(body) : undefined)
    })
  }
  const call =
    (token) =>
    async (action, body = {}, status) =>
      JSON.parse(await fetch('/api/' + action, body, token, status))
  const anon = call(null)
  const password = random()
  const samPassword = random()
  const register = (username) => anon('register', { username, password, invite: config.INVITE })
  const open = async (path) => {
    const ws = new WebSocket(`wss://127.0.0.1:${app.address().port}${path}`, { ca })
    sockets.add(ws)
    await once(ws, 'open')
    return ws
  }
  async function connect(token) {
    const ws = await open('/ws')
    const ready = once(ws, 'message')
    ws.send(JSON.stringify({ type: 'auth', token, voiceActions: true }))
    assert.equal(JSON.parse((await ready)[0]).type, 'ready')
    return ws
  }
  async function eventually(check, what) {
    for (let i = 0; i < 100; i++) {
      if (await check()) return
      await sleep(20)
    }
    assert.fail('Timed out waiting for ' + what)
  }
  // Reads or adjusts the test database through a second connection.
  function inspect(sql, ...args) {
    const db = new DatabaseSync(config.DB)
    try {
      return db.prepare(sql).all(...args)
    } finally {
      db.close()
    }
  }
  const count = (sql, ...args) => inspect(sql, ...args)[0].n
  const attachments = () =>
    existsSync(join(dir, 'attachments')) ? readdirSync(join(dir, 'attachments')) : []
  const upload = (data, token, status, meta) =>
    fetch('/api/upload', data, token, status, meta).then((body) => JSON.parse(body))
  const voiceOf = async (viewer, uid) => (await viewer('state')).users.find((u) => u.id === uid)?.voiceId
  const uhdScreen = (uid) => ({
    identity: String(uid),
    tracks: [{ sid: 'TR_screen', type: 'VIDEO', source: 'SCREEN_SHARE', width: 3840, height: 2160 }],
  })
  function waitEvent(ws, type) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('No ' + type + ' event')), 2000)
      function handler(raw) {
        const data = JSON.parse(raw)
        if (data.type !== type) return
        clearTimeout(timeout)
        ws.off('message', handler)
        resolve(data)
      }
      ws.on('message', handler)
    })
  }

  await t.test('health, update and invalid auth responses', async () => {
    assert.equal(JSON.parse(await fetch('/health')).ok, true)
    assert.equal(await fetch('/updates/latest.json'), '{"version":"1.0"}')
    assert.equal(await fetch('/updates/Setup-1.0.exe'), 'installer')
    await fetch('/updates/../test.sqlite', null, null, 404)
    await anon('state', {}, 401)
    await anon('register', { username: 'ada', password, invite: 'wrong' }, 400)
    const ws = await open('/ws')
    ws.send(JSON.stringify({ type: 'auth', token: 'bad' }))
    assert.equal((await once(ws, 'close'))[0], 4001)
  })
  const adaToken = (await register('ada')).token
  const kaiToken = (await register('kai')).token
  const samToken = (await register('sam')).token
  const ada = call(adaToken),
    kai = call(kaiToken),
    sam = call(samToken)
  const adaWs = await connect(adaToken),
    kaiWs = await connect(kaiToken)
  const {
    servers: [home],
    me: a,
  } = await ada('state')
  const { me: k } = await kai('state')
  const { me: s } = await sam('state')
  const [chat, voice] = home.channels

  await t.test(
    'installer responses support open, bounded and suffix ranges and reject bad offsets',
    async () => {
      const read = (range, method = 'GET') =>
        new Promise((resolve, reject) => {
          const req = request(
            {
              host: config.HOST,
              port: app.address().port,
              ca,
              method,
              path: '/updates/Setup-1.0.exe',
              headers: { Range: 'bytes=' + range },
            },
            async (res) => {
              let body = ''
              for await (const chunk of res) body += chunk
              resolve([res.statusCode, res.headers['content-range'], body])
            },
          )
          req.on('error', reject)
          req.end()
        })
      assert.deepEqual(await read('3-'), [206, 'bytes 3-8/9', 'taller'])
      assert.deepEqual(await read('1-4'), [206, 'bytes 1-4/9', 'nsta'])
      assert.deepEqual(await read('-3'), [206, 'bytes 6-8/9', 'ler'])
      assert.deepEqual(await read('9-'), [416, 'bytes */9', ''])
      assert.deepEqual(await read('6-2'), [416, 'bytes */9', ''])
      assert.deepEqual(await read('3-', 'HEAD'), [200, undefined, ''])
    },
  )

  await t.test('first invite ownership, sessions, presence and profile', async () => {
    assert.equal(home.members.find((m) => m.userId === a).role, 'owner')
    assert.equal(home.members.find((m) => m.userId === k).role, 'member')
    await anon('register', { username: 'Ada', password, invite: home.invite }, 409)
    await anon('login', { username: 'ada', password: random() }, 401)
    const { token } = await anon('login', { username: 'Ada', password })
    assert.equal((await call(token)('state')).me, a)
    await call(token)('logout')
    await call(token)('state', {}, 401)
    await kai('profile', { displayName: 'Kai', status: 'Ready' })
    const friend = (await ada('state')).users.find((u) => u.id === k)
    assert.ok(friend.online)
    assert.equal(friend.displayName, 'Kai')
    assert.equal((await ada('state')).users.find((u) => u.id === k).status, 'Ready')
  })

  await t.test('open registration without invite and entrance sounds only on voice entry', async () => {
    await anon('register', { username: 'openbeta', password, email: 'not an address' }, 400)
    const openbeta = { username: 'openbeta', password, email: 'open@example.com' }
    await anon('register', openbeta, 403)
    await anon('emailCode', { username: 'ADA', email: openbeta.email }, 409)
    await anon('emailCode', { username: 'openbeta', email: 'not an address' }, 400)
    assert.deepEqual(await anon('emailCode', { username: 'openbeta', email: openbeta.email }), {})
    const withCode = () => mail.mails.filter((one) => one.code)
    const emailCode = withCode()[0].code
    await anon('register', { ...openbeta, username: 'ada', emailCode }, 409)
    const { token: openToken } = await anon('register', { ...openbeta, emailCode })
    for (let i = 0; i < 100 && mail.mails.length < 2; i++) await delay(10)
    assert.ok(mail.mails[1].text.includes('خوش آمدید') && mail.mails[1].text.includes('openbeta'))
    assert.ok(mail.mails[1].commands.includes('RCPT TO:<open@example.com>'))
    // A code makes one account, also for two requests at the same moment. Either of them may come first.
    await anon('emailCode', { username: 'racer1', email: 'race@example.com' })
    const racer = { password, email: 'race@example.com', emailCode: withCode()[1].code }
    const both = await Promise.allSettled(
      ['racer1', 'racer2'].map((username) => anon('register', { ...racer, username })),
    )
    assert.equal(both.filter((one) => one.status === 'fulfilled').length, 1)
    assert.match(both.find((one) => one.status === 'rejected').reason.message, /got 403/)
    const open = call(openToken)
    assert.doesNotMatch(
      JSON.stringify([await open('state'), await open('profile', { bio: 'hi' }), await ada('state')]),
      /open@example\.com/,
    )
    const accounts = new DatabaseSync(config.DB, { readOnly: true })
    const saved = accounts.prepare('SELECT username,email FROM users WHERE username IN (?,?) ORDER BY id')
    assert.deepEqual(
      saved.all('ada', 'openbeta').map((row) => row.email),
      [null, 'open@example.com'],
    )
    // The website hands a new member over with a code that works once and opens no session before.
    const handed = await anon('register', { username: 'fromsite', password, handoff: true })
    assert.deepEqual(Object.keys(handed), ['code'])
    const count = 'SELECT count(*) AS n FROM sessions WHERE userId=(SELECT id FROM users WHERE username=?)'
    assert.equal(accounts.prepare(count).get('fromsite').n, 0)
    // A forgotten password: the address and its code set a new one and end every session.
    const proofs = [1, 2, 3].map((n) => Buffer.alloc(32, n).toString('base64'))
    const mailed = async (body, status) => {
      const before = withCode().length
      const answer = await anon('emailCode', body, status)
      for (let i = 0; i < 100 && withCode().length === before; i++) await delay(10)
      return { answer, code: withCode()[before]?.code }
    }
    const sara = { username: 'forgetful', email: 'sara@example.com' }
    const first = await anon('register', { username: sara.username, proof: proofs[0] })
    const pending = await anon('login', { username: sara.username, proof: proofs[0] })
    // Without an address on the account nothing is mailed, and the answer does not tell.
    const nobody = await mailed({ email: sara.email, purpose: 'reset' })
    assert.deepEqual(nobody, { answer: {}, code: undefined })
    const mine = { ...sara, email: 'sara2@example.com' }
    await anon('emailCode', { ...mine, purpose: 'email', proof: proofs[1] }, 401)
    await anon('emailCode', { ...mine, purpose: 'email' }, 400)
    await anon('emailCode', { ...mine, purpose: 'other' }, 400)
    await anon('emailCode', { ...openbeta, purpose: 'email', proof: proofs[0] }, 428)
    const confirm = await mailed({ ...mine, purpose: 'email', proof: proofs[0] })
    const wrongCode = confirm.code === '000000' ? '000001' : '000000'
    await anon('emailSet', { ...mine, emailCode: wrongCode, proof: proofs[0] }, 403)
    await anon('emailSet', { ...mine, emailCode: confirm.code, proof: proofs[1] }, 401)
    await anon('passwordReset', { ...mine, emailCode: confirm.code, proof: proofs[1] }, 403)
    assert.deepEqual(await anon('emailSet', { ...mine, emailCode: confirm.code, proof: proofs[0] }), {})
    await anon('emailSet', { ...mine, emailCode: confirm.code, proof: proofs[0] }, 403)
    await anon('emailCode', { email: mine.email, purpose: 'reset' }, 429)
    // The limits are for the address, so this one gets its mail after a minute.
    const later = Date.now() + 61000
    const clock = t.mock.method(Date, 'now', () => later)
    const forgot = await mailed({ email: 'Sara2@Example.com', purpose: 'reset' })
    clock.mock.restore()
    assert.deepEqual(forgot.answer, {})
    await anon(
      'resetAccounts',
      { email: mine.email, emailCode: wrongCode === forgot.code ? '111111' : wrongCode },
      403,
    )
    await anon('resetAccounts', { email: openbeta.email, emailCode: forgot.code }, 403)
    assert.deepEqual(await anon('resetAccounts', { email: mine.email, emailCode: forgot.code }), {
      usernames: ['forgetful'],
    })
    await anon('register', { ...mine, username: 'thief', emailCode: forgot.code, proof: proofs[1] }, 403)
    await anon(
      'passwordReset',
      { ...mine, username: 'openbeta', emailCode: forgot.code, proof: proofs[1] },
      403,
    )
    await anon('passwordReset', { ...mine, emailCode: forgot.code, proof: 'short' }, 400)
    assert.deepEqual(await anon('passwordReset', { ...mine, emailCode: forgot.code, proof: proofs[1] }), {})
    await anon('passwordReset', { ...mine, emailCode: forgot.code, proof: proofs[2] }, 403)
    for (const { token } of [first, pending]) await call(token)('state', {}, 401)
    await anon('login', { username: sara.username, proof: proofs[0] }, 401)
    const back = await anon('login', { username: sara.username, proof: proofs[1] })
    assert.deepEqual(await call(back.token)('vault'), { legacy: false, vault: null })
    accounts.close()
    await anon('login', { code: 'wrong' }, 401)
    await anon('login', { code: null }, 401)
    await anon('adminLogin', { code: handed.code }, 400)
    const entered = await anon('login', { code: handed.code })
    assert.equal(entered.username, 'fromsite')
    const own = await call(entered.token)('state')
    assert.equal(own.users.find((user) => user.id === own.me).username, 'fromsite')
    await anon('login', { code: handed.code }, 401)
    const openUser = call(openToken)
    const openState = await openUser('state')
    assert.equal(openState.servers.length, 0)
    await openUser('profile', { entranceSound: 'car-v12-scream' })
    assert.equal(
      (await openUser('state')).users.find((u) => u.id === openState.me).entranceSound,
      'car-v12-scream',
    )
    const heard = []
    const listen = (raw) => {
      const event = JSON.parse(raw)
      if (event.type === 'entrance') heard.push(event)
    }
    adaWs.on('message', listen)
    const notes = await ada('createChannel', { serverId: home.id, type: 'text', name: 'Entrance notes' })
    // A text message after each step proves that every earlier event has reached Ada's socket.
    const settle = async () => {
      const mark = waitEvent(adaWs, 'messages')
      await openUser('send', { channelId: notes.channelId, text: 'mark' })
      await mark
    }
    const side = await ada('createChannel', { serverId: home.id, type: 'voice', name: 'Entrance room' })
    const enter = (socket, channelId) => socket.send(JSON.stringify({ type: 'voice', channelId }))
    const inVoice = async (channelId) =>
      eventually(
        async () =>
          (await ada('state')).users.find((u) => u.id === openState.me)?.voiceId === channelId || undefined,
        'voice ' + channelId,
      )
    let openWs
    try {
      // Joining the server and coming online are silent.
      await openUser('join', { invite: home.invite })
      openWs = await connect(openToken)
      await settle()
      assert.deepEqual(heard, [])

      enter(openWs, voice.id)
      await inVoice(voice.id)
      await settle()
      assert.deepEqual(heard.splice(0), [
        {
          type: 'entrance',
          userId: openState.me,
          serverId: home.id,
          channelId: voice.id,
          soundId: 'car-v12-scream',
        },
      ])

      // Status updates in the room and a dropped socket do not repeat it.
      openWs.send(JSON.stringify({ type: 'voice', channelId: voice.id, muted: true }))
      const dropped = once(openWs, 'close')
      openWs.close()
      await dropped
      openWs = await connect(openToken)
      enter(openWs, voice.id)
      await inVoice(voice.id)
      await settle()
      assert.deepEqual(heard, [])

      // Another room is a new entrance and uses the sound chosen for this server.
      await openUser('profile', { scope: 'server', serverId: home.id, entranceSound: 'jet-fighter-passover' })
      enter(openWs, side.channelId)
      await inVoice(side.channelId)
      await settle()
      assert.deepEqual(
        heard.map((e) => [e.channelId, e.soundId]),
        [[side.channelId, 'jet-fighter-passover']],
      )
      enter(openWs, null)
    } finally {
      adaWs.off('message', listen)
      if (openWs) {
        openWs.close()
        await once(openWs, 'close')
      }
      await ada('deleteChannel', { channelId: side.channelId })
      await ada('deleteChannel', { channelId: notes.channelId })
    }
    await openUser('leave', { serverId: home.id })
  })

  await t.test('game presence, private voice invitation and scoped moves', async () => {
    const peer = async () => (await ada('state')).users.find((u) => u.id === k)
    kaiWs.send(JSON.stringify({ type: 'game', name: 'Lucid Kart', total: 650 }))
    await eventually(async () => (await peer()).game?.total === 650, 'game')
    kaiWs.send(JSON.stringify({ type: 'game', name: '' }))
    await eventually(async () => !(await peer()).game, 'game cleared')
    const invite = waitEvent(kaiWs, 'inviteVoice')
    await ada('inviteVoice', { userId: k, channelId: voice.id })
    assert.equal((await invite).userId, a)
    await ada('inviteVoice', { userId: k, channelId: voice.id }, 429)
    await ada('inviteVoice', { userId: k, channelId: chat.id }, 403)
    const temp = await ada('createChannel', { serverId: home.id, type: 'voice', name: 'Side room' })
    const move = { userId: k, channelId: temp.channelId, from: voice.id }
    await ada('moveVoice', move, 409)
    await kai('moveVoice', { ...move, userId: a }, 403)
    kaiWs.send(JSON.stringify({ type: 'voice', channelId: voice.id }))
    await eventually(async () => (await peer()).voiceId === voice.id, 'joined voice')
    await ada('moveVoice', { ...move, from: chat.id }, 409)
    const moved = waitEvent(kaiWs, 'moveVoice')
    await ada('moveVoice', move)
    assert.equal((await moved).channelId, temp.channelId)
    kaiWs.send(JSON.stringify({ type: 'voice', channelId: null }))
    await ada('deleteChannel', { channelId: temp.channelId })
    const another = await connect(samToken)
    another.close()
    await eventually(
      async () => (await ada('state')).users.find((u) => u.id === s)?.lastSeen > 0,
      'last seen',
    )
  })
  await t.test('animated profiles, scoped identity, VIP styles and owner grants', async () => {
    const data = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
    const { id } = await kai('uploadPicture', { data })
    await ada('picture', { id }, 404)
    await ada('profile', { avatar: id }, 403)
    await kai('profile', {
      avatar: id,
      background: id,
      banner: id,
      bio: 'hello',
      effect: 'meteor',
      pronouns: 'they',
      accent: '#deb4f8',
    })
    assert.equal((await ada('picture', { id })).data, data)
    await kai('profile', { serverId: home.id, status: 'Legacy global' })
    assert.equal((await ada('state')).users.find((u) => u.id === k).status, 'Legacy global')
    await kai('profile', { scope: 'server', serverId: home.id, displayName: 'On stage', status: 'Hello' })
    const st = await ada('state')
    assert.equal(st.users.find((u) => u.id === k).displayName, 'Kai')
    assert.equal(st.servers[0].members.find((m) => m.userId === k).look.displayName, 'On stage')
    await kai('profile', { scope: 'server', serverId: home.id, reset: true })
    // No look is reserved: a member without VIP may wear the former VIP ones.
    await kai('profile', { decoration: 'royal' })
    await kai('vip', { userId: k, vip: true }, 403)
    await ada('vip', { userId: k, vip: true })
    await kai('profile', { decoration: 'royal', effect: 'eclipse', nameStyle: 'prism' })
    assert.equal((await ada('state')).users.find((u) => u.id === k).effect, 'eclipse')
    await ada('vip', { userId: k, vip: false })
    assert.equal((await ada('state')).users.find((u) => u.id === k).effect, 'eclipse')
    await kai('profile', { decoration: '', effect: '', nameStyle: '' })
    await kai('profile', { status: 'Ready' })
    assert.equal((await ada('state')).users.find((u) => u.id === k).avatar, id)
  })
  await t.test('banner scenes are saved globally or for one server like effects', async () => {
    await kai('profile', { scene: 'aurora' })
    await kai('profile', { scope: 'server', serverId: home.id, scene: 'harbor' })
    const st = await ada('state')
    assert.equal(st.users.find((u) => u.id === k).scene, 'aurora')
    assert.equal(st.servers[0].members.find((m) => m.userId === k).look.scene, 'harbor')
    await kai('profile', { scene: 'x'.repeat(49) }, 400)
    await kai('profile', { scope: 'server', serverId: home.id, reset: true })
    await kai('profile', { scene: '' })
    const after = await ada('state')
    assert.equal(after.users.find((u) => u.id === k).scene, '')
    assert.equal(after.servers[0].members.find((m) => m.userId === k).look, undefined)
  })
  await t.test('profile images are limited per member while unsaved and in total', async () => {
    const gif = (size) => {
      const bytes = Buffer.alloc(size)
      bytes.write('GIF89a')
      return 'data:image/gif;base64,' + bytes.toString('base64')
    }
    const small = gif(1024)
    const ids = []
    for (let i = 0; i < 12; i++) ids.push((await sam('uploadPicture', { data: small })).id)
    assert.match((await sam('uploadPicture', { data: small }, 429)).error, /Save your profile/)
    await sam('profile', { avatar: ids[0] })
    await sam('uploadPicture', { data: small })
    await sam('uploadPicture', { data: small }, 429)
    // Unsaved images older than ten minutes are removed before the next upload.
    inspect('UPDATE pictures SET created=created-600001 WHERE userId=?', s)
    const large = gif(8 * 1024 * 1024)
    for (let i = 0; i < 7; i++) await sam('uploadPicture', { data: large })
    assert.equal(count('SELECT count(*) AS n FROM pictures WHERE userId=?', s), 8)
    assert.match((await sam('uploadPicture', { data: large }, 413)).error, /64 MiB/)
    const left = 8 * 1024 * 1024 - Buffer.from(small.split(',')[1], 'base64').length
    await sam('uploadPicture', { data: gif(left) })
    await sam('uploadPicture', { data: small }, 413)
    assert.equal((await ada('picture', { id: ids[0] })).data, small)
    inspect('UPDATE pictures SET created=created-600001 WHERE userId=?', s)
    await sam('uploadPicture', { data: small })
    assert.equal(count('SELECT count(*) AS n FROM pictures WHERE userId=?', s), 2)
  })
  await t.test('server boosts are shared, portable and independent of admin rights', async () => {
    const data = { serverId: home.id }
    await kai('boost', data)
    await kai('boost', data)
    await kai('boost', data, 400)
    assert.deepEqual((await ada('state')).servers[0].boosts, [k, k])
    const setRate = (audioBitrate) =>
      ada('editChannel', { channelId: voice.id, name: 'Lounge', audioBitrate })
    await setRate(256)
    assert.equal((await kai('state')).servers[0].channels[1].audioBitrate, 256)
    await kai('boost', { ...data, remove: true })
    assert.deepEqual((await ada('state')).servers[0].boosts, [k])
    assert.equal((await kai('state')).servers[0].channels[1].audioBitrate, 192)
    await setRate(64)
  })
  await t.test('messages, replies, files, search, reactions, toggles, edit, delete', async () => {
    const channelId = chat.id
    const typing = waitEvent(kaiWs, 'typing')
    adaWs.send(JSON.stringify({ type: 'typing', channelId }))
    assert.equal((await typing).userId, a)
    const got = waitEvent(kaiWs, 'messages')
    const { message } = await ada('send', { channelId, text: 'Hi!' })
    const messageId = message.id
    assert.equal((await got).messageId, messageId)
    await kai('edit', { messageId, text: 'HI' }, 403)
    await kai('delete', { messageId }, 403)
    await ada('edit', { messageId, text: 'Hello' })
    await kai('pin', { messageId })
    await kai('react', { messageId, emoji: '👍' })
    await kai('react', { messageId, emoji: '!🎉' })
    assert.ok(
      (await ada('messages', { channelId })).messages[0].reactions.some(
        (r) => r.emoji === '!🎉' && r.userIds.includes(k),
      ),
    )
    await kai('react', { messageId, emoji: '!🎉' })
    const filtered = await ada('messages', { channelId, search: 'HELLO', pinned: true })
    assert.deepEqual(filtered.messages[0].reactions[0], { emoji: '👍', userIds: [k] })
    await kai('react', { messageId, emoji: '👍' })
    const file = { name: 'pic.bin', data: Buffer.from('test').toString('base64') }
    const reply = (await kai('send', { channelId, replyTo: messageId, text: '', file })).message
    assert.deepEqual(reply.file, { name: 'pic.bin', size: 4 })
    assert.deepEqual(await ada('file', { messageId: reply.id }), file)
    assert.equal((await kai('messages', { channelId, before: reply.id })).messages[0].reactions.length, 0)
    assert.equal((await kai('messages', { channelId, after: messageId })).messages[0].replyTo, messageId)
    await ada('delete', { messageId })
    assert.equal((await kai('messages', { channelId })).messages[0].replyTo, null)
    await ada('delete', { messageId: reply.id })
  })
  await t.test('reaction limit, reactions loaded per page and non-ASCII search', async () => {
    const channelId = chat.id
    const first = (await ada('send', { channelId, text: 'Привет, Мир' })).message
    const file = { name: 'ОТЧЁТ.txt', data: 'YQ==' }
    const second = (await kai('send', { channelId, text: 'Ärger über Öl', file })).message
    const emoji = Array.from({ length: 20 }, (_, i) => String.fromCodePoint(0x1f600 + i))
    for (const e of emoji) await ada('react', { messageId: first.id, emoji: e })
    assert.match((await kai('react', { messageId: first.id, emoji: '🚀' }, 400)).error, /20 different/)
    await kai('react', { messageId: first.id, emoji: emoji[3] })
    await kai('react', { messageId: second.id, emoji: '🚀' })
    const page = (await sam('messages', { channelId })).messages
    const one = page.find((m) => m.id === first.id)
    assert.deepEqual(
      one.reactions.map((r) => r.emoji),
      emoji,
    )
    assert.deepEqual(one.reactions[3].userIds, [a, k])
    assert.deepEqual(page.find((m) => m.id === second.id).reactions, [{ emoji: '🚀', userIds: [k] }])
    await kai('react', { messageId: first.id, emoji: emoji[3] })
    await ada('react', { messageId: first.id, emoji: emoji[0] })
    await kai('react', { messageId: first.id, emoji: '🚀' })
    assert.equal((await ada('messages', { channelId })).messages[0].reactions.at(-1).emoji, '🚀')
    const search = async (query) =>
      (await ada('messages', { channelId, search: query })).messages.map((m) => m.id)
    assert.deepEqual(await search('мир'), [first.id])
    assert.deepEqual(await search('ПРИВЕТ'), [first.id])
    assert.deepEqual(await search('ärger ÜBER'), [second.id])
    assert.deepEqual(await search('отчёт'), [second.id])
    assert.deepEqual(await search('missing'), [])
    await ada('delete', { messageId: first.id })
    await kai('delete', { messageId: second.id })
    assert.equal(count('SELECT count(*) AS n FROM reactions'), 0)
  })
  await t.test('a burst of state changes reaches clients as one follow-up event', async () => {
    await sleep(120)
    let events = 0
    const counter = (raw) => {
      if (JSON.parse(raw).type === 'state') events++
    }
    adaWs.on('message', counter)
    for (let i = 0; i < 10; i++)
      kaiWs.send(JSON.stringify({ type: 'voice', channelId: voice.id, muted: i % 2 === 0 }))
    kaiWs.send(JSON.stringify({ type: 'voice', channelId: null }))
    await eventually(() => events >= 2, 'the follow-up state event')
    await sleep(120)
    adaWs.off('message', counter)
    assert.ok(events <= 3, `${events} state events for 11 changes`)
    assert.equal(await voiceOf(ada, k), null)
  })

  await t.test('friends, private DMs and access boundaries', async () => {
    await kai('friend', { username: 'ada' })
    assert.deepEqual((await ada('state')).incoming, [k])
    await ada('friend', { username: 'kai' })
    assert.deepEqual((await kai('state')).friends, [a])
    await ada('pass', { userId: k })
    assert.equal((await kai('state')).users.find((u) => u.id === k).vip, true)
    await kai('pass', { userId: s }, 403)
    await ada('pass', { userId: k, revoke: true })
    assert.equal((await kai('state')).users.find((u) => u.id === k).vip, false)
    const dm = await kai('dm', { userId: a })
    assert.deepEqual(await ada('dm', { userId: k }), dm)
    const { message } = await kai('send', { ...dm, text: 'Private', file: { name: 'a', data: 'YQ==' } })
    await sam('messages', dm, 403)
    await sam('file', { messageId: message.id }, 403)
    await sam('voice', { ...dm, encrypted: true }, 403)
    await ada('delete', { messageId: message.id }, 403)
    await ada('send', { channelId: chat.id, text: 'Invalid reply', replyTo: message.id }, 400)
    await ada('unfriend', { userId: k })
    assert.deepEqual((await kai('state')).friends, [])
  })

  await t.test('blocking stops messages, calls and requests in both directions', async () => {
    assert.deepEqual((await sam('state')).blocked, [])
    await kai('friend', { username: 'sam' })
    await sam('friend', { username: 'kai' })
    assert.deepEqual((await sam('state')).friends, [k])
    const dm = await sam('dm', { userId: k })
    const { message: beforeBlock } = await kai('send', { ...dm, text: 'History' })
    kaiWs.send(JSON.stringify({ type: 'voice', channelId: dm.channelId }))
    await eventually(async () => (await voiceOf(sam, k)) === dm.channelId, 'the direct call')
    const { token } = await kai('voice', { ...dm, encrypted: true })
    roomCalls.length = 0
    await sam('block', { userId: k, block: true })
    const st = await sam('state')
    assert.deepEqual(st.blocked, [k])
    assert.deepEqual(st.friends, [])
    assert.ok(st.users.some((u) => u.id === k))
    assert.equal(await voiceOf(sam, k), null)
    assert.deepEqual((await kai('state')).blocked, [])
    await eventually(
      () => roomCalls.some((c) => c.method === 'DeleteRoom' && c.room === 'channel-' + dm.channelId),
      'the call to close',
    )
    for (const [person, username] of [
      [kai, 'sam'],
      [sam, 'kai'],
    ]) {
      await person('send', { ...dm, text: 'Hello?' }, 403)
      await person('voice', { ...dm, encrypted: true }, 403)
      await person('friend', { username }, 403)
    }
    assert.ok((await kai('state')).dms.find((d) => d.channelId === dm.channelId).readOnly)
    for (const action of ['pin', 'edit', 'react']) {
      await kai(action, { messageId: beforeBlock.id, text: 'edited', emoji: 'a' }, 403)
    }
    assert.equal((await sam('messages', dm)).messages.at(-1).text, 'History')
    assert.deepEqual(await kai('dm', { userId: s }), dm)
    await assert.rejects(open('/rtc?access_token=' + token), /403/)
    kaiWs.send(JSON.stringify({ type: 'voice', channelId: dm.channelId }))
    await upload(Buffer.alloc(8388609), kaiToken, 403, { channelId: dm.channelId, name: 'blocked.bin' })
    await sleep(50)
    assert.equal(await voiceOf(sam, k), null)
    assert.deepEqual(attachments(), [])
    await ada('block', { userId: s, block: true })
    await ada('dm', { userId: s }, 403)
    await sam('dm', { userId: a }, 403)
    await ada('block', { userId: s, block: false })
    await sam('block', { userId: k, block: false })
    await sam('block', { userId: s, block: true }, 400)
    assert.deepEqual((await sam('state')).blocked, [])
    await kai('send', { ...dm, text: 'Hello again' })
  })

  await t.test('streamed file, restricted download and deletion', async () => {
    const { channelId } = await kai('dm', { userId: a })
    const data = Buffer.alloc(8388609, 65)
    const meta = { name: 'session.bin', text: 'Session file', channelId }
    const { message } = JSON.parse(await fetch('/api/upload', data, kaiToken, 200, meta))
    assert.equal(message.file.size, data.length)
    assert.equal((await ada('messages', { channelId })).messages.at(-1).file.size, data.length)
    const payload = { messageId: message.id }
    await sam('download', payload, 403)
    assert.equal(await fetch('/api/download', payload, adaToken), data.toString())
    await kai('delete', payload)
    await kai('download', payload, 404)
  })
  await t.test('large uploads respect the member quota and the free space reserve', async () => {
    const { channelId } = await kai('dm', { userId: a })
    const data = Buffer.alloc(8388609, 66)
    const meta = { name: 'quota.bin', channelId }
    try {
      config.USER_QUOTA_BYTES = String(data.length * 2 - 1)
      const first = (await upload(data, kaiToken, 200, meta)).message
      assert.match((await upload(data, kaiToken, 413, meta)).error, /Files you share are limited/)
      const other = (await upload(data, adaToken, 200, meta)).message
      await kai('delete', { messageId: first.id })
      const second = (await upload(data, kaiToken, 200, meta)).message
      assert.equal(attachments().length, 2)
      await kai('delete', { messageId: second.id })
      await ada('delete', { messageId: other.id })
      delete config.USER_QUOTA_BYTES
      config.MIN_FREE_BYTES = String(Number.MAX_SAFE_INTEGER)
      assert.match((await upload(data, adaToken, 507, meta)).error, /low on storage/)
    } finally {
      delete config.USER_QUOTA_BYTES
      delete config.MIN_FREE_BYTES
    }
    assert.deepEqual(attachments(), [])
  })
  if (process.env.DRIFTCALL_LARGE_TEST === '1')
    await t.test('1 GB streamed without buffering the complete file', async () => {
      const size = 1_000_000_000
      const options = { host: config.HOST, port: app.address().port, ca, method: 'POST' }
      const chunk = randomBytes(1_000_000)
      const sent = createHash('sha256')
      const upload = request({
        ...options,
        path: '/api/upload',
        headers: {
          authorization: 'Bearer ' + adaToken,
          'content-length': size,
          'x-drift-meta': Buffer.from(JSON.stringify({ channelId: chat.id, name: 'payload.bin' })).toString(
            'base64',
          ),
        },
      })
      const ack = once(upload, 'response')
      for (let i = 0; i < 1000; i++) {
        sent.update(chunk)
        if (!upload.write(chunk)) await once(upload, 'drain')
      }
      upload.end()
      const [response] = await ack
      let result = ''
      for await (const part of response) result += part
      const { message } = JSON.parse(result)
      assert.equal(message.file.size, size)
      const download = request({
        ...options,
        path: '/api/download',
        headers: { authorization: 'Bearer ' + kaiToken, 'content-type': 'application/json' },
      })
      const started = once(download, 'response')
      download.end(JSON.stringify({ messageId: message.id }))
      const [stream] = await started
      const got = createHash('sha256')
      for await (const part of stream) got.update(part)
      await ada('delete', { messageId: message.id })
      assert.equal(got.digest('hex'), sent.digest('hex'))
    })
  await t.test('voice presence, channel-scoped JWT and RTC reverse proxy', async () => {
    const channelId = voice.id
    const changed = waitEvent(kaiWs, 'state')
    adaWs.send(JSON.stringify({ type: 'voice', channelId, streaming: true }))
    await changed
    const peer = (await kai('state')).users.find((u) => u.id === a)
    assert.equal(peer.voiceId, channelId)
    assert.equal(peer.streaming, true)
    const { token } = await ada('voice', { encrypted: true, channelId })
    const grant = await new TokenVerifier(config.LK_KEY, config.LK_SECRET).verify(token)
    assert.equal(grant.sub, String(a))
    assert.equal(grant.video.room, 'channel-' + channelId)
    assert.equal(grant.video.roomJoin, true)
    assert.equal(await fetch('/rtc/validate'), 'valid')
    const signal = await open('/rtc/v1?access_token=' + token)
    const echoed = once(signal, 'message')
    signal.send('connect')
    assert.equal((await echoed)[0].toString(), 'connect')
    signal.close()
    await assert.rejects(open('/rtc?access_token=invalid'), /403/)
    adaWs.send(JSON.stringify({ type: 'voice', channelId: null }))
  })

  await t.test('server add-ons: music upload, shared player, clock and live songs', async () => {
    const mine = (state) => state.servers.find((x) => x.id === home.id)
    const songs = () => readdirSync(join(dir, 'music'))
    const data = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(300000, 7)])
    const meta = { serverId: home.id, title: 'آهنگ', artist: 'Ada', duration: 90000 }
    const send = (token, status, more) =>
      fetch('/api/musicUpload', data, token, status, { ...meta, ...more }).then((x) => JSON.parse(x))
    assert.deepEqual(mine(await ada('state')).addons, [])
    await send(adaToken, 409)
    await kai('addonInstall', { serverId: home.id, addon: 'music', installed: true }, 403)
    await ada('addonInstall', { serverId: home.id, addon: 'music', installed: true })
    await send(kaiToken, 403)
    const { trackId } = await send(adaToken, 200)
    assert.equal(songs().length, 1)
    assert.deepEqual(
      (await kai('musicLibrary', { serverId: home.id })).tracks.map((x) => [x.title, x.artist, x.userId]),
      [['آهنگ', 'Ada', a]],
    )
    assert.equal(await fetch('/api/musicTrack', { trackId }, kaiToken), data.toString())
    const add = { channelId: voice.id, op: 'add', trackId }
    await ada('player', add, 409)
    adaWs.send(JSON.stringify({ type: 'voice', channelId: voice.id }))
    await eventually(async () => (await voiceOf(ada, a)) === voice.id, 'Ada in voice')
    await kai('player', add, 409)
    const heard = waitEvent(kaiWs, 'state')
    await ada('player', add)
    await heard
    const player = async (viewer) =>
      mine(await viewer('state')).channels.find((c) => c.id === voice.id).player
    assert.equal((await player(kai)).current.title, 'آهنگ')
    const clock = waitEvent(kaiWs, 'clock')
    kaiWs.send(JSON.stringify({ type: 'clock', sent: 12.5 }))
    const answer = await clock
    assert.equal(answer.sent, 12.5)
    assert.ok(Math.abs(answer.now - Date.now()) < 5000)
    const track = {
      id: '4uLU6hMCjMI75M1A2tKUQC',
      kind: 'track',
      title: 'Live',
      artist: 'Someone',
      album: '',
      cover: '',
      duration: 200000,
      position: 3000,
    }
    const live = async () => (await kai('state')).users.find((u) => u.id === a).listening
    adaWs.send(JSON.stringify({ type: 'listening', track }))
    await eventually(async () => (await live())?.title === 'Live', 'live song')
    adaWs.send(JSON.stringify({ type: 'listening', track: null }))
    await eventually(async () => !(await live()), 'live song cleared')
    // A member whose role has no Spotify access cannot announce a song.
    kaiWs.send(JSON.stringify({ type: 'listening', track }))
    await sleep(60)
    assert.equal((await ada('state')).users.find((u) => u.id === k).listening, undefined)
    await kai('spotifyApp', { clientId: 'a'.repeat(32) }, 403)
    await ada('spotifyApp', { clientId: 'a'.repeat(32) })
    assert.equal((await ada('state')).spotifyClientId, 'a'.repeat(32))
    assert.equal((await kai('state')).spotifyClientId, undefined)
    await ada('spotifyApp', { clientId: '' })
    await ada('addonInstall', { serverId: home.id, addon: 'music', installed: false })
    assert.equal(await player(kai), undefined)
    assert.deepEqual(songs(), [])
    adaWs.send(JSON.stringify({ type: 'voice', channelId: null }))
    await eventually(async () => !(await voiceOf(ada, a)), 'Ada left')
  })

  await t.test('private servers, role checks and revoked signaling access', async () => {
    const group = await sam('createServer', { name: 'Shelter' })
    const server = (await sam('state')).servers.find((item) => item.id === group.serverId)
    const invite = server.invite
    const channelId = server.channels[1].id
    const channel = { ...group, name: 'extra', type: 'text' }
    await ada('messages', { channelId }, 403)
    await ada('createChannel', channel, 403)
    await ada('join', { invite })
    await ada('createChannel', channel, 403)
    await sam('role', { ...group, userId: a, role: 'admin' })
    await ada('createChannel', channel)
    await ada('kick', { ...group, userId: s }, 403)
    const { token } = await ada('voice', { encrypted: true, channelId })
    await sam('kick', { ...group, userId: a })
    await ada('voice', { encrypted: true, channelId }, 403)
    await assert.rejects(open('/rtc?access_token=' + token), /403/)
    await ada('join', { invite }, 400)
  })

  await t.test('settings use the channel’s actual server and reach other members', async () => {
    assert.equal(voice.audioBitrate, 64)
    const change = { channelId: voice.id, name: 'Studio', topic: 'Music', audioBitrate: 96 }
    const other = await kai('createServer', { name: 'Other group' })
    await kai('editChannel', { ...change, serverId: other.serverId }, 403)
    const changed = waitEvent(kaiWs, 'state')
    await ada('editChannel', change)
    await changed
    const edited = (await kai('state')).servers[0].channels.find((c) => c.id === voice.id)
    assert.deepEqual(edited, {
      id: voice.id,
      type: 'voice',
      name: 'Studio',
      topic: 'Music',
      audioBitrate: 96,
      usesServerBitrate: false,
    })
    await ada('editChannel', { ...change, name: 'Bad rate', audioBitrate: -42 }, 400)
    await ada('role', { serverId: home.id, userId: k, role: 'admin' })
    await kai('editChannel', { channelId: chat.id, name: 'social', topic: 'Plan a session' })
    assert.equal((await ada('state')).servers[0].channels[0].topic, 'Plan a session')
  })

  const stream = { height: 1080, fps: 60, mbps: 12, priority: 'motion' }
  await t.test(
    'server quality edits are scoped, atomic, shared and limited by available boosts',
    async () => {
      assert.deepEqual(home.quality, { audioBitrate: 64, stream: null })
      assert.equal(voice.usesServerBitrate, true)
      const body = { serverId: home.id, name: 'Headquarters', audioBitrate: 192, stream }
      const read = async () => (await ada('state')).servers[0]
      const other = (await kai('state')).servers[1]
      await sam('editServer', body, 403)
      await ada('editServer', { ...body, serverId: other.id }, 403)
      await ada('editServer', { ...body, audioBitrate: 256 }, 400)
      for (const bad of [{ height: 900 }, { fps: 45 }, { mbps: 10 }, { priority: 'other' }])
        await kai('editServer', { ...body, stream: { ...stream, ...bad }, applyToAll: true }, 400)
      const original = await read()
      assert.equal(original.name, home.name)
      assert.deepEqual(original.quality, home.quality)
      const changed = waitEvent(adaWs, 'state')
      await kai('editServer', body)
      await changed
      const updated = await read()
      assert.equal(updated.name, body.name)
      assert.deepEqual(updated.quality, { audioBitrate: 192, stream })
      assert.equal(updated.channels[1].audioBitrate, 96)
      assert.deepEqual((await kai('state')).servers[1], other)
      await ada('createChannel', { serverId: home.id, type: 'voice', name: 'Games' })
      const games = (await read()).channels.at(-1)
      assert.equal(games.usesServerBitrate, true)
      assert.equal(games.audioBitrate, 192)
      await kai('boost', { serverId: home.id, remove: true })
      const capped = await read()
      assert.equal(capped.quality.audioBitrate, 128)
      assert.equal(capped.channels.at(-1).audioBitrate, 128)
      await ada('editServer', { serverId: home.id, stream: null })
      await kai('boost', { serverId: home.id })
      assert.deepEqual((await read()).quality, { audioBitrate: 192, stream: null })
    },
  )

  await t.test('a voice channel can inherit the default individually or with the whole server', async () => {
    const read = async () => (await sam('state')).servers[0]
    const body = { channelId: voice.id, name: 'Studio', topic: 'Music' }
    await ada('editChannel', { ...body, audioBitrate: 0 })
    assert.equal((await read()).channels[1].audioBitrate, 192)
    await ada('editChannel', { ...body, audioBitrate: 48 })
    await ada('editServer', { serverId: home.id, audioBitrate: 96, stream })
    const before = await read()
    assert.equal(before.channels[1].audioBitrate, 48)
    assert.equal(before.channels.at(-1).audioBitrate, 96)
    await ada('editServer', { serverId: home.id, applyToAll: true })
    const after = await read()
    assert.equal(after.channels[1].topic, 'Music')
    assert.deepEqual(after.channels[0], before.channels[0])
    for (const channel of after.channels.filter((c) => c.type === 'voice')) {
      assert.equal(channel.usesServerBitrate, true)
      assert.equal(channel.audioBitrate, 96)
    }
  })

  await t.test('a member leaves with boosts, server profile and voice removed', async () => {
    const louToken = (await register('lou')).token
    const lou = call(louToken)
    const { me: l } = await lou('state')
    await lou('boost', { serverId: home.id })
    await lou('profile', { scope: 'server', serverId: home.id, displayName: 'Lou here' })
    await lou('block', { userId: k, block: true })
    const louWs = await connect(louToken)
    louWs.send(JSON.stringify({ type: 'voice', channelId: voice.id }))
    await eventually(async () => (await voiceOf(ada, l)) === voice.id, 'Lou in voice')
    roomCalls.length = 0
    await ada('leave', { serverId: home.id }, 403)
    await lou('leave', { serverId: home.id })
    await lou('leave', { serverId: home.id }, 403)
    const own = await lou('state')
    assert.deepEqual(own.servers, [])
    // Blocked people stay in the state after every other link is gone.
    assert.deepEqual(
      own.users.map((u) => u.id),
      [l, k],
    )
    assert.equal(own.users[0].voiceId, null)
    const hq = (await ada('state')).servers[0]
    assert.ok(!hq.members.some((m) => m.userId === l))
    assert.deepEqual(hq.boosts, [k])
    assert.equal(count('SELECT count(*) AS n FROM profiles WHERE userId=? AND serverId=?', l, home.id), 0)
    await eventually(
      () =>
        roomCalls.some(
          (c) =>
            c.method === 'RemoveParticipant' && c.room === 'channel-' + voice.id && c.identity === String(l),
        ),
      'Lou to leave the call',
    )
    louWs.close()
    await once(louWs, 'close')
  })

  await t.test('owners and admins delete channels with their messages, files and calls', async () => {
    const scratch = (await ada('createChannel', { serverId: home.id, name: 'scratch', type: 'text' }))
      .channelId
    const stage = (await ada('createChannel', { serverId: home.id, name: 'Stage', type: 'voice' })).channelId
    await ada('editChannel', { channelId: stage, name: 'Stage', topic: 'Live', audioBitrate: 0 })
    const note = (
      await sam('send', { channelId: scratch, text: 'Soon gone', file: { name: 'n', data: 'YQ==' } })
    ).message
    await kai('react', { messageId: note.id, emoji: '👍' })
    await upload(Buffer.alloc(8388609, 67), samToken, 200, { channelId: scratch, name: 'big.bin' })
    assert.equal(attachments().length, 1)
    kaiWs.send(JSON.stringify({ type: 'voice', channelId: stage }))
    await eventually(async () => (await voiceOf(ada, k)) === stage, 'Kai on stage')
    const { token } = await kai('voice', { encrypted: true, channelId: stage })
    const dm = await kai('dm', { userId: a })
    await sam('deleteChannel', { channelId: scratch }, 403)
    await ada('deleteChannel', dm, 400)
    roomCalls.length = 0
    await kai('deleteChannel', { channelId: stage })
    const st = await ada('state')
    assert.ok(!st.servers[0].channels.some((c) => c.id === stage))
    assert.equal(st.users.find((u) => u.id === k).voiceId, null)
    await eventually(
      () => roomCalls.some((c) => c.method === 'DeleteRoom' && c.room === 'channel-' + stage),
      'the stage room to close',
    )
    await assert.rejects(open('/rtc?access_token=' + token), /403/)
    await ada('deleteChannel', { channelId: scratch })
    await ada('messages', { channelId: scratch }, 403)
    assert.deepEqual(attachments(), [])
    for (const table of ['messages', 'channel_settings'])
      assert.equal(count(`SELECT count(*) AS n FROM ${table} WHERE channelId IN (?,?)`, scratch, stage), 0)
    assert.equal(count('SELECT count(*) AS n FROM reactions WHERE messageId=?', note.id), 0)
    assert.equal(count('SELECT count(*) AS n FROM large_files'), 0)
    assert.match((await ada('deleteChannel', { channelId: chat.id }, 400)).error, /at least one text channel/)
  })

  await t.test('ownership transfers and the owner deletes a whole server', async () => {
    const other = (await kai('state')).servers.find((x) => x.name === 'Other group')
    const target = { serverId: other.id, userId: a }
    await kai('transfer', target, 400)
    await ada('join', { invite: other.invite })
    await sam('join', { invite: other.invite })
    await sam('transfer', target, 403)
    await kai('transfer', target)
    const roles = (await kai('state')).servers.find((x) => x.id === other.id).members
    assert.deepEqual(Object.fromEntries(roles.map((m) => [m.userId, m.role])), {
      [a]: 'owner',
      [k]: 'admin',
      [s]: 'member',
    })
    await kai('deleteServer', { serverId: other.id }, 403)
    await ada('leave', { serverId: other.id }, 403)
    await ada('deleteServer', { serverId: home.id }, 403)
    const [text, lounge] = other.channels
    const { message } = await sam('send', { channelId: text.id, text: 'Bye' })
    await ada('react', { messageId: message.id, emoji: '👋' })
    await upload(Buffer.alloc(8388609, 68), samToken, 200, { channelId: text.id, name: 'bye.bin' })
    await sam('boost', { serverId: other.id })
    await sam('profile', { scope: 'server', serverId: other.id, status: 'Visiting' })
    await ada('editServer', { serverId: other.id, audioBitrate: 96 })
    await ada('editChannel', { channelId: lounge.id, name: 'Lounge', topic: 'Quiet' })
    const samWs = await connect(samToken)
    samWs.send(JSON.stringify({ type: 'voice', channelId: lounge.id }))
    await eventually(async () => (await voiceOf(sam, s)) === lounge.id, 'Sam in the lounge')
    roomCalls.length = 0
    await ada('deleteServer', { serverId: other.id })
    assert.ok(!(await sam('state')).servers.some((x) => x.id === other.id))
    assert.equal(await voiceOf(sam, s), null)
    await eventually(
      () => roomCalls.some((c) => c.method === 'DeleteRoom' && c.room === 'channel-' + lounge.id),
      'the lounge room to close',
    )
    assert.deepEqual(attachments(), [])
    for (const [table, column] of [
      ['servers', 'id'],
      ['members', 'serverId'],
      ['channels', 'serverId'],
      ['boosts', 'serverId'],
      ['profiles', 'serverId'],
      ['server_quality', 'serverId'],
    ])
      assert.equal(count(`SELECT count(*) AS n FROM ${table} WHERE ${column}=?`, other.id), 0, table)
    for (const table of ['messages', 'channel_settings'])
      assert.equal(
        count(`SELECT count(*) AS n FROM ${table} WHERE channelId IN (?,?)`, text.id, lounge.id),
        0,
      )
    assert.equal(count('SELECT count(*) AS n FROM reactions WHERE messageId=?', message.id), 0)
    // The freed boost can be used again.
    await sam('boost', { serverId: home.id })
    await sam('boost', { serverId: home.id, remove: true })
    samWs.close()
    await once(samWs, 'close')
  })

  await t.test('deleted server and channel IDs cannot be reused by stale calls or drafts', async () => {
    const create = async () => {
      const { serverId } = await ada('createServer', { name: 'Temporary' })
      const { channelId } = await ada('createChannel', { serverId, name: 'Temp', type: 'voice' })
      return { serverId, channelId }
    }
    const original = await create()
    const { token } = await ada('voice', { ...original, encrypted: true })
    await ada('deleteServer', original)
    const replacement = await create()
    assert.ok(replacement.serverId > original.serverId)
    assert.ok(replacement.channelId > original.channelId)
    await assert.rejects(open('/rtc?access_token=' + token), /403/)
    await ada('deleteServer', replacement)
  })

  await t.test('a password change keeps only this session and sign out everywhere ends all', async () => {
    const second = (await anon('login', { username: 'sam', password })).token
    const secondWs = await connect(second)
    const wrong = await sam('password', { current: random(), next: random() }, 403)
    assert.equal(wrong.error, 'Incorrect current password.')
    await sam('password', { current: password, next: 'short' }, 400)
    const closed = once(secondWs, 'close')
    await sam('password', { current: password, next: samPassword })
    assert.equal((await closed)[0], 4001)
    await call(second)('state', {}, 401)
    assert.equal((await sam('state')).me, s)
    await anon('login', { username: 'sam', password }, 401)
    const third = (await anon('login', { username: 'sam', password: samPassword })).token
    const thirdWs = await connect(third)
    const ended = once(thirdWs, 'close')
    await call(third)('logoutAll')
    assert.equal((await ended)[0], 4001)
    await sam('state', {}, 401)
    await call(third)('state', {}, 401)
  })

  await t.test('logout closes socket and restart retains sessions and messages', async () => {
    const closed = once(kaiWs, 'close')
    await kai('logout')
    assert.equal((await closed)[0], 4001)
    await kai('state', {}, 401)
    await ada('send', { channelId: chat.id, text: 'Persist' })
    adaWs.close()
    await once(adaWs, 'close')
    app.close()
    await once(app, 'close')
    app = start(config)
    await once(app, 'listening')
    assert.equal((await ada('messages', { channelId: chat.id })).messages[0].text, 'Persist')
    const group = (await ada('state')).servers[0]
    assert.equal(group.name, 'Headquarters')
    assert.deepEqual(group.quality, { audioBitrate: 96, stream })
    const saved = group.channels[1]
    assert.equal(saved.usesServerBitrate, true)
    assert.equal(saved.name, 'Studio')
    assert.equal(saved.audioBitrate, 96)
    assert.equal((await ada('state')).users.find((u) => u.id === k).bio, 'hello')
  })

  // Runs after the restart, which also resets the per-address limit of 30 per minute.
  await t.test('failed sign-ins are limited per username without revealing accounts', async () => {
    const login = (username, secret, status) => anon('login', { username, password: secret }, status)
    for (let i = 0; i < 3; i++) await login('sam', random(), 401)
    await login('sam', samPassword)
    for (let i = 0; i < 10; i++) await login(i % 2 ? 'SAM' : 'sam', random(), 401)
    const locked = await login('Sam', samPassword, 429)
    assert.match(locked.error, /Too many failed sign-in attempts for this username/)
    for (let i = 0; i < 10; i++) await login('nobody', random(), 401)
    const unknown = await login('nobody', random(), 429)
    assert.equal(unknown.error.replace(/\d+/g, 'N'), locked.error.replace(/\d+/g, 'N'))
    await login('ada', password)
  })
  await t.test('owner-only panel, scoped session, moderation and private fields', async () => {
    app.close()
    await once(app, 'close')
    app = start(config)
    await once(app, 'listening')
    await ada('admin', { op: 'dashboard' }, 403)
    await anon('adminLogin', { username: 'kai', password }, 403)
    const panel = call((await anon('adminLogin', { username: 'ada', password })).token)
    const admin = (op, b = {}, status = 200) => panel('admin', { op, ...b }, status)
    const group = (await ada('state')).servers[0]
    await admin('create', { username: 'test-user', password, serverId: group.id })
    const dashboard = await admin('dashboard')
    const userId = dashboard.users.find((u) => u.username === 'test-user').id
    assert.ok(!JSON.stringify(dashboard).includes(password))
    assert.ok(dashboard.users.some((u) => u.username === 'openbeta'))
    assert.ok(!JSON.stringify(dashboard).includes('open@example.com'))
    assert.ok(!dashboard.users.some((u) => 'salt' in u || 'hash' in u))
    const user = call((await anon('login', { username: 'test-user', password })).token)
    await user('admin', { op: 'suspend', userId: a }, 403)
    await admin('suspend', { userId: a }, 400)
    await admin('vip', { userId, vip: true })
    await admin('profile', { userId, displayName: 'Test' })
    await admin('role', { userId, serverId: group.id, role: 'admin' })
    assert.equal((await user('state')).users.find((u) => u.id === userId).vip, true)
    await admin('suspend', { userId })
    await user('state', {}, 401)
    await anon('login', { username: 'test-user', password }, 403)
    await admin('resume', { userId })
    const next = random()
    await admin('password', { userId, password: next })
    await anon('login', { username: 'test-user', password }, 401)
    await anon('login', { username: 'test-user', password: next })
    await admin('transfer', { userId, serverId: group.id })
    await admin('dashboard', {}, 403)
    const nextOwner = call((await anon('adminLogin', { username: 'test-user', password: next })).token)
    await nextOwner('admin', { op: 'transfer', serverId: group.id, userId: a })
    await admin('dashboard', {}, 403)
  })
  await t.test(
    'remote gateway checks membership, shares a reachable DM host and honors removal',
    async () => {
      const panel = call((await anon('adminLogin', { username: 'ada', password })).token)
      const admin = (op, b = {}, status = 200) => panel('admin', { op, ...b }, status)
      const host = '127.0.0.1',
        lk = 'DC' + random().slice(0, 20),
        secret = random()
      await admin('nodeAdd', { host, lk, secret, name: 'Test node', cert: ca.toString() })
      const turn = createServer()
      for (let port = 19721; port < 19750; port++) {
        turn.listen(port, host)
        try {
          await once(turn, 'listening')
          break
        } catch (e) {
          if (!['EADDRINUSE', 'EACCES'].includes(e.code)) throw e
        }
      }
      const node = startNode({
        TURN_PORT: turn.address().port,
        ...config,
        CORE: host + ':' + app.address().port,
        CORE_CERT: config.TLS_CERT,
        LK_KEY: lk,
        LK_SECRET: secret,
      })
      await once(node, 'listening')
      const sockets = []
      try {
        await eventually(async () => (await admin('dashboard')).nodes[1]?.online, 'media heartbeat')
        const nodes = (await ada('state')).nodes
        const nodeId = nodes[1].id
        assert.equal(nodes.length, 2)
        await admin('updates', { nodeId })
        const routes = await fetch('/routes')
        assert.equal(JSON.parse(routes).nodes[0].updates, 1)
        assert.ok(!routes.includes(secret) && !JSON.stringify(nodes).includes(secret))
        const core = { host, port: app.address().port, ca, pin: new X509Certificate(ca).fingerprint256 }
        const edge = { host, port: node.address().port, ca }
        const agent = transport.agent(core, edge)
        const through = (name, data, token) =>
          desktopNetwork.request({ ...core, agent }, '/api/' + name, data, token, 4000)
        const directory = JSON.parse(routes)
        assert.equal(transport.signedDirectory(directory, ca)[0].host, host)
        assert.throws(() => transport.signedDirectory({ ...directory, nodes: [] }, ca))
        assert.throws(() => transport.signedDirectory(directory, ca, Date.now() + 8 * 86400000))
        await eventually(async () => (await desktopNetwork.request(edge, '/health')).relay, 'gateway relay')
        const { token: relayed } = await through('login', { username: 'kai', password })
        assert.equal((await through('state', {}, relayed)).me, k)
        const viaWs = new WebSocket('wss://' + host + ':' + core.port + '/ws', { agent, ca })
        sockets.push(viaWs)
        await once(viaWs, 'open')
        const welcome = waitEvent(viaWs, 'ready')
        viaWs.send(JSON.stringify({ type: 'auth', token: relayed }))
        await welcome
        const client = call((await anon('login', { username: 'kai', password })).token)
        const peer = await connect((await anon('login', { username: 'kai', password })).token)
        sockets.push(peer)
        peer.send(JSON.stringify({ type: 'pings', pings: { 0: 200, [nodeId]: 35 } }))
        const { channelId } = await ada('dm', { userId: k })
        const first = await ada('voice', { encrypted: true, channelId, pings: { 0: 15, [nodeId]: 45 } })
        assert.equal(first.nodeId, nodeId)
        assert.equal(
          (await client('voice', { encrypted: true, channelId, pings: { 0: 1, [nodeId]: 30 } })).nodeId,
          nodeId,
        )
        const signal = async () => {
          const socket = new WebSocket(
            'wss://127.0.0.1:' + node.address().port + '/rtc?access_token=' + first.token,
            { ca },
          )
          sockets.push(socket)
          await once(socket, 'open')
          return socket
        }
        const remote = await signal()
        const echo = once(remote, 'message')
        remote.send('call')
        assert.equal(String((await echo)[0]), 'call')
        remote.close()
        // A call token works only as long as the sign-in it was made for, also through a gateway.
        const signIn = (await anon('login', { username: 'kai', password })).token
        const leaving = call(signIn)
        const ended = await leaving('voice', { encrypted: true, channelId, pings: { 0: 1, [nodeId]: 30 } })
        const enter = async () => {
          const socket = new WebSocket(
            'wss://127.0.0.1:' + node.address().port + '/rtc?access_token=' + ended.token,
            { ca },
          )
          sockets.push(socket)
          await once(socket, 'open')
          socket.close()
        }
        await enter()
        await leaving('logout')
        await assert.rejects(enter(), /403/)
        // The gateway has no accounts. It gets the limits from the core and reports back to it.
        await admin('userFeatureOverride', { userId: k, feature: 'stream.uhd4k', state: 'locked' })
        const own = await client('voice', { encrypted: true, channelId, pings: { 0: 1, [nodeId]: 30 } })
        const limited = new WebSocket(
          'wss://127.0.0.1:' + node.address().port + '/rtc?access_token=' + own.token,
          { ca },
        )
        sockets.push(limited)
        await once(limited, 'open')
        const stopped = waitEvent(peer, 'streamStopped')
        inRoom = [uhdScreen(k)]
        assert.deepEqual(await stopped, { type: 'streamStopped', channelId, height: 1440, mbps: 0 })
        inRoom = []
        limited.close()
        await admin('userFeatureReset', { userId: k })
        const got = waitEvent(viaWs, 'messages')
        await ada('send', { channelId, text: 'direct to edge' })
        await got
        const answer = waitEvent(peer, 'messages')
        await through('send', { channelId, text: 'edge to direct' }, relayed)
        await answer
        await eventually(async () => (await ada('state')).nodes[1]?.turn, 'TURN readiness')
        const joined = await through(
          'voice',
          { encrypted: true, channelId, smart: true, pings: { 0: 14, [nodeId]: 24 }, alternate: true },
          relayed,
        )
        assert.equal(joined.nodeId, 0)
        assert.equal(joined.turn?.port, turn.address().port)
        assert.equal(
          (await ada('voice', { encrypted: true, channelId, smart: true, pings: { 0: 18 } })).nodeId,
          0,
        )
        const viaRtc = new WebSocket(
          'wss://' + host + ':' + core.port + '/rtc?access_token=' + joined.token,
          { ca, agent },
        )
        sockets.push(viaRtc)
        await once(viaRtc, 'open')
        const received = once(viaRtc, 'message')
        viaRtc.send('relayed signaling')
        assert.equal(String((await received)[0]), 'relayed signaling')
        viaRtc.close()
        await admin('updates', { nodeId: 0 })
        await admin('nodeRemove', { nodeId }, 400)
        await ada('block', { userId: k, block: true })
        await assert.rejects(signal(), /403/)
        const serverId = (await ada('state')).servers[0].id
        await ada('editServer', { serverId, nodeId })
        assert.equal((await ada('state')).servers[0].nodeId, nodeId)
        await admin('nodeRemove', { nodeId })
        assert.equal((await ada('state')).servers[0].nodeId, -1)
        assert.equal((await ada('state')).nodes.length, 1)
      } finally {
        for (const s of sockets) s.terminate()
        turn.close()
        node.close()
        await once(node, 'close')
      }
    },
  )
  await t.test(
    'APP roles, 20 badge styles, custom role CRUD, per-user overrides and 4-state feature enforcement',
    async () => {
      const panel = call((await anon('adminLogin', { username: 'ada', password })).token)
      const admin = (op, b = {}, status = 200) => panel('admin', { op, ...b }, status)
      const dash = await admin('dashboard')
      const defaultNames = dash.roles.map((r) => r.name)
      for (const expected of ['Founder', 'Co-Founder', 'VIP', 'Pro', 'Plus', 'Beta-Tester', 'User']) {
        assert.ok(defaultNames.includes(expected), 'Missing role ' + expected)
      }
      assert.equal(dash.users.find((u) => u.id === a).roleId, 'founder')
      assert.equal(dash.users.find((u) => u.id === k).roleId, 'user')

      // Create custom role with specific animated badge and mixed enabled/locked/disabled/hidden states
      await admin('roleCreate', {
        name: 'Sponsor',
        description: 'Custom supporter role',
        priority: 85,
        badgeStyle: 'plasma-wave',
        badgeEmoji: '☄️',
        badgeText: 'Sponsor',
        badgePlacement: 'everywhere',
        badgeSize: 'prominent',
        features: {
          'profile.scenes': 'disabled',
          'profile.vipCosmetics': 'locked',
          'chat.superReactions': 'hidden',
          'chat.largeFiles': 'disabled',
          'stream.uhd4k': 'locked',
        },
      })
      const withSponsor = await admin('dashboard')
      const sponsor = withSponsor.roles.find((r) => r.name === 'Sponsor')
      assert.ok(sponsor)
      assert.equal(sponsor.badgeStyle, 'plasma-wave')

      // Assign Kai to Sponsor and verify client state reflects badge + features
      const kaiFreshToken = (await anon('login', { username: 'kai', password })).token
      const kaiFresh = call(kaiFreshToken)
      await admin('userRole', { userId: k, roleId: sponsor.id })
      const kaiState = await kaiFresh('state')
      assert.equal(kaiState.users.find((u) => u.id === k).role.badgeStyle, 'plasma-wave')
      assert.equal(kaiState.users.find((u) => u.id === k).role.badgePlacement, 'everywhere')
      assert.equal(kaiState.features['profile.scenes'], 'disabled')
      assert.equal(kaiState.features['profile.vipCosmetics'], 'locked')
      assert.equal(kaiState.features['chat.superReactions'], 'hidden')

      // Disabled feature returns exact unavailable message
      const sceneRes = await kaiFresh('profile', { scene: 'aurora' }, 403)
      assert.equal(sceneRes.error, 'This feature is currently unavailable.')
      // The former VIP frame is no longer locked
      await kaiFresh('profile', { decoration: 'royal' })
      await kaiFresh('profile', { decoration: '' })
      // Hidden feature returns 403 on super reaction
      const textChannel = kaiState.servers[0]?.channels.find((c) => c.type === 'text')
      let targetChanId = textChannel?.id
      if (!targetChanId) {
        const srv = (await ada('state')).servers[0]
        await admin('addMember', { serverId: srv.id, userId: k })
        targetChanId = srv.channels.find((c) => c.type === 'text').id
      }
      const { message: msg } = await kaiFresh('send', { channelId: targetChanId, text: 'feature test' })
      await kaiFresh('react', { messageId: msg.id, emoji: '!🔥' }, 403)
      // Disabled large upload rejected before storing
      const bigRes = await upload(Buffer.alloc(8 * 1024 * 1024 + 1), kaiFreshToken, 403, {
        channelId: targetChanId,
        name: 'big.bin',
        text: '',
      })
      assert.equal(bigRes.error, 'This feature is currently unavailable.')

      // Per-user override unlocks scenes specifically for Kai while keeping role disabled
      await admin('userFeatureOverride', { userId: k, feature: 'profile.scenes', state: 'enabled' })
      await kaiFresh('profile', { scene: 'aurora' })
      assert.equal((await kaiFresh('state')).users.find((u) => u.id === k).scene, 'aurora')

      // A second pass for a friend whose VIP access an admin has turned off is a clear refusal
      await admin('userFeatureOverride', { userId: k, feature: 'profile.vipCosmetics', state: 'disabled' })
      await ada('block', { userId: k, block: false })
      await ada('friend', { username: 'kai' })
      await kaiFresh('friend', { username: 'ada' })
      await ada('pass', { userId: k })
      assert.equal((await ada('pass', { userId: k }, 400)).error, 'Your friend already has VIP.')
      await ada('pass', { userId: k, revoke: true })

      // Reset overrides -> scenes becomes disabled again
      await admin('userFeatureReset', { userId: k })
      await kaiFresh('profile', { scene: 'harbor' }, 403)

      // Deleting default 'user' role is refused
      await admin('roleDelete', { roleId: 'user' }, 400)

      // Deleting custom 'Sponsor' role automatically returns Kai to 'user'
      await admin('roleDelete', { roleId: sponsor.id })
      const afterDelete = await admin('dashboard')
      assert.ok(!afterDelete.roles.some((r) => r.id === sponsor.id))
      assert.equal(afterDelete.users.find((u) => u.id === k).roleId, 'user')
    },
  )
  await t.test('activation codes, timed access, locked calls and hidden paid looks', async () => {
    const panel = call((await anon('adminLogin', { username: 'ada', password })).token)
    const admin = (op, b = {}, status = 200) => panel('admin', { op, ...b }, status)
    const kaiToken = (await anon('login', { username: 'kai', password })).token
    const buyer = call(kaiToken)
    const socket = await connect(kaiToken)
    const seen = async () => (await ada('state')).users.find((u) => u.id === k)
    const own = async () => (await buyer('state')).users.find((u) => u.id === k)
    const channelId = (await buyer('state')).servers[0].channels.find((c) => c.type === 'voice').id
    const joinRtc = (token) => open('/rtc?access_token=' + token)
    const sources = async () =>
      (
        await new TokenVerifier(config.LK_KEY, config.LK_SECRET).verify(
          (await buyer('voice', { encrypted: true, channelId })).token,
        )
      ).video.canPublishSources
    const updates = () =>
      roomCalls.filter((c) => c.method === 'UpdateParticipant' && c.permission && c.identity === String(k))

    // Two frames of one pixel.
    const frame = '21f904010a0000002c0000000001000100000202440100'
    const head = '47494638396101000100800000ffffff000000'
    const gif = 'data:image/gif;base64,' + Buffer.from(head + frame + frame + '3b', 'hex').toString('base64')
    const { id: avatar } = await buyer('uploadPicture', { data: gif })
    await buyer('profile', { avatar, decoration: 'orbit', bio: 'Hello' })
    assert.equal(await sources(), undefined)
    const before = (await buyer('voice', { encrypted: true, channelId })).token

    const { roles } = await admin('dashboard')
    const free = roles.find((r) => r.id === 'user')
    await admin('roleUpdate', {
      roleId: 'user',
      features: {
        'stream.screenShare': 'locked',
        'stream.uhd4k': 'locked',
        'profile.frames': 'locked',
        'profile.animatedMedia': 'locked',
      },
    })
    const plain = await seen()
    assert.equal(plain.decoration, '')
    assert.equal(plain.avatar, avatar + '.still')
    assert.equal(
      Buffer.from((await ada('picture', { id: plain.avatar })).data.split(',')[1], 'base64').toString('hex'),
      head + frame + '3b',
    )
    // Saving the profile with what the member sees now keeps the hidden choices.
    const visible = await own()
    await buyer('profile', { avatar: visible.avatar, decoration: visible.decoration, bio: 'Still here' })
    await buyer('profile', { decoration: 'halo' }, 403)
    await buyer('uploadPicture', { data: gif }, 403)

    assert.deepEqual(await sources(), ['microphone', 'camera'])
    await assert.rejects(joinRtc(before), /403/)
    const signal = await joinRtc((await buyer('voice', { encrypted: true, channelId })).token)

    // Only the owner panel makes codes. The answer to the panel is the only place that shows them.
    await buyer('admin', { op: 'codesCreate', roleId: 'pro', days: 30 }, 403)
    const { codes } = await admin('codesCreate', { roleId: 'pro', days: 30, count: 2, note: 'Test' })
    const known = JSON.stringify([await admin('codesList'), await admin('dashboard')])
    for (const code of codes) assert.ok(!known.includes(code.slice(6)))
    assert.match(known, /2 × Pro, 30 days/)

    roomCalls.length = 0
    const result = await buyer('redeem', { code: codes[0] })
    assert.equal(result.role.id, 'pro')
    await eventually(() => updates().length, 'unlocked sources')
    assert.deepEqual(updates()[0].permission.canPublishSources ?? [], [])
    const paid = await buyer('state')
    assert.equal(paid.features['stream.screenShare'], 'enabled')
    assert.equal(paid.subscriptions[0].role.id, 'pro')
    assert.ok(paid.subscriptions[0].expires > Date.now() + 29.9 * 86400000)
    assert.equal((await ada('state')).subscriptions.length, 0)
    const full = await seen()
    assert.equal(full.decoration, 'orbit')
    assert.equal(full.avatar, avatar)
    assert.equal(full.bio, 'Still here')
    assert.equal(full.role.id, 'pro')
    await buyer('redeem', { code: codes[0] }, 409)

    // The end of a subscription needs no request. The heartbeat only announces it.
    inspect('UPDATE subscriptions SET expires=? WHERE userId=?', Date.now() - 1, k)
    assert.equal((await buyer('state')).features['stream.screenShare'], 'locked')
    assert.equal((await seen()).decoration, '')
    await eventually(() => updates().length > 1, 'locked sources')
    assert.deepEqual(updates().at(-1).permission.canPublishSources, ['MICROPHONE', 'CAMERA'])
    const account = (await admin('dashboard')).users.find((u) => u.id === k)
    assert.equal(account.roleId, 'user')
    assert.equal(account.subscriptions[0].roleId, 'pro')

    // A client that ignores the lock on 4K is stopped by the server.
    await admin('userFeatureOverride', { userId: k, feature: 'stream.screenShare', state: 'enabled' })
    const stopped = waitEvent(socket, 'streamStopped')
    inRoom = [uhdScreen(k)]
    assert.equal((await stopped).height, 1440)
    assert.ok(!updates().at(-1).permission.canPublishSources.includes('SCREEN_SHARE'))
    inRoom = []

    for (let i = 0; i < 9; i++) await buyer('redeem', { code: 'LUCID-' + i }, 400)
    assert.match((await buyer('redeem', { code: codes[1] }, 429)).error, /Too many wrong codes/)
    signal.close()
    await admin('userFeatureReset', { userId: k })
    await admin('roleUpdate', { roleId: 'user', features: free.features })
  })

  await t.test('diagnostics engine submission, feature gating, owner inspection and clearing', async () => {
    const panel = call((await anon('adminLogin', { username: 'ada', password })).token)
    const admin = (op, b = {}, status = 200) => panel('admin', { op, ...b }, status)
    const kaiFresh = call((await anon('login', { username: 'kai', password })).token)

    // Submit a client diagnostic report with findings and samples
    const submitted = await kaiFresh('diagReport', {
      version: '1.0.35',
      platform: 'win32',
      trigger: 'manual',
      severity: 'warning',
      summary: 'Screen share frame rate fell below target',
      findings: [
        {
          code: 'stream.low_fps',
          severity: 'warning',
          title: 'Screen share frame rate fell below target',
          detail: 'Encoded 14 fps against 60 fps target.',
        },
      ],
      env: { desktop: true, cores: 12 },
      call: { channelId: 1, sharing: true },
      metrics: { rttMs: 232, outboundFps: 14 },
      samples: [{ at: Date.now(), transport: { rttMs: 232 } }],
      events: [{ at: Date.now(), kind: 'stream', message: 'Started share' }],
    })
    assert.ok(submitted.id > 0)
    assert.equal(submitted.severity, 'warning')
    assert.equal(submitted.findings.length, 1)

    // Non-owner cannot access owner diagnostic endpoints
    await kaiFresh('admin', { op: 'diagnosticsList' }, 403)
    await kaiFresh('admin', { op: 'diagnosticsGet', reportId: submitted.id }, 403)
    await kaiFresh('admin', { op: 'diagnosticsClear' }, 403)

    // Owner dashboard and list/detail endpoints expose the stored report
    const dash = await admin('dashboard')
    assert.ok(Array.isArray(dash.diagnostics))
    assert.ok(dash.diagnostics.some((r) => r.id === submitted.id && r.username === 'kai'))

    const listed = await admin('diagnosticsList', { limit: 10 })
    assert.ok(listed.reports.some((r) => r.id === submitted.id))

    const detail = await admin('diagnosticsGet', { reportId: submitted.id })
    assert.equal(detail.id, submitted.id)
    assert.equal(detail.username, 'kai')
    assert.equal(detail.report.metrics.rttMs, 232)
    assert.equal(detail.findings[0].code, 'stream.low_fps')

    // Lucid Admin APP feature gate enforces disabled and locked states for app.diagnostics
    await admin('userFeatureOverride', { userId: k, feature: 'app.diagnostics', state: 'disabled' })
    const disabledRes = await kaiFresh('diagReport', { version: '1.0.35', trigger: 'manual' }, 403)
    assert.equal(disabledRes.error, 'This feature is currently unavailable.')
    await admin('userFeatureOverride', { userId: k, feature: 'app.diagnostics', state: 'locked' })
    await kaiFresh('diagReport', { version: '1.0.35', trigger: 'manual' }, 403)
    await admin('userFeatureReset', { userId: k })

    // Owner can clear stored reports
    await admin('diagnosticsClear')
    const afterClear = await admin('diagnosticsList')
    assert.equal(afterClear.reports.length, 0)
  })
})
