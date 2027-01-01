import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { randomBytes, X509Certificate } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer as createHttp, request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { connect as tlsConnect } from 'node:tls'
import { createServer as createNet } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { WebSocket, WebSocketServer } from 'ws'
import {
  CATEGORIES,
  createCoreTraffic,
  createNodeTraffic,
  monotonicDelta,
  utcDay,
} from './traffic.mjs'
import { start } from './index.mjs'
import { startNode } from './node.mjs'

const gitOpenSSL = 'C:/Program Files/Git/usr/bin/openssl.exe'
const openssl = existsSync(gitOpenSSL) ? gitOpenSSL : 'openssl'

function makeCert(dir, name, host = '127.0.0.1', extraSan = '') {
  const keyPath = join(dir, name + '.key')
  const certPath = join(dir, name + '.crt')
  const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(host)
  const san = (isIp ? 'IP:' + host : 'DNS:' + host) + (extraSan ? ',' + extraSan : '')
  execFileSync(
    openssl,
    [
      'req',
      '-x509',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:prime256v1',
      '-nodes',
      '-days',
      '1',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-subj',
      '/CN=' + host,
      '-addext',
      'subjectAltName=' + san,
    ],
    { stdio: 'pipe' },
  )
  const key = readFileSync(keyPath)
  const cert = readFileSync(certPath, 'utf8')
  const pin = new X509Certificate(cert).fingerprint256
  return { keyPath, certPath, key, cert, pin }
}

function httpsFetch(host, port, ca, path, { method = 'GET', headers = {}, body, token } = {}) {
  return new Promise((resolve, reject) => {
    const isRaw = Buffer.isBuffer(body)
    const payload =
      body !== undefined ? (isRaw || typeof body === 'string' ? body : JSON.stringify(body)) : undefined
    const req = httpsRequest(
      {
        hostname: host,
        port,
        path,
        method,
        ca,
        agent: false,
        headers: {
          ...(payload !== undefined && !isRaw && !headers['Content-Type']
            ? { 'Content-Type': 'application/json' }
            : {}),
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const buf = Buffer.concat(chunks)
          resolve({ status: res.statusCode, headers: res.headers, body: buf, text: buf.toString('utf8') })
        })
      },
    )
    req.on('error', reject)
    req.end(payload)
  })
}

async function closeServer(srv) {
  if (!srv || !srv.listening) return
  srv.closeAllConnections?.()
  srv.close()
  await once(srv, 'close')
}

async function freePort(host = '127.0.0.1', startPort = 22100) {
  for (let p = startPort; p < 29999; p++) {
    const s = createNet()
    try {
      s.listen(p, host)
      await once(s, 'listening')
      const { port } = s.address()
      s.close()
      await once(s, 'close')
      return port
    } catch {
      try {
        s.close()
      } catch {}
    }
  }
  throw Error('No free port available')
}

test('monotonicDelta handles normal increments, reboot/restart wrap-around, initial baselines and invalid inputs', () => {
  assert.deepEqual(CATEGORIES, ['media', 'updates', 'files', 'chat', 'relay'])
  assert.equal(utcDay(Date.UTC(2026, 0, 5, 23, 59, 59)), '2026-01-05')

  // Normal monotonic increments
  assert.equal(monotonicDelta(500, 200), 300)
  assert.equal(monotonicDelta(200, 200), 0)
  assert.equal(monotonicDelta(1000.9, 500), 500)

  // Reboot / service restart wrap-around (current < previous)
  assert.equal(monotonicDelta(120, 5000), 120)
  assert.equal(monotonicDelta(0, 5000), 0)

  // First-ever reading (previous == null)
  assert.equal(monotonicDelta(1234, null), 1234)
  assert.equal(monotonicDelta(1234, undefined, { treatFirstAsZero: false }), 1234)
  assert.equal(monotonicDelta(987654321, null, { treatFirstAsZero: true }), 0)

  // Invalid / negative values
  assert.equal(monotonicDelta(-1, 100), 0)
  assert.equal(monotonicDelta(NaN, 100), 0)
  assert.equal(monotonicDelta(Infinity, 100), 0)
  assert.equal(monotonicDelta('100', 50), 0)
})

