import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  X509Certificate,
} from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer as createHttp } from 'node:http'
import { createServer as createHttps, request as httpsRequest } from 'node:https'
import { createServer as createNet } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { CORE_FILES, coreBundleHash, coreVersion } from './version.mjs'
import {
  createUpdateSync,
  DEFAULT_RELEASE_PUBLIC_KEY,
  resolveReleasePublicKey,
  verifySignedManifest,
} from './updateSync.mjs'
import { serveUpdate, start } from './index.mjs'
import { startNode } from './node.mjs'
import transport from '../desktop/transport.cjs'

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

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

function signWinManifest(version, bytes, privateKey, admin = false) {
  const hash = sha256(bytes)
  const size = bytes.length
  const signature = sign(
    null,
    Buffer.from([...(admin ? ['lucid-admin'] : []), version, hash, size].join('\n')),
    privateKey,
  ).toString('base64')
  return JSON.stringify({ version, sha256: hash, size, signature })
}

function signLinuxManifest(version, entries, privateKey) {
  const items = entries.map(({ file, bytes }) => {
    const hash = sha256(bytes)
    const size = bytes.length
    const signature = sign(
      null,
      Buffer.from(['lucid-linux-v1', file, size, hash].join('\n')),
      privateKey,
    ).toString('base64')
    return { file, size, sha256: hash, signature }
  })
  return JSON.stringify({ version, items })
}