test('Core SQLite traffic persists across DB close/reopen, preserves daily + per-user totals and prunes >365d rows', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-traffic-core-'))
  const dbPath = join(dir, 'core.sqlite')
  let db1, db2, tr1, tr2
  t.after(() => {
    tr1?.stop()
    tr2?.stop()
    try {
      db1?.close()
    } catch {}
    try {
      db2?.close()
    } catch {}
    rmSync(dir, { recursive: true, force: true })
  })

  let clock = Date.UTC(2026, 4, 10, 12, 0, 0) // 2026-05-10
  db1 = new DatabaseSync(dbPath)
  db1.exec('CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT, displayName TEXT)')
  db1.prepare("INSERT INTO users(id,username,displayName) VALUES(1,'alice','Alice'),(2,'bob','Bob')").run()

  tr1 = createCoreTraffic({
    db: db1,
    now: () => clock,
    readNic: () => null,
    readUnits: async () => ({}),
  })

  // Day 1 traffic across all 5 categories and 2 users
  tr1.record('chat', 100, 250, 1)
  tr1.record('files', 4000, 8000, 1)
  tr1.record('media', 1500, 2500, 2)
  tr1.record('updates', 500, 50000, 1) // updates does NOT map into traffic_users
  tr1.record('relay', 900, 1100, 2) // relay does NOT map into traffic_users

  // Seed an ancient daily row (>365 days old) to confirm lazy pruning
  tr1.flush()
  db1
    .prepare(
      "INSERT INTO traffic_daily(day,kind,serverId,rx,tx,chatRx,chatTx) VALUES('2024-01-01','core',0,111,222,111,222)",
    )
    .run()
  db1
    .prepare(
      "INSERT INTO traffic_user_daily(day,userId,rx,tx,chatRx,chatTx) VALUES('2024-01-01',1,111,222,111,222)",
    )
    .run()

  // Simulate full process/server restart (stop flushes pending, then close DB)
  tr1.stop()
  db1.close()
  db1 = null
  tr1 = null

  // Reopen on Day 2 (2026-05-11)
  clock = Date.UTC(2026, 4, 11, 14, 0, 0)
  db2 = new DatabaseSync(dbPath)
  tr2 = createCoreTraffic({
    db: db2,
    now: () => clock,
    readNic: () => null,
    readUnits: async () => ({}),
  })
  tr2.record('chat', 50, 75, 1)
  tr2.record('files', 200, 300, 2)

  const repAll = tr2.report({ range: 'all' })
  assert.equal(repAll.range, 'all')
  assert.equal(repAll.totals.chatRx, 150)
  assert.equal(repAll.totals.chatTx, 325)
  assert.equal(repAll.totals.filesRx, 4200)
  assert.equal(repAll.totals.filesTx, 8300)
  assert.equal(repAll.totals.updatesRx, 500)
  assert.equal(repAll.totals.updatesTx, 50000)
  assert.equal(repAll.totals.relayRx, 900)
  assert.equal(repAll.totals.relayTx, 1100)
  assert.equal(repAll.totals.mediaRx, 1500)
  assert.equal(repAll.totals.mediaTx, 2500)
  assert.equal(repAll.totals.rx, 7250)
  assert.equal(repAll.totals.tx, 62225)
  assert.equal(repAll.totals.total, 69475)
  assert.equal(repAll.daily.length, 30)

  const day1 = repAll.daily.find((d) => d.day === '2026-05-10')
  const day2 = repAll.daily.find((d) => d.day === '2026-05-11')
  assert.equal(day1.chat, 350)
  assert.equal(day1.files, 12000)
  assert.equal(day1.updates, 50500)
  assert.equal(day1.relay, 2000)
  assert.equal(day1.media, 4000)
  assert.equal(day1.byServer['core:0'].total, 68850)
  assert.equal(day2.chat, 125)
  assert.equal(day2.files, 500)
  assert.equal(day2.byServer['core:0'].total, 625)

  // Verify per-user totals (excluding updates/relay)
  assert.equal(repAll.users.length, 2)
  const u1 = repAll.users.find((u) => u.userId === 1)
  const u2 = repAll.users.find((u) => u.userId === 2)
  assert.equal(u1.username, 'alice')
  assert.equal(u1.chatRx, 150)
  assert.equal(u1.chatTx, 325)
  assert.equal(u1.filesRx, 4000)
  assert.equal(u1.filesTx, 8000)
  assert.equal(u1.total, 12475)
  assert.equal(u2.username, 'bob')
  assert.equal(u2.filesRx, 200)
  assert.equal(u2.filesTx, 300)
  assert.equal(u2.mediaRx, 1500)
  assert.equal(u2.mediaTx, 2500)
  assert.equal(u2.total, 4500)

  // Verify range: 'today' isolates Day 2 only while keeping server.lifetime intact
  const repToday = tr2.report({ range: 'today' })
  assert.equal(repToday.daily.length, 1)
  assert.equal(repToday.daily[0].day, '2026-05-11')
  assert.equal(repToday.totals.total, 625)
  assert.equal(repToday.servers[0].period.total, 625)
  assert.equal(repToday.servers[0].lifetime.total, 69475)
  assert.equal(repToday.users.find((u) => u.userId === 1).total, 125)
  assert.equal(repToday.users.find((u) => u.userId === 2).total, 500)

  // Verify range: '7d' and 'month'
  assert.equal(tr2.report({ range: '7d' }).daily.length, 7)
  assert.equal(tr2.report({ range: 'month' }).daily.length, 11) // May 1..May 11

  // Verify >365 day old rows were lazily pruned
  assert.equal(db2.prepare("SELECT count(*) AS n FROM traffic_daily WHERE day='2024-01-01'").get().n, 0)
  assert.equal(db2.prepare("SELECT count(*) AS n FROM traffic_user_daily WHERE day='2024-01-01'").get().n, 0)
})

test('Media Node JSON checkpoint persistence + Core ingestRemote monotonic math survive restarts, reboots and state file wipes', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-traffic-node-'))
  const stateFile = join(dir, 'traffic-state.json')
  const dbPath = join(dir, 'core.sqlite')
  let db, coreTr, node1, node2, node3
  t.after(() => {
    node1?.stop()
    node2?.stop()
    node3?.stop()
    coreTr?.stop()
    try {
      db?.close()
    } catch {}
    rmSync(dir, { recursive: true, force: true })
  })

  let nic = { rx: 500_000_000, tx: 900_000_000 }
  let unitCounters = {
    'lucid-livekit.service': { rx: 1000, tx: 2000 },
    'lucid-turn.service': { rx: 400, tx: 600 },
  }

  node1 = createNodeTraffic({
    stateFile,
    readNic: () => ({ ...nic }),
    readUnits: async () => structuredClone(unitCounters),
  })

  // First NIC poll establishes baseline -> host must stay 0 (no VPS uptime spike!), while Lucid units count immediately
  await node1.pollSystem()
  let snap = node1.snapshot()
  assert.equal(snap.host.rx, 0)
  assert.equal(snap.host.tx, 0)
  assert.equal(snap.categories.media.rx, 1400)
  assert.equal(snap.categories.media.tx, 2600)

  // Real traffic accumulates
  nic = { rx: 500_010_000, tx: 900_020_000 }
  unitCounters['lucid-livekit.service'] = { rx: 3500, tx: 6500 }
  node1.record('relay', 2000, 3000)
  node1.record('updates', 0, 12000)
  await node1.pollSystem()
  node1.stop() // flushes atomically to stateFile

  assert.equal(existsSync(stateFile), true)

  // Core ingests Node #1 snapshot
  db = new DatabaseSync(dbPath)
  coreTr = createCoreTraffic({ db, readNic: () => null, readUnits: async () => ({}) })
  coreTr.ingestRemote('node', 1, node1.snapshot())

  let rep = coreTr.report({ range: 'all' })
  let n1 = rep.servers.find((s) => s.key === 'node:1')
  assert.equal(n1.lifetime.mediaRx, 3900)
  assert.equal(n1.lifetime.mediaTx, 7100)
  assert.equal(n1.lifetime.relayRx, 2000)
  assert.equal(n1.lifetime.relayTx, 3000)
  assert.equal(n1.lifetime.updatesTx, 12000)
  assert.equal(n1.lifetime.hostRx, 10000)
  assert.equal(n1.lifetime.hostTx, 20000)

  // Simulate full VPS REBOOT on Node #1: kernel NIC and systemd units wrap back to low numbers,
  // while persisted stateFile survives on disk!
  nic = { rx: 4000, tx: 7000 }
  unitCounters = {
    'lucid-livekit.service': { rx: 800, tx: 1200 },
    'lucid-turn.service': { rx: 200, tx: 300 },
  }
  node2 = createNodeTraffic({
    stateFile,
    readNic: () => ({ ...nic }),
    readUnits: async () => structuredClone(unitCounters),
  })
  node2.record('relay', 500, 600)
  await node2.pollSystem()
  node2.stop()

  // Feed same snapshot twice to Core -> idempotent (zero double count!)
  coreTr.ingestRemote('node', 1, node2.snapshot())
  coreTr.ingestRemote('node', 1, node2.snapshot())

  rep = coreTr.report({ range: 'all' })
  n1 = rep.servers.find((s) => s.key === 'node:1')
  assert.equal(n1.lifetime.mediaRx, 3900 + 1000)
  assert.equal(n1.lifetime.mediaTx, 7100 + 1500)
  assert.equal(n1.lifetime.relayRx, 2500)
  assert.equal(n1.lifetime.relayTx, 3600)
  assert.equal(n1.lifetime.hostRx, 14000)
  assert.equal(n1.lifetime.hostTx, 27000)

  // Now simulate CATASTROPHIC STATE FILE WIPE on Node #1!
  unlinkSync(stateFile)
  nic = { rx: 999999, tx: 888888 }
  unitCounters = {
    'lucid-livekit.service': { rx: 300, tx: 400 },
    'lucid-turn.service': { rx: 0, tx: 0 },
  }
  node3 = createNodeTraffic({
    stateFile,
    readNic: () => ({ ...nic }),
    readUnits: async () => structuredClone(unitCounters),
  })
  node3.record('relay', 150, 250)
  await node3.pollSystem()
  nic = { rx: 1000999, tx: 889888 } // +1000 rx, +1000 tx post-wipe
  await node3.pollSystem()
  node3.stop()

  // Core's monotonicDelta detects wrap-around and ADDS new post-wipe traffic without losing history!
  coreTr.ingestRemote('node', 1, node3.snapshot())
  rep = coreTr.report({ range: 'all' })
  n1 = rep.servers.find((s) => s.key === 'node:1')
  assert.equal(n1.lifetime.mediaRx, 4900 + 300)
  assert.equal(n1.lifetime.mediaTx, 8600 + 400)
  assert.equal(n1.lifetime.relayRx, 2500 + 150)
  assert.equal(n1.lifetime.relayTx, 3600 + 250)
  assert.equal(n1.lifetime.hostRx, 14000 + 1000)
  assert.equal(n1.lifetime.hostTx, 27000 + 1000)

  // Raw non-persistent host snapshot (hostPersistent omitted/false) uses treatFirstAsZero: true
  coreTr.ingestRemote('node', 2, {
    categories: { relay: { rx: 100, tx: 200 } },
    host: { rx: 777_000_000, tx: 888_000_000 },
  })
  coreTr.ingestRemote('node', 2, {
    categories: { relay: { rx: 150, tx: 250 } },
    host: { rx: 777_001_500, tx: 888_002_500 },
  })
  const n2 = coreTr.report({ range: 'all' }).servers.find((s) => s.key === 'node:2')
  assert.equal(n2.lifetime.relayRx, 150)
  assert.equal(n2.lifetime.relayTx, 250)
  assert.equal(n2.lifetime.hostRx, 1500)
  assert.equal(n2.lifetime.hostTx, 2500)
})