function httpsFetch(host, port, ca, path, { method = 'GET', headers = {}, body, token } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined
    const req = httpsRequest(
      {
        hostname: host,
        port,
        path,
        method,
        ca,
        agent: false,
        headers: {
          ...(payload !== undefined ? { 'Content-Type': 'application/json' } : {}),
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
async function freeNodePort(host = '127.0.0.1', startPort = 21100) {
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
  throw Error('No free media node port available')
}

test('server/version.mjs lists every server module sorted and hashes CRLF identically to LF', (t) => {
  assert.deepEqual(CORE_FILES, [...CORE_FILES].sort())
  const expectedPkgVersion = JSON.parse(readFileSync(join(import.meta.dirname, 'package.json'), 'utf8')).version
  assert.equal(coreVersion(), expectedPkgVersion)

  const actualServerModules = readdirSync(import.meta.dirname)
    .filter((f) => /\.m[jt]s$/.test(f) && !/\.(test|d)\.m[jt]s$/.test(f))
    .sort()
  assert.deepEqual(CORE_FILES, actualServerModules)

  const dirLf = mkdtempSync(join(tmpdir(), 'lucid-ver-lf-'))
  const dirCrlf = mkdtempSync(join(tmpdir(), 'lucid-ver-crlf-'))
  t.after(() => {
    rmSync(dirLf, { recursive: true, force: true })
    rmSync(dirCrlf, { recursive: true, force: true })
  })
  writeFileSync(join(dirLf, 'package.json'), JSON.stringify({ version: '1.0.40' }))
  writeFileSync(join(dirCrlf, 'package.json'), JSON.stringify({ version: '1.0.40' }))
  for (const file of CORE_FILES) {
    const content = `// ${file}\nexport const v = 1\n`
    writeFileSync(join(dirLf, file), content, 'utf8')
    writeFileSync(join(dirCrlf, file), content.replace(/\n/g, '\r\n'), 'utf8')
  }
  const hashLf = coreBundleHash(dirLf)
  const hashCrlf = coreBundleHash(dirCrlf)
  assert.match(hashLf, /^[a-f0-9]{64}$/)
  assert.equal(hashLf, hashCrlf)
  assert.equal(coreVersion(dirLf), '1.0.40')

  // Modifying any single file changes the deterministic digest.
  writeFileSync(join(dirLf, 'fleet.mjs'), '// modified\n', 'utf8')
  assert.notEqual(coreBundleHash(dirLf), hashCrlf)
})

test('server/updateSync.mjs embeds desktop/host.json release key by default', () => {
  const hostJson = JSON.parse(readFileSync(new URL('../desktop/host.json', import.meta.url), 'utf8'))
  assert.equal(DEFAULT_RELEASE_PUBLIC_KEY.trim(), hostJson.publicKey.trim())
  assert.equal(resolveReleasePublicKey({}).trim(), hostJson.publicKey.trim())
  assert.equal(resolveReleasePublicKey({ RELEASE_PUBLIC_KEY: '' }).trim(), hostJson.publicKey.trim())
})

test('server/updateSync.mjs verifies Ed25519 manifests, rejects tampered/unsigned data, supports pull-through Range 206, deduplication, Pasargad syncHost and offline fallback', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-sync-'))
  const servers = []
  let syncer, wrongPinSync, pullSync
  t.after(async () => {
    syncer?.stop()
    wrongPinSync?.stop()
    pullSync?.stop()
    for (const s of servers) await closeServer(s)
    rmSync(dir, { recursive: true, force: true })
  })
  const originDir = join(dir, 'origin')
  const mirrorDir = join(dir, 'mirror')
  const pullDir = join(dir, 'pull')
  mkdirSync(originDir)
  mkdirSync(mirrorDir)
  mkdirSync(pullDir)

  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()

  // Upstream cert ONLY has public IP 203.0.113.77 in SAN (NOT 127.0.0.1) to prove Pasargad syncHost pin check!
  const upstreamTls = makeCert(dir, 'upstream', '203.0.113.77')
  const wrongTls = makeCert(dir, 'wrong', '203.0.113.77')

  // The update names the full installer. Put the name across two reads of the file.
  const winFull = Buffer.alloc(4096, 0x42)
  const fullSize = Buffer.alloc(4)
  fullSize.writeInt32LE(winFull.length)
  const winSetup = Buffer.concat([
    Buffer.alloc(1024 * 1024 - 5, 0x41),
    Buffer.from('lucid-delta-v2\n'),
    createHash('sha256').update(winFull).digest(),
    fullSize,
    Buffer.alloc(65536, 0x41),
  ])
  const adminSetup = Buffer.alloc(32768, 0x43)
  const linuxAppImage = Buffer.alloc(16384, 0x44)
  const linuxDeb = Buffer.alloc(12288, 0x45)

  let tamperMode = ''
  const upstreamHits = new Map()
  let assetDelayMs = 0

  writeFileSync(join(originDir, 'Driftcall-Setup-1.0.40.exe'), winSetup)
  writeFileSync(join(originDir, 'Driftcall-Full-1.0.40.exe'), winFull)
  writeFileSync(join(originDir, 'LucidAdmin-Setup-1.0.40.exe'), adminSetup)
  writeFileSync(join(originDir, 'Lucid-1.0.40-linux-x86_64.AppImage'), linuxAppImage)
  writeFileSync(join(originDir, 'Lucid-1.0.40-linux-amd64.deb'), linuxDeb)

  const validLatest = signWinManifest('1.0.40', winSetup, privateKey, false)
  const validAdmin = signWinManifest('1.0.40', adminSetup, privateKey, true)
  const validLinux = signLinuxManifest(
    '1.0.40',
    [
      { file: 'Lucid-1.0.40-linux-x86_64.AppImage', bytes: linuxAppImage },
      { file: 'Lucid-1.0.40-linux-amd64.deb', bytes: linuxDeb },
    ],
    privateKey,
  )

  const upstreamServer = createHttps({ key: upstreamTls.key, cert: upstreamTls.cert }, async (req, res) => {
    const file = req.url.replace(/^\/updates\//, '')
    upstreamHits.set(file, (upstreamHits.get(file) || 0) + 1)
    if (file === 'latest.json') {
      if (tamperMode === 'unsigned') {
        const parsed = JSON.parse(validLatest)
        delete parsed.signature
        return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(parsed))
      }
      if (tamperMode === 'tampered') {
        const parsed = JSON.parse(validLatest)
        parsed.version = '9.9.9'
        return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(parsed))
      }
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(validLatest)
    }
    if (file === 'admin-latest.json') {
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(validAdmin)
    }
    if (file === 'linux-latest.json') {
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(validLinux)
    }
    if (assetDelayMs > 0) await new Promise((r) => setTimeout(r, assetDelayMs))
    try {
      await serveUpdate(req, res, originDir, file)
    } catch {
      if (!res.headersSent) res.writeHead(404).end()
    }
  })
  upstreamServer.listen(0, '127.0.0.1')
  await once(upstreamServer, 'listening')
  servers.push(upstreamServer)
  const upstreamPort = upstreamServer.address().port

  // 1. Tampered and unsigned manifests are rejected without writing to disk.
  const pasargadOrigin = {
    host: '203.0.113.77',
    port: 443,
    syncHost: '127.0.0.1',
    syncPort: upstreamPort,
    cert: upstreamTls.cert,
    pin: upstreamTls.pin,
    self: false,
  }
  syncer = createUpdateSync({
    folder: mirrorDir,
    releasePublicKey: publicKeyPem,
    getOrigin: () => pasargadOrigin,
    serveDisk: serveUpdate,
    intervalMs: 60000,
    manifestTtlMs: 60000,
  })

  tamperMode = 'unsigned'
  const unsignedRes = await syncer.syncNow(true)
  assert.equal(unsignedRes.ok, false)
  assert.match(unsignedRes.error, /Missing signature/)
  assert.equal(existsSync(join(mirrorDir, 'latest.json')), false)

  tamperMode = 'tampered'
  const tamperedRes = await syncer.syncNow(true)
  assert.equal(tamperedRes.ok, false)
  assert.match(tamperedRes.error, /Invalid release signature/)
  assert.equal(existsSync(join(mirrorDir, 'latest.json')), false)

  // 2. Wrong certificate pin over Pasargad syncHost is strictly rejected!
  wrongPinSync = createUpdateSync({
    folder: join(dir, 'wrong-pin'),
    releasePublicKey: publicKeyPem,
    getOrigin: () => ({
      ...pasargadOrigin,
      pin: wrongTls.pin,
    }),
    serveDisk: serveUpdate,
  })
  tamperMode = ''
  const wrongPinRes = await wrongPinSync.syncNow(true)
  assert.equal(wrongPinRes.ok, false)
  assert.match(wrongPinRes.error, /pin mismatch/i)

  // 3. Valid sync over Pasargad syncHost (127.0.0.1 != SAN 203.0.113.77, pinned by SHA-256) succeeds for all 3 channels!
  const okRes = await syncer.syncNow(true)
  assert.equal(okRes.ok, true, okRes.error)
  assert.equal(syncer.status().syncedVersion, '1.0.40')
  assert.equal(syncer.status().adminVersion, '1.0.40')
  assert.equal(syncer.status().linuxVersion, '1.0.40')
  assert.deepEqual(readFileSync(join(mirrorDir, 'Driftcall-Setup-1.0.40.exe')), winSetup)
  assert.deepEqual(readFileSync(join(mirrorDir, 'Driftcall-Full-1.0.40.exe')), winFull)
  assert.deepEqual(readFileSync(join(mirrorDir, 'LucidAdmin-Setup-1.0.40.exe')), adminSetup)
  assert.deepEqual(readFileSync(join(mirrorDir, 'Lucid-1.0.40-linux-x86_64.AppImage')), linuxAppImage)
  assert.deepEqual(readFileSync(join(mirrorDir, 'Lucid-1.0.40-linux-amd64.deb')), linuxDeb)

  // Verify verifySignedManifest directly rejects wrong key.
  const otherKey = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString()
  assert.throws(() => verifySignedManifest('latest.json', validLatest, otherKey), /Invalid release signature/)

  // 4. Pull-through cache on missing binary + Range 206 + concurrent deduplication + path traversal protection!
  pullSync = createUpdateSync({
    folder: pullDir,
    releasePublicKey: publicKeyPem,
    getOrigin: () => pasargadOrigin,
    serveDisk: serveUpdate,
    manifestTtlMs: 0,
  })

  const bridgeTls = makeCert(dir, 'bridge', '127.0.0.1')
  const bridgeServer = createHttps({ key: bridgeTls.key, cert: bridgeTls.cert }, async (req, res) => {
    const rawName = decodeURIComponent(req.url.replace(/^\/updates\//, ''))
    try {
      await pullSync.serve(req, res, rawName)
    } catch (err) {
      if (!res.headersSent) res.writeHead(err.status || 404).end()
    }
  })
  bridgeServer.listen(0, '127.0.0.1')
  await once(bridgeServer, 'listening')
  servers.push(bridgeServer)
  const bridgePort = bridgeServer.address().port

  // Path traversal is blocked inside updateSync.serve() itself.
  for (const evil of ['../origin/latest.json', '..\\secret.txt', 'sub/Driftcall-Setup-1.0.40.exe', '..']) {
    const r = await httpsFetch('127.0.0.1', bridgePort, bridgeTls.cert, '/updates/' + encodeURIComponent(evil))
    assert.equal(r.status, 400, 'Expected 400 for ' + evil)
  }

  // Concurrent pull-through requests for uncached binary deduplicate into ONE upstream fetch + honor Range 206!
  upstreamHits.clear()
  assetDelayMs = 80
  const [r1, r2, r3] = await Promise.all([
    httpsFetch('127.0.0.1', bridgePort, bridgeTls.cert, '/updates/Driftcall-Setup-1.0.40.exe', {
      headers: { Range: 'bytes=0-1023' },
    }),
    httpsFetch('127.0.0.1', bridgePort, bridgeTls.cert, '/updates/Driftcall-Setup-1.0.40.exe', {
      headers: { Range: 'bytes=1024-2047' },
    }),
    httpsFetch('127.0.0.1', bridgePort, bridgeTls.cert, '/updates/Driftcall-Setup-1.0.40.exe'),
  ])
  assetDelayMs = 0
  assert.equal(r1.status, 206)
  assert.equal(r1.headers['content-range'], `bytes 0-1023/${winSetup.length}`)
  assert.equal(r1.body.length, 1024)
  assert.equal(r2.status, 206)
  assert.equal(r2.headers['content-range'], `bytes 1024-2047/${winSetup.length}`)
  assert.equal(r2.body.length, 1024)
  assert.equal(r3.status, 200)
  assert.deepEqual(r3.body, winSetup)
  assert.equal(
    upstreamHits.get('Driftcall-Setup-1.0.40.exe'),
    1,
    'Concurrent pull-through downloads must deduplicate via inFlight Map',
  )

  // A full installer that differs from the one named in the signed update is refused.
  const fullUrl = '/updates/Driftcall-Full-1.0.40.exe'
  const getFull = () => httpsFetch('127.0.0.1', bridgePort, bridgeTls.cert, fullUrl)
  writeFileSync(join(originDir, 'Driftcall-Full-1.0.40.exe'), Buffer.alloc(4096, 0x66))
  assert.equal((await getFull()).status, 404)
  assert.equal(existsSync(join(pullDir, 'Driftcall-Full-1.0.40.exe')), false)
  const hits = () => [...upstreamHits.values()].reduce((a, b) => a + b, 0)
  const before = hits()
  const unknown = '/updates/Driftcall-Setup-7.7.7.exe'
  assert.equal((await getFull()).status, 404)
  assert.equal((await httpsFetch('127.0.0.1', bridgePort, bridgeTls.cert, unknown)).status, 404)
  const once404 = hits()
  for (let i = 0; i < 5; i++)
    assert.equal((await httpsFetch('127.0.0.1', bridgePort, bridgeTls.cert, unknown)).status, 404)
  assert.equal(hits(), once404, 'A missing file must not reach the origin again at once')
  assert.ok(once404 - before <= 1)
  writeFileSync(join(originDir, 'Driftcall-Full-1.0.40.exe'), winFull)
  pullSync.setOrigin(pasargadOrigin)
  assert.deepEqual((await getFull()).body, winFull)

  // 5. Take upstream Preferred Origin OFFLINE -> bridge falls back cleanly to locally cached manifest & binary!
  await closeServer(upstreamServer)

  const cachedManifest = await httpsFetch('127.0.0.1', bridgePort, bridgeTls.cert, '/updates/latest.json')
  assert.equal(cachedManifest.status, 200)
  assert.equal(JSON.parse(cachedManifest.text).version, '1.0.40')

  const cachedRange = await httpsFetch(
    '127.0.0.1',
    bridgePort,
    bridgeTls.cert,
    '/updates/Driftcall-Setup-1.0.40.exe',
    { headers: { Range: 'bytes=100-199' } },
  )
  assert.equal(cachedRange.status, 206)
  assert.equal(cachedRange.body.length, 100)
})

test('Multi-core fleet, SQLite legacy migration, Admin API, /routes v1 & v2, /health and node.mjs fallback core rotation', { timeout: 30000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-fleet-'))
  const servers = []
  t.after(async () => {
    for (const s of servers.reverse()) await closeServer(s)
    rmSync(dir, { recursive: true, force: true })
  })

  const primaryTls = makeCert(dir, 'primary', '127.0.0.1')
  const secondaryTls = makeCert(dir, 'secondary', '127.0.0.2')
  const nodePort = await freeNodePort('127.0.0.1', 21300)
  const nodeTls = makeCert(dir, 'node', '127.0.0.1', `URI:https://127.0.0.1:${nodePort}`)

  // Pre-seed a legacy production SQLite database WITHOUT region/syncHost/syncPort columns on `nodes`
  // to verify safe ALTER TABLE migration on an existing database.
  const dbPath = join(dir, 'primary.sqlite')
  const legacyDb = new DatabaseSync(dbPath)
  legacyDb.exec(
    'CREATE TABLE nodes(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT,host TEXT UNIQUE,cert TEXT,lk TEXT UNIQUE,secret TEXT,enabled INTEGER DEFAULT 1,updates INTEGER DEFAULT 0);',
  )
  legacyDb.close()

  const lkUpstream = createHttp((req, res) => res.writeHead(200).end('{}'))
  lkUpstream.listen(0, '127.0.0.1')
  await once(lkUpstream, 'listening')
  servers.push(lkUpstream)
  const lkPort = lkUpstream.address().port

  const updatesPrimary = join(dir, 'updates-primary')
  const updatesSecondary = join(dir, 'updates-secondary')
  const updatesNode = join(dir, 'updates-node')
  mkdirSync(updatesPrimary)
  mkdirSync(updatesSecondary)
  mkdirSync(updatesNode)

  const invite = randomBytes(16).toString('hex')
  const nodeLk = 'DC' + randomBytes(10).toString('hex')
  const nodeSecret = randomBytes(32).toString('hex')

  // Start Secondary Core on 127.0.0.2 and register the same media node so node.mjs fallback rotation can authenticate.
  const secPass = 'SecondaryOwner123!'
  const secInvite = randomBytes(16).toString('hex')
  const secApp = start({
    HOST: '127.0.0.2',
    CORE_HOST: '127.0.0.2',
    PORT: 0,
    DB: join(dir, 'secondary.sqlite'),
    UPDATES: updatesSecondary,
    TLS_CERT: secondaryTls.certPath,
    TLS_KEY: secondaryTls.keyPath,
    INVITE: secInvite,
    LK_KEY: randomBytes(16).toString('hex'),
    LK_SECRET: randomBytes(32).toString('hex'),
    LK_PORT: lkPort,
  })
  await once(secApp, 'listening')
  servers.push(secApp)
  const secPort = secApp.address().port
  const secOwnerReg = await httpsFetch('127.0.0.2', secPort, secondaryTls.cert, '/api/register', {
    method: 'POST',
    body: { username: 'owner', password: secPass, invite: secInvite },
  })
  assert.equal(secOwnerReg.status, 200)
  const secAdminLogin = await httpsFetch('127.0.0.2', secPort, secondaryTls.cert, '/api/adminLogin', {
    method: 'POST',
    body: { username: 'owner', password: secPass },
  })
  const secAdminToken = JSON.parse(secAdminLogin.text).token
  const secAddNode = await httpsFetch('127.0.0.2', secPort, secondaryTls.cert, '/api/admin', {
    method: 'POST',
    token: secAdminToken,
    body: { op: 'nodeAdd', host: '127.0.0.1', name: 'Iran Bridge', lk: nodeLk, secret: nodeSecret, cert: nodeTls.cert },
  })
  assert.equal(secAddNode.status, 200)

  // Start Primary Core on 127.0.0.1 against the pre-seeded legacy SQLite DB!
  const primaryApp = start({
    HOST: '127.0.0.1',
    CORE_HOST: '127.0.0.1',
    PORT: 0,
    DB: dbPath,
    UPDATES: updatesPrimary,
    TLS_CERT: primaryTls.certPath,
    TLS_KEY: primaryTls.keyPath,
    INVITE: invite,
    LK_KEY: randomBytes(16).toString('hex'),
    LK_SECRET: randomBytes(32).toString('hex'),
    LK_PORT: lkPort,
  })
  await once(primaryApp, 'listening')
  servers.push(primaryApp)
  const primaryPort = primaryApp.address().port

  const pass = 'PrimaryOwner123!'
  const reg = await httpsFetch('127.0.0.1', primaryPort, primaryTls.cert, '/api/register', {
    method: 'POST',
    body: { username: 'owner', password: pass, invite },
  })
  assert.equal(reg.status, 200)
  const login = await httpsFetch('127.0.0.1', primaryPort, primaryTls.cert, '/api/adminLogin', {
    method: 'POST',
    body: { username: 'owner', password: pass },
  })
  const adminToken = JSON.parse(login.text).token
  const adminOp = async (op, body = {}, expectedStatus = 200) => {
    const res = await httpsFetch('127.0.0.1', primaryPort, primaryTls.cert, '/api/admin', {
      method: 'POST',
      token: adminToken,
      body: { op, ...body },
    })
    assert.equal(res.status, expectedStatus, `${op}: ${res.text}`)
    return JSON.parse(res.text)
  }

  // 1. /health reports coreVersion, coreHash, coreName
  const health0 = JSON.parse((await httpsFetch('127.0.0.1', primaryPort, primaryTls.cert, '/health')).text)
  assert.equal(health0.ok, true)
  assert.equal(health0.role, 'core')
  const expectedPkgVersion = JSON.parse(readFileSync(join(import.meta.dirname, 'package.json'), 'utf8')).version
  assert.equal(health0.coreVersion, expectedPkgVersion)
  assert.match(health0.coreHash, /^[a-f0-9]{64}$/)
  assert.equal(health0.coreName, 'Core')

  // 2. Rename Primary Core via BOTH nodeId: 0 and coreId: 0
  await adminOp('nodeRename', { nodeId: 0, name: 'Iran Core Alpha' })
  let health1 = JSON.parse((await httpsFetch('127.0.0.1', primaryPort, primaryTls.cert, '/health')).text)
  assert.equal(health1.coreName, 'Iran Core Alpha')

  await adminOp('coreRename', { coreId: 0, name: 'Tehran Primary Core' })
  health1 = JSON.parse((await httpsFetch('127.0.0.1', primaryPort, primaryTls.cert, '/health')).text)
  assert.equal(health1.coreName, 'Tehran Primary Core')

  // 3. Add, probe, rename, setServerMeta, setUpdateOrigin on Secondary Core
  await adminOp('coreAdd', {
    name: 'Germany Core',
    host: '127.0.0.2',
    port: secPort,
    priority: 10,
    region: 'EU-DE',
    cert: secondaryTls.cert,
  })
  let dash = await adminOp('dashboard')
  assert.equal(dash.cores.length, 2)
  const secCoreId = dash.cores[1].id
  assert.equal(dash.cores[0].name, 'Tehran Primary Core')
  assert.equal(dash.cores[1].name, 'Germany Core')
  assert.equal(dash.cores[1].host, '127.0.0.2')
  assert.equal(dash.cores[1].port, secPort)

  await adminOp('coreRename', { coreId: secCoreId, name: 'Frankfurt Standby Core' })
  await adminOp('setServerMeta', {
    kind: 'core',
    id: secCoreId,
    region: 'DE-FRA',
    syncHost: '127.0.0.2',
    syncPort: secPort,
  })
  const probed = await adminOp('probeCores')
  const secProbed = probed.cores.find((c) => c.id === secCoreId)
  assert.equal(secProbed.online, true)
  assert.equal(secProbed.coreVersion, expectedPkgVersion)
  assert.equal(secProbed.name, 'Frankfurt Standby Core')
  assert.equal(secProbed.region, 'DE-FRA')
  assert.equal(secProbed.syncHost, '127.0.0.2')
  assert.equal(secProbed.syncPort, secPort)

  // Set Secondary Core as Preferred Update Origin
  await adminOp('setUpdateOrigin', { kind: 'core', id: secCoreId, trafficPriority: 'preferred-first' })
  // Cannot toggle or remove active update origin
  await adminOp('coreToggle', { coreId: secCoreId }, 400)
  await adminOp('coreRemove', { coreId: secCoreId }, 400)

  // 4. Verify /routes v1 AND v2 cryptographic signatures!
  const routesRes = await httpsFetch('127.0.0.1', primaryPort, primaryTls.cert, '/routes')
  assert.equal(routesRes.status, 200)
  const routes = JSON.parse(routesRes.text)
  assert.ok(routes.signature)
  assert.ok(routes.signatureV2)
  assert.equal(routes.updateOrigin.kind, 'core')
  assert.equal(routes.updateOrigin.host, '127.0.0.2')
  assert.equal(routes.updateOrigin.port, secPort)
  assert.equal(routes.trafficPriority, 'preferred-first')
  assert.equal(routes.cores.length, 2)

  // Verify v1 backward compatibility
  const v1Nodes = transport.signedDirectory(routes, primaryTls.cert)
  assert.ok(Array.isArray(v1Nodes))
  // Verify v2 exact byte-for-byte payload match
  const v2 = transport.signedDirectoryV2(routes, [primaryTls.cert])
  assert.equal(v2.cores.length, 2)
  assert.equal(v2.updateOrigin.host, '127.0.0.2')
  assert.equal(v2.trafficPriority, 'preferred-first')

  // 5. Add a live media node, verify setServerMeta + setUpdateOrigin(node) + node.mjs Core fallback rotation!
  await adminOp('nodeAdd', {
    host: '127.0.0.1',
    name: 'Iran Bridge',
    lk: nodeLk,
    secret: nodeSecret,
    cert: nodeTls.cert,
    region: 'IR-THR',
  })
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

  // Wait until node is online on Primary Core
  let nodeId = 0
  for (let i = 0; i < 40; i++) {
    dash = await adminOp('dashboard')
    const found = dash.nodes.find((n) => n.id > 0 && n.online)
    if (found) {
      nodeId = found.id
      break
    }
    await new Promise((r) => setTimeout(r, 50))
  }
  assert.ok(nodeId > 0, 'Media node should report online to Primary Core')

  await adminOp('setServerMeta', {
    kind: 'node',
    id: nodeId,
    region: 'IR-PASARGAD',
    syncHost: '127.0.0.1',
    syncPort: nodePort,
  })
  await adminOp('setUpdateOrigin', { kind: 'node', id: nodeId })
  dash = await adminOp('dashboard')
  assert.equal(dash.updateOrigin.kind, 'node')
  assert.equal(dash.updateOrigin.id, nodeId)
  assert.equal(dash.nodes.find((n) => n.id === nodeId).region, 'IR-PASARGAD')

  // Switch update origin back to Primary Core so Secondary Core can be toggled/removed later,
  // FIRST test node.mjs automatic fallback rotation when Primary Core shuts down!
  const nodeHealthBefore = JSON.parse(
    (await httpsFetch('127.0.0.1', nodePort, nodeTls.cert, '/health')).text,
  )
  assert.equal(nodeHealthBefore.core, '127.0.0.1:' + primaryPort)

  // Close Primary Core -> node.mjs should rotate to Secondary Core (127.0.0.2:secPort) after 3 retries!
  await closeServer(primaryApp)

  let rotated = false
  for (let i = 0; i < 150; i++) {
    const h = JSON.parse((await httpsFetch('127.0.0.1', nodePort, nodeTls.cert, '/health')).text)
    if (h.core === '127.0.0.2:' + secPort && h.relay === true) {
      rotated = true
      break
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.equal(rotated, true, 'Media node should automatically rotate to Secondary Core when Primary Core goes down')
  await closeServer(nodeServer)

  // Re-open Primary Core and test coreToggle + coreRemove
  const primaryReopened = start({
    HOST: '127.0.0.1',
    CORE_HOST: '127.0.0.1',
    PORT: 0,
    DB: dbPath,
    UPDATES: updatesPrimary,
    TLS_CERT: primaryTls.certPath,
    TLS_KEY: primaryTls.keyPath,
    INVITE: invite,
    LK_KEY: randomBytes(16).toString('hex'),
    LK_SECRET: randomBytes(32).toString('hex'),
    LK_PORT: lkPort,
  })
  await once(primaryReopened, 'listening')
  servers.push(primaryReopened)
  const reopenedPort = primaryReopened.address().port
  const login2 = await httpsFetch('127.0.0.1', reopenedPort, primaryTls.cert, '/api/adminLogin', {
    method: 'POST',
    body: { username: 'owner', password: pass },
  })
  const token2 = JSON.parse(login2.text).token
  const adminOp2 = async (op, body = {}) => {
    const res = await httpsFetch('127.0.0.1', reopenedPort, primaryTls.cert, '/api/admin', {
      method: 'POST',
      token: token2,
      body: { op, ...body },
    })
    assert.equal(res.status, 200, `${op}: ${res.text}`)
    return JSON.parse(res.text)
  }
  await adminOp2('setUpdateOrigin', { kind: 'core', id: 0 })
  await adminOp2('coreToggle', { coreId: secCoreId })
  let dash2 = await adminOp2('dashboard')
  assert.equal(dash2.cores.find((c) => c.id === secCoreId).enabled, 0)
  await adminOp2('coreRemove', { coreId: secCoreId })
  dash2 = await adminOp2('dashboard')
  assert.equal(dash2.cores.length, 1)
})