test('Core IPAccounting mock for drift-media.service survives service restart and reset preserves cursors without replay', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-traffic-ipa-'))
  const dbPath = join(dir, 'core.sqlite')
  let db, coreTr
  t.after(() => {
    coreTr?.stop()
    try {
      db?.close()
    } catch {}
    rmSync(dir, { recursive: true, force: true })
  })

  let driftMedia = { rx: 10000, tx: 25000 }
  let hostNic = { rx: 1_000_000, tx: 2_000_000 }
  db = new DatabaseSync(dbPath)
  coreTr = createCoreTraffic({
    db,
    units: ['drift-media.service'],
    readUnits: async () => ({ 'drift-media.service': { ...driftMedia } }),
    readNic: () => ({ ...hostNic }),
  })

  // Poll 1: drift-media counts immediately; host NIC establishes baseline (0)
  await coreTr.pollSystem()
  let self = coreTr.snapshotSelf()
  assert.equal(self.categories.media.rx, 10000)
  assert.equal(self.categories.media.tx, 25000)
  assert.equal(self.host.rx, 0)
  assert.equal(self.host.tx, 0)

  // Poll 2: normal increments
  driftMedia = { rx: 14000, tx: 31000 }
  hostNic = { rx: 1_015_000, tx: 2_035_000 }
  await coreTr.pollSystem()
  self = coreTr.snapshotSelf()
  assert.equal(self.categories.media.rx, 14000)
  assert.equal(self.categories.media.tx, 31000)
  assert.equal(self.host.rx, 15000)
  assert.equal(self.host.tx, 35000)

  // Poll 3: simulated `systemctl restart drift-media.service` -> IPAccounting resets to low counters
  driftMedia = { rx: 2500, tx: 5000 }
  await coreTr.pollSystem()
  self = coreTr.snapshotSelf()
  assert.equal(self.categories.media.rx, 16500)
  assert.equal(self.categories.media.tx, 36000)

  // Reset core:0 -> counters zeroed, cursors preserved so existing counters do NOT replay!
  coreTr.reset({ kind: 'core', id: 0 })
  await coreTr.pollSystem() // same driftMedia & hostNic values
  self = coreTr.snapshotSelf()
  assert.equal(self.categories.media.rx, 0)
  assert.equal(self.categories.media.tx, 0)
  assert.equal(self.host.rx, 0)
  assert.equal(self.host.tx, 0)

  // Poll 4: new bytes after reset count accurately
  driftMedia = { rx: 3200, tx: 5900 }
  hostNic = { rx: 1_016_000, tx: 2_037_000 }
  await coreTr.pollSystem()
  self = coreTr.snapshotSelf()
  assert.equal(self.categories.media.rx, 700)
  assert.equal(self.categories.media.tx, 900)
  assert.equal(self.host.rx, 1000)
  assert.equal(self.host.tx, 2000)
})

test('Full HTTPS integration: files, chat, WS, updates, media signaling, multi-server ingest, restart persistence, /health privacy & trafficReset', { timeout: 30000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-traffic-https-'))
  const servers = []
  t.after(async () => {
    for (const s of servers.reverse()) await closeServer(s)
    rmSync(dir, { recursive: true, force: true })
  })

  const primaryTls = makeCert(dir, 'primary', '127.0.0.1')
  const secTls = makeCert(dir, 'secondary', '127.0.0.2')
  const nodePort = await freePort('127.0.0.1', 22200)
  const nodeTls = makeCert(dir, 'node', '127.0.0.1', `URI:https://127.0.0.1:${nodePort}`)

  // Mock LiveKit upstream supporting HTTP /rtc/validate AND WS /rtc signaling echo!
  const lkWss = new WebSocketServer({ noServer: true })
  lkWss.on('connection', (ws) => {
    ws.on('message', (msg) => ws.send(Buffer.concat([Buffer.from('echo:'), Buffer.from(msg)])))
  })
  const lkUpstream = createHttp((req, res) => res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok-validate'))
  lkUpstream.on('upgrade', (req, socket, head) => {
    lkWss.handleUpgrade(req, socket, head, (ws) => lkWss.emit('connection', ws))
  })
  lkUpstream.listen(0, '127.0.0.1')
  await once(lkUpstream, 'listening')
  servers.push(lkUpstream)
  const lkPort = lkUpstream.address().port

  const updatesPrimary = join(dir, 'updates-primary')
  const updatesSec = join(dir, 'updates-sec')
  const updatesNode = join(dir, 'updates-node')
  mkdirSync(updatesPrimary)
  mkdirSync(updatesSec)
  mkdirSync(updatesNode)

  const manifestJson = JSON.stringify({
    version: '1.0.40',
    sha256: 'a'.repeat(64),
    size: 16384,
    signature: 'test',
  })
  const installerBuf = Buffer.alloc(16384, 0x5a)
  writeFileSync(join(updatesPrimary, 'latest.json'), manifestJson)
  writeFileSync(join(updatesPrimary, 'Driftcall-Setup-1.0.40.exe'), installerBuf)
  writeFileSync(join(updatesNode, 'latest.json'), manifestJson)

  const dbPath = join(dir, 'primary.sqlite')
  const invite = randomBytes(16).toString('hex')
  const lkKey = randomBytes(16).toString('hex')
  const lkSecret = randomBytes(32).toString('hex')
  const nodeLk = 'DC' + randomBytes(10).toString('hex')
  const nodeSecret = randomBytes(32).toString('hex')

  // Start Secondary Core
  const secApp = start({
    HOST: '127.0.0.2',
    CORE_HOST: '127.0.0.2',
    PORT: 0,
    DB: join(dir, 'secondary.sqlite'),
    UPDATES: updatesSec,
    TLS_CERT: secTls.certPath,
    TLS_KEY: secTls.keyPath,
    INVITE: randomBytes(16).toString('hex'),
    LK_KEY: randomBytes(16).toString('hex'),
    LK_SECRET: randomBytes(32).toString('hex'),
    LK_PORT: lkPort,
  })
  await once(secApp, 'listening')
  servers.push(secApp)
  const secPort = secApp.address().port

  // Start Primary Core
  const startPrimary = () =>
    start({
      HOST: '127.0.0.1',
      CORE_HOST: '127.0.0.1',
      PORT: 0,
      DB: dbPath,
      UPDATES: updatesPrimary,
      TLS_CERT: primaryTls.certPath,
      TLS_KEY: primaryTls.keyPath,
      INVITE: invite,
      LK_KEY: lkKey,
      LK_SECRET: lkSecret,
      LK_PORT: lkPort,
    })

  const primaryApp = startPrimary()
  await once(primaryApp, 'listening')
  servers.push(primaryApp)
  const primaryPort = primaryApp.address().port

  const api = async (action, body, token, expectedStatus = 200) => {
    const res = await httpsFetch('127.0.0.1', primaryPort, primaryTls.cert, '/api/' + action, {
      method: 'POST',
      token,
      body,
    })
    assert.equal(res.status, expectedStatus, `${action}: ${res.text}`)
    return JSON.parse(res.text)
  }

  // Register Owner and Alice
  const ownerPass = 'OwnerPass123!'
  const alicePass = 'AlicePass123!'
  const ownerReg = await api('register', { username: 'owner', password: ownerPass, invite })
  const ownerToken = ownerReg.token
  const adminLogin = await api('adminLogin', { username: 'owner', password: ownerPass })
  const adminToken = adminLogin.token
  const aliceReg = await api('register', { username: 'alice', password: alicePass, invite })
  const aliceToken = aliceReg.token

  const state = await api('state', {}, ownerToken)
  const textChanId = state.servers[0].channels.find((c) => c.type === 'text').id
  const voiceChanId = state.servers[0].channels.find((c) => c.type === 'voice').id
  const aliceId = state.users.find((u) => u.username === 'alice').id

  // Assign Alice 'vip' role so we can verify roleId in traffic report AND largeFiles entitlement!
  await api('admin', { op: 'userRole', userId: aliceId, roleId: 'vip' }, adminToken)

  // Register Secondary Core + Media Node on Primary Core
  await api(
    'admin',
    {
      op: 'coreAdd',
      name: 'EU Standby',
      host: '127.0.0.2',
      port: secPort,
      cert: secTls.cert,
    },
    adminToken,
  )
  await api(
    'admin',
    {
      op: 'nodeAdd',
      name: 'Edge Node',
      host: '127.0.0.1',
      lk: nodeLk,
      secret: nodeSecret,
      cert: nodeTls.cert,
    },
    adminToken,
  )

  const nodeServer = startNode({
    HOST: '127.0.0.1',
    PORT: nodePort,
    CORE: '127.0.0.1:' + primaryPort,
    CORE_CERT: primaryTls.certPath,
    CORE_RETRY_MS: 80,
    TLS_CERT: nodeTls.certPath,
    TLS_KEY: nodeTls.keyPath,
    UPDATES: updatesNode,
    LK_PORT: lkPort,
    LK_KEY: nodeLk,
    LK_SECRET: nodeSecret,
  })
  await once(nodeServer, 'listening')
  servers.push(nodeServer)

  // Wait for node to register online AND have relay acknowledged
  let nodeId = 0
  for (let i = 0; i < 40; i++) {
    const d = await api('admin', { op: 'dashboard' }, adminToken)
    const found = d.nodes.find((n) => n.id > 0 && n.online)
    if (found) {
      const nh = JSON.parse((await httpsFetch('127.0.0.1', nodePort, nodeTls.cert, '/health')).text)
      if (nh.relay === true) {
        nodeId = found.id
        break
      }
    }
    await new Promise((r) => setTimeout(r, 50))
  }
  assert.ok(nodeId > 0, 'Media node should connect online with relay enabled')

  // Generate traffic on Secondary Core + Media Node (including /updates, /health, and /relay!)
  const secHealth = await httpsFetch('127.0.0.2', secPort, secTls.cert, '/health')
  assert.equal(secHealth.status, 200)
  const nodeManifestRes = await httpsFetch('127.0.0.1', nodePort, nodeTls.cert, '/updates/latest.json')
  assert.equal(nodeManifestRes.status, 200)
  const nodeHealthRes = await httpsFetch('127.0.0.1', nodePort, nodeTls.cert, '/health')
  assert.equal(nodeHealthRes.status, 200)

  // Tunnel an HTTPS request through the Media Node /relay upgrade to exercise edgeTransport onTraffic!
  await new Promise((resolve, reject) => {
    const req = httpsRequest({
      hostname: '127.0.0.1',
      port: nodePort,
      path: '/relay',
      method: 'GET',
      ca: nodeTls.cert,
      agent: false,
      headers: { Connection: 'Upgrade', Upgrade: 'lucid-tls' },
    })
    req.on('error', reject)
    req.on('upgrade', (res, socket) => {
      const innerReq = httpRequest(
        {
          createConnection: () => tlsConnect({ socket, host: '127.0.0.1', ca: primaryTls.cert }),
          host: '127.0.0.1',
          path: '/health',
          method: 'GET',
        },
        (innerRes) => {
          assert.equal(innerRes.statusCode, 200)
          innerRes.resume()
          innerRes.once('end', () => {
            socket.destroy()
            resolve()
          })
        },
      )
      innerReq.on('error', (err) => {
        socket.destroy()
        reject(err)
      })
      innerReq.end()
    })
    req.end()
  })

  // Restart Media Node so it flushes traffic-state.json, reloads it, and immediately reports over /node WS!
  const nodeStatePath = join(updatesNode, '..', 'traffic-state.json')
  await closeServer(nodeServer)
  assert.equal(existsSync(nodeStatePath), true, 'Media node must persist traffic-state.json on stop')
  const savedNodeState = JSON.parse(readFileSync(nodeStatePath, 'utf8'))
  assert.ok(savedNodeState.categories.updates.tx >= Buffer.byteLength(manifestJson))
  assert.ok(savedNodeState.categories.chat.tx > 0)
  assert.ok(savedNodeState.categories.relay.rx > 0 && savedNodeState.categories.relay.tx > 0)

  const nodeServer2 = startNode({
    HOST: '127.0.0.1',
    PORT: nodePort,
    CORE: '127.0.0.1:' + primaryPort,
    CORE_CERT: primaryTls.certPath,
    CORE_RETRY_MS: 80,
    TLS_CERT: nodeTls.certPath,
    TLS_KEY: nodeTls.keyPath,
    UPDATES: updatesNode,
    LK_PORT: lkPort,
    LK_KEY: nodeLk,
    LK_SECRET: nodeSecret,
  })
  await once(nodeServer2, 'listening')
  servers.push(nodeServer2)
  for (let i = 0; i < 40; i++) {
    const trCheck = await api('admin', { op: 'traffic', range: 'all' }, adminToken)
    const ns = trCheck.servers.find((s) => s.key === `node:${nodeId}`)
    if (ns && ns.lifetime.relayRx > 0) break
    await new Promise((r) => setTimeout(r, 50))
  }

  // Trigger probeCores so Primary Core ingests Secondary Core's /health traffic
  await api('admin', { op: 'probeCores' }, adminToken)

  // 1. Chat API + WebSocket traffic by Alice
  await api('send', { channelId: textChanId, text: 'Hello traffic engine!' }, aliceToken)
  const ws = new WebSocket(`wss://127.0.0.1:${primaryPort}/ws`, { ca: primaryTls.cert })
  await once(ws, 'open')
  const readyP = once(ws, 'message')
  ws.send(JSON.stringify({ type: 'auth', token: aliceToken }))
  await readyP
  ws.send(JSON.stringify({ type: 'typing', channelId: textChanId }))
  await new Promise((r) => setTimeout(r, 40))
  ws.close()
  await once(ws, 'close')

  // 2. Large file upload (>8 MiB) & download by Alice
  const largeSize = 8 * 1024 * 1024 + 4096
  const largeBuf = Buffer.alloc(largeSize, 0x33)
  const uploadMeta = Buffer.from(
    JSON.stringify({ channelId: textChanId, name: 'big.bin', text: 'here is a big file' }),
  ).toString('base64')
  const uploadRes = await httpsFetch('127.0.0.1', primaryPort, primaryTls.cert, '/api/upload', {
    method: 'POST',
    token: aliceToken,
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(largeSize),
      'X-Drift-Meta': uploadMeta,
    },
    body: largeBuf,
  })
  assert.equal(uploadRes.status, 200, uploadRes.text)
  const largeMsgId = JSON.parse(uploadRes.text).message.id

  const dlRes = await httpsFetch('127.0.0.1', primaryPort, primaryTls.cert, '/api/download', {
    method: 'POST',
    token: aliceToken,
    body: { messageId: largeMsgId },
  })
  assert.equal(dlRes.status, 200)
  assert.equal(dlRes.body.length, largeSize)

  // 3. Small file attachment upload & download by Owner
  const smallData = Buffer.from('small-attachment-payload-1234567890').toString('base64')
  const smallSend = await api(
    'send',
    { channelId: textChanId, text: '', file: { name: 'note.txt', data: smallData } },
    ownerToken,
  )
  await api('file', { messageId: smallSend.message.id }, ownerToken)

  // 4. Updates download (latest.json + installer)
  const updManifest = await httpsFetch('127.0.0.1', primaryPort, primaryTls.cert, '/updates/latest.json')
  assert.equal(updManifest.status, 200)
  const updBin = await httpsFetch('127.0.0.1', primaryPort, primaryTls.cert, '/updates/Driftcall-Setup-1.0.40.exe')
  assert.equal(updBin.status, 200)
  assert.equal(updBin.body.length, installerBuf.length)

  // 5. Media signaling (/rtc/validate + /rtc WS) by Alice
  const valRes = await httpsFetch('127.0.0.1', primaryPort, primaryTls.cert, '/rtc/validate')
  assert.equal(valRes.status, 200)
  const voiceJoin = await api('voice', { encrypted: true, channelId: voiceChanId }, aliceToken)
  const rtcWs = new WebSocket(
    `wss://127.0.0.1:${primaryPort}/rtc?access_token=${encodeURIComponent(voiceJoin.token)}`,
    { ca: primaryTls.cert },
  )
  await once(rtcWs, 'open')
  const echoP = once(rtcWs, 'message')
  rtcWs.send('signal-payload-from-alice')
  const [echoMsg] = await echoP
  assert.equal(echoMsg.toString(), 'echo:signal-payload-from-alice')
  rtcWs.close()
  await once(rtcWs, 'close')

  // Verify GET /health exposes aggregate traffic with ZERO PII / usernames!
  const healthRes = await httpsFetch('127.0.0.1', primaryPort, primaryTls.cert, '/health')
  assert.equal(healthRes.status, 200)
  assert.ok(!healthRes.text.includes('alice'), '/health must never leak usernames')
  assert.ok(!healthRes.text.includes('owner'), '/health must never leak usernames')
  const health = JSON.parse(healthRes.text)
  assert.equal(health.traffic.persistent, true)
  assert.equal(health.traffic.hostPersistent, true)
  assert.ok(health.traffic.categories.files.rx >= largeSize)
  assert.ok(health.traffic.categories.files.tx >= largeSize)
  assert.ok(health.traffic.categories.updates.tx >= Buffer.byteLength(manifestJson) + installerBuf.length)
  assert.ok(health.traffic.categories.chat.rx > 0 && health.traffic.categories.chat.tx > 0)
  assert.ok(health.traffic.categories.media.rx > 0 && health.traffic.categories.media.tx > 0)

  // Verify dashboard includes trafficSummary
  const dash = await api('admin', { op: 'dashboard' }, adminToken)
  assert.ok(dash.trafficSummary)
  assert.ok(dash.trafficSummary.today.total > largeSize * 2)
  assert.ok(dash.trafficSummary.lifetime.total >= dash.trafficSummary.today.total)

  // Verify op: 'traffic' for 'today' and 'all'
  const repToday = await api('admin', { op: 'traffic', range: 'today' }, adminToken)
  assert.equal(repToday.range, 'today')
  assert.equal(repToday.daily.length, 1)
  assert.ok(repToday.daily[0].byServer['core:0'].files >= largeSize * 2)
  assert.ok(repToday.totals.updatesTx >= Buffer.byteLength(manifestJson) + installerBuf.length)

  const repAll = await api('admin', { op: 'traffic', range: 'all' }, adminToken)
  assert.equal(repAll.range, 'all')
  assert.equal(repAll.daily.length, 30)
  const core0 = repAll.servers.find((s) => s.key === 'core:0')
  assert.ok(core0 && core0.primary === true)
  assert.ok(core0.lifetime.filesRx >= largeSize)
  assert.ok(core0.lifetime.filesTx >= largeSize)
  assert.ok(core0.lifetime.updatesTx >= Buffer.byteLength(manifestJson) + installerBuf.length)
  assert.ok(core0.lifetime.mediaRx > 0 && core0.lifetime.mediaTx > 0)

  // Secondary Core was probed & ingested
  const secSrv = repAll.servers.find((s) => s.kind === 'core' && s.id > 0)
  assert.ok(secSrv, 'Secondary core should appear in traffic report')
  assert.ok(secSrv.lifetime.chatTx > 0, 'Secondary core /health traffic should be ingested')

  // Media Node reported persisted traffic (updates, chat, relay) over /node WS
  const nodeSrv = repAll.servers.find((s) => s.key === `node:${nodeId}`)
  assert.ok(nodeSrv, 'Media node should appear in traffic report')
  assert.ok(nodeSrv.lifetime.updatesTx >= Buffer.byteLength(manifestJson))
  assert.ok(nodeSrv.lifetime.chatTx > 0)
  assert.ok(nodeSrv.lifetime.relayRx > 0 && nodeSrv.lifetime.relayTx > 0)

  // Per-user attribution
  const aliceTraffic = repAll.users.find((u) => u.username === 'alice')
  assert.ok(aliceTraffic)
  assert.equal(aliceTraffic.roleId, 'vip')
  assert.ok(aliceTraffic.filesRx >= largeSize)
  assert.ok(aliceTraffic.filesTx >= largeSize)
  assert.ok(aliceTraffic.chatRx > 0 && aliceTraffic.chatTx > 0)
  assert.ok(aliceTraffic.mediaRx > 0 && aliceTraffic.mediaTx > 0)

  const totalBeforeRestart = core0.lifetime.total

  // 6. FULL RESTART of Primary Core -> verify 100% persistence!
  await closeServer(nodeServer2)
  await closeServer(primaryApp)

  const primaryRestarted = startPrimary()
  await once(primaryRestarted, 'listening')
  servers.push(primaryRestarted)
  const restartedPort = primaryRestarted.address().port

  const api2 = async (action, body, token) => {
    const res = await httpsFetch('127.0.0.1', restartedPort, primaryTls.cert, '/api/' + action, {
      method: 'POST',
      token,
      body,
    })
    assert.equal(res.status, 200, `${action}: ${res.text}`)
    return JSON.parse(res.text)
  }

  const repAfterRestart = await api2('admin', { op: 'traffic', range: 'all' }, adminToken)
  const core0After = repAfterRestart.servers.find((s) => s.key === 'core:0')
  assert.ok(
    core0After.lifetime.total >= totalBeforeRestart,
    `Expected persisted traffic >= ${totalBeforeRestart}, got ${core0After.lifetime.total}`,
  )
  const aliceAfter = repAfterRestart.users.find((u) => u.username === 'alice')
  assert.ok(aliceAfter.filesRx >= largeSize)
  assert.ok(aliceAfter.filesTx >= largeSize)

  // 7. Scoped reset & full reset via op: 'trafficReset'
  // Missing id on scoped reset returns 400
  const badReset = await httpsFetch('127.0.0.1', restartedPort, primaryTls.cert, '/api/admin', {
    method: 'POST',
    token: adminToken,
    body: { op: 'trafficReset', kind: 'core' },
  })
  assert.equal(badReset.status, 400)

  // Reset only the media node -> core:0 and users remain intact!
  const nodeResetRep = await api2('admin', { op: 'trafficReset', kind: 'node', id: nodeId }, adminToken)
  assert.equal(nodeResetRep.servers.find((s) => s.key === `node:${nodeId}`).lifetime.total, 0)
  assert.ok(nodeResetRep.servers.find((s) => s.key === 'core:0').lifetime.total >= totalBeforeRestart)
  assert.ok(nodeResetRep.users.find((u) => u.username === 'alice').filesRx >= largeSize)

  // Full reset -> everything zeroed
  const resetRep = await api2('admin', { op: 'trafficReset', kind: 'all' }, adminToken)
  assert.equal(resetRep.totals.total, 0)
  assert.equal(resetRep.users.length, 0)
  assert.equal(resetRep.servers.find((s) => s.key === 'core:0').lifetime.total, 0)
  assert.ok(resetRep.servers.find((s) => s.key === 'core:0').resetAt > 0)

  // Verify admin_log recorded trafficReset
  const dashAfterReset = await api2('admin', { op: 'dashboard' }, adminToken)
  assert.ok(dashAfterReset.log.some((entry) => entry.operation === 'trafficReset'))
})
