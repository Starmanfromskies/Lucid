import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import {
  createHash,
  generateKeyPairSync,
  sign,
  X509Certificate,
} from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer as createHttps } from 'node:https'
import { createServer as createNet } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import transport from '../desktop/transport.cjs'
import publishTool from '../ops/publish.cjs'
import publisherTool from '../ops/publisher.cjs'

const require = createRequire(import.meta.url)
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

async function freePort(host = '127.0.0.1', startPort = 0) {
  if (!startPort) {
    const s = createNet().listen(0, host)
    await once(s, 'listening')
    const { port } = s.address()
    s.close()
    await once(s, 'close')
    return port
  }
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

function loadDesktopModules(t, hostDir) {
  const prev = process.env.LUCID_HOST_DIR
  process.env.LUCID_HOST_DIR = hostDir
  const netPath = require.resolve('../desktop/network.cjs')
  const updPath = require.resolve('../desktop/update.cjs')
  delete require.cache[netPath]
  delete require.cache[updPath]
  const network = require('../desktop/network.cjs')
  const updates = require('../desktop/update.cjs')
  t.after(() => {
    delete require.cache[netPath]
    delete require.cache[updPath]
    if (prev === undefined) delete process.env.LUCID_HOST_DIR
    else process.env.LUCID_HOST_DIR = prev
  })
  return { network, updates }
}

test('desktop/transport.cjs signedDirectoryV2 validates v2, multi-CA trust, rejects tampering and falls back to v1', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-dirv2-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const c1 = makeCert(dir, 'core1', '127.0.0.1')
  const c2 = makeCert(dir, 'core2', '127.0.0.2')
  const rogue = makeCert(dir, 'rogue', '127.0.0.3')

  const issued = Date.now()
  const nodes = [{ host: '127.0.0.1', cert: c1.cert, updates: 1 }]
  const cores = [
    { id: 0, primary: true, name: 'Primary', host: '127.0.0.1', port: 443, cert: c1.cert, priority: 0 },
    { id: 1, primary: false, name: 'Standby', host: '127.0.0.2', port: 8443, cert: c2.cert, priority: 10 },
  ]
  const updateOrigin = { kind: 'core', id: 1, name: 'Standby', host: '127.0.0.2', port: 8443, region: 'DE' }
  const trafficPriority = 'preferred-first'

  const rawV1 = JSON.stringify({ issued, nodes })
  const rawV2 = JSON.stringify({ issued, cores, nodes, updateOrigin, trafficPriority })
  const signature = sign('sha256', Buffer.from('lucid-routes-v1\n' + rawV1), c1.key).toString('base64')
  const signatureV2 = sign('sha256', Buffer.from('lucid-routes-v2\n' + rawV2), c1.key).toString('base64')

  const valid = { issued, nodes, cores, updateOrigin, trafficPriority, signature, signatureV2 }
  const parsed = transport.signedDirectoryV2(valid, [c1.cert, c2.cert], issued + 1000)
  assert.equal(parsed.nodes.length, 1)
  assert.equal(parsed.cores.length, 2)
  assert.equal(parsed.updateOrigin.host, '127.0.0.2')
  assert.equal(parsed.trafficPriority, 'preferred-first')

  // Signed by Secondary Core also succeeds when Secondary CA is in trustedCas
  const sigByC2 = sign('sha256', Buffer.from('lucid-routes-v2\n' + rawV2), c2.key).toString('base64')
  const parsedC2 = transport.signedDirectoryV2({ ...valid, signatureV2: sigByC2 }, [c1.cert, c2.cert], issued)
  assert.equal(parsedC2.cores.length, 2)

  // Tampered payload, untrusted signer, and stale timestamp are rejected
  assert.throws(
    () => transport.signedDirectoryV2({ ...valid, trafficPriority: 'nearest' }, [c1.cert], issued),
    /Untrusted route directory/,
  )
  assert.throws(
    () =>
      transport.signedDirectoryV2(
        { ...valid, updateOrigin: { ...updateOrigin, host: '198.51.100.9' } },
        [c1.cert],
        issued,
      ),
    /Untrusted route directory/,
  )
  assert.throws(() => transport.signedDirectoryV2(valid, [rogue.cert], issued), /Untrusted route directory/)
  assert.throws(
    () => transport.signedDirectoryV2(valid, [c1.cert], issued + 8 * 86400000),
    /Untrusted route directory/,
  )

  // Backward-compatible v1 fallback when signatureV2 is absent
  const v1Only = { issued, nodes, signature }
  const parsedV1 = transport.signedDirectoryV2(v1Only, [c1.cert], issued)
  assert.equal(parsedV1.nodes.length, 1)
  assert.deepEqual(parsedV1.cores, [])
  assert.equal(parsedV1.updateOrigin, null)
  assert.equal(parsedV1.trafficPriority, 'preferred-first')
})

test('desktop/network.cjs multi-core failover switches to Secondary Core when Primary goes down and validates pins', { timeout: 20000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-net-failover-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const hostDir = join(dir, 'host')
  const dataDir = join(dir, 'data')
  mkdirSync(hostDir)
  mkdirSync(dataDir)

  const primaryTls = makeCert(dir, 'primary', '127.0.0.1')
  const secondaryTls = makeCert(dir, 'secondary', '127.0.0.2')

  const secondaryServer = createHttps({ key: secondaryTls.key, cert: secondaryTls.cert }, (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/health') return res.end(JSON.stringify({ ok: true, coreName: 'Secondary Core' }))
    if (req.url === '/routes') {
      return res.end(
        JSON.stringify({
          nodes: [],
          cores: [
            {
              host: '127.0.0.2',
              port: secondaryServer.address().port,
              cert: secondaryTls.cert,
              name: 'Secondary Core',
              priority: 10,
              primary: false,
            },
          ],
        }),
      )
    }
    res.writeHead(404).end()
  })
  secondaryServer.listen(0, '127.0.0.2')
  await once(secondaryServer, 'listening')
  t.after(() => {
    if (secondaryServer.listening) secondaryServer.close()
  })
  const secPort = secondaryServer.address().port

  const makePrimaryServer = () =>
    createHttps({ key: primaryTls.key, cert: primaryTls.cert }, (req, res) => {
      res.setHeader('Content-Type', 'application/json')
      if (req.url === '/health') return res.end(JSON.stringify({ ok: true, coreName: 'Primary Core' }))
      if (req.url === '/routes') {
        return res.end(
          JSON.stringify({
            nodes: [],
            cores: [
              {
                host: '127.0.0.1',
                port: primaryPort,
                cert: primaryTls.cert,
                name: 'Primary Core',
                priority: 0,
                primary: true,
              },
              {
                host: '127.0.0.2',
                port: secPort,
                cert: secondaryTls.cert,
                name: 'Secondary Core',
                priority: 10,
                primary: false,
              },
            ],
          }),
        )
      }
      res.writeHead(404).end()
    })

  let primaryServer = makePrimaryServer()
  primaryServer.listen(0, '127.0.0.1')
  await once(primaryServer, 'listening')
  const primaryPort = primaryServer.address().port
  t.after(() => {
    if (primaryServer.listening) primaryServer.close()
  })

  writeFileSync(
    join(hostDir, 'host.json'),
    JSON.stringify({
      host: '127.0.0.1',
      port: primaryPort,
      pin: primaryTls.pin,
      name: 'Primary Core',
      publicKey: '',
    }),
  )
  writeFileSync(join(hostDir, 'server.crt'), primaryTls.cert)

  const { network } = loadDesktopModules(t, hostDir)
  network.init(dataDir)

  // Initial connect picks Primary Core and learns Secondary Core from /routes
  await network.choose(true)
  assert.equal(network.activeCore().host, '127.0.0.1')
  assert.equal(network.activeCore().port, primaryPort)
  assert.equal(network.status().failover, false)
  assert.equal(network.status().reachable, true)
  assert.equal(network.trustedCorePin(primaryTls.pin), true)
  assert.equal(network.trustedCorePin(secondaryTls.pin), true)
  assert.equal(network.trustedCorePin('00:11:22:33'), false)

  // Bring Primary Core DOWN -> choose(true) fails over to Secondary Core!
  primaryServer.close()
  await once(primaryServer, 'close')

  await network.choose(true)
  assert.equal(network.activeCore().host, '127.0.0.2')
  assert.equal(network.activeCore().port, secPort)
  assert.equal(network.activeCore().pin, secondaryTls.pin)
  assert.equal(network.routed().host, '127.0.0.2')
  assert.equal(network.routed().port, secPort)
  assert.equal(network.lookup('127.0.0.1').pin, secondaryTls.pin)
  assert.equal(network.status().failover, true)
  assert.equal(network.status().core, '127.0.0.2')
  assert.equal(network.trustedCorePin(primaryTls.pin), true)
  assert.equal(network.trustedCorePin(secondaryTls.pin), true)

  // Bring Primary Core back UP on the same port:
  // non-forced choose() keeps stable failover session; forced choose(true) returns to Primary.
  primaryServer = makePrimaryServer()
  primaryServer.listen(primaryPort, '127.0.0.1')
  await once(primaryServer, 'listening')

  await network.choose(false)
  assert.equal(network.activeCore().host, '127.0.0.2')

  await network.choose(true)
  assert.equal(network.activeCore().host, '127.0.0.1')
  assert.equal(network.status().failover, false)
})

test('desktop/network.cjs origins() orders Preferred Update Server -> Active Core -> Fastest Bridges -> Other Cores deduplicated, and desktop/update.cjs fails over with Ed25519 + SHA-256 verification', { timeout: 20000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-upd-failover-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const hostDir = join(dir, 'host')
  const dataDir = join(dir, 'data')
  const downloadDir = join(dir, 'dl')
  mkdirSync(hostDir)
  mkdirSync(dataDir)
  mkdirSync(downloadDir)

  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()

  const installerBytes = Buffer.from('verified-lucid-1.0.40-installer-payload')
  const installerHash = createHash('sha256').update(installerBytes).digest('hex')
  const manifestObj = {
    version: '1.0.40',
    sha256: installerHash,
    size: installerBytes.length,
    signature: sign(
      null,
      Buffer.from(['1.0.40', installerHash, installerBytes.length].join('\n')),
      privateKey,
    ).toString('base64'),
  }
  const manifestJson = JSON.stringify(manifestObj)

  // Allocate distinct ports for:
  // - Primary Core (127.0.0.1:primaryPort)
  // - Preferred Foreign Node (127.0.0.2:foreignPort) — UNREACHABLE (closed port!)
  // - Fast Iran Bridge Node (127.0.0.3:fastNodePort) — fast (~1ms)
  // - Slow Iran Bridge Node (127.0.0.4:slowNodePort) — slow (~120ms delay on /health)
  // - Secondary Core (127.0.0.5:secCorePort)
  const foreignPort = await freePort('127.0.0.2', 22100)
  const fastNodePort = await freePort('127.0.0.3', 22200)
  const slowNodePort = await freePort('127.0.0.4', 22300)

  const primaryTls = makeCert(dir, 'primary', '127.0.0.1')
  const foreignTls = makeCert(dir, 'foreign', '127.0.0.2', `URI:https://127.0.0.2:${foreignPort}`)
  const fastTls = makeCert(dir, 'fast', '127.0.0.3', `URI:https://127.0.0.3:${fastNodePort}`)
  const slowTls = makeCert(dir, 'slow', '127.0.0.4', `URI:https://127.0.0.4:${slowNodePort}`)
  const secTls = makeCert(dir, 'sec', '127.0.0.5')

  let fastServedManifest = 0
  let fastServedBinary = 0
  let primaryServedUpdates = 0

  const fastBridge = createHttps({ key: fastTls.key, cert: fastTls.cert }, (req, res) => {
    if (req.url === '/health') return res.end(JSON.stringify({ ok: true, relay: false }))
    if (req.url === '/updates/latest.json') {
      fastServedManifest++
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(manifestJson)
    }
    if (req.url === '/updates/Driftcall-Setup-1.0.40.exe') {
      fastServedBinary++
      return res.writeHead(200, { 'Content-Length': installerBytes.length }).end(installerBytes)
    }
    res.writeHead(404).end()
  })
  fastBridge.listen(fastNodePort, '127.0.0.3')
  await once(fastBridge, 'listening')
  t.after(() => fastBridge.close())

  const slowBridge = createHttps({ key: slowTls.key, cert: slowTls.cert }, async (req, res) => {
    if (req.url === '/health') {
      await new Promise((r) => setTimeout(r, 120))
      return res.end(JSON.stringify({ ok: true, relay: false }))
    }
    res.writeHead(404).end()
  })
  slowBridge.listen(slowNodePort, '127.0.0.4')
  await once(slowBridge, 'listening')
  t.after(() => slowBridge.close())

  const secServer = createHttps({ key: secTls.key, cert: secTls.cert }, (req, res) => {
    if (req.url === '/health') return res.end(JSON.stringify({ ok: true }))
    res.writeHead(404).end()
  })
  secServer.listen(0, '127.0.0.5')
  await once(secServer, 'listening')
  t.after(() => secServer.close())
  const secPort = secServer.address().port

  // Primary Core serves /health and /routes, but returns 503 on /updates/* so failover MUST reach Fast Iran Bridge!
  const primaryServer = createHttps({ key: primaryTls.key, cert: primaryTls.cert }, (req, res) => {
    if (req.url === '/health') return res.end(JSON.stringify({ ok: true }))
    if (req.url === '/routes') {
      return res.end(
        JSON.stringify({
          nodes: [
            { host: '127.0.0.2', cert: foreignTls.cert, updates: 1 },
            { host: '127.0.0.4', cert: slowTls.cert, updates: 0 },
            { host: '127.0.0.3', cert: fastTls.cert, updates: 0 },
          ],
          cores: [
            { host: '127.0.0.1', port: primaryPort, cert: primaryTls.cert, priority: 0, primary: true },
            { host: '127.0.0.5', port: secPort, cert: secTls.cert, priority: 20, primary: false },
          ],
          updateOrigin: { kind: 'node', host: '127.0.0.2', port: foreignPort, name: 'Foreign Unlimited' },
          trafficPriority: 'preferred-first',
        }),
      )
    }
    if (req.url.startsWith('/updates/')) {
      primaryServedUpdates++
      return res.writeHead(503).end()
    }
    res.writeHead(404).end()
  })
  primaryServer.listen(0, '127.0.0.1')
  await once(primaryServer, 'listening')
  t.after(() => primaryServer.close())
  const primaryPort = primaryServer.address().port

  writeFileSync(
    join(hostDir, 'host.json'),
    JSON.stringify({
      host: '127.0.0.1',
      port: primaryPort,
      pin: primaryTls.pin,
      publicKey: publicKeyPem,
    }),
  )
  writeFileSync(join(hostDir, 'server.crt'), primaryTls.cert)

  const { network, updates } = loadDesktopModules(t, hostDir)
  network.init(dataDir)
  await network.choose(true)

  // Verify exact origins() ordering and deduplication:
  // 0: Preferred Foreign Server (127.0.0.2)
  // 1: Active Routed Core (127.0.0.1)
  // 2: Fastest Iran Bridge (127.0.0.3)
  // 3: Slower Iran Bridge (127.0.0.4)
  // 4: Secondary Core (127.0.0.5)
  const ordered = network.origins().map((o) => o.host)
  assert.deepEqual(ordered, ['127.0.0.2', '127.0.0.1', '127.0.0.3', '127.0.0.4', '127.0.0.5'])
  assert.equal(new Set(ordered).size, ordered.length, 'origins() must be deduplicated')

  // Unreachable Preferred Foreign Server (127.0.0.2) + 503 on Primary Core -> fails over swiftly to Fast Iran Bridge!
  const info = await updates.check('1.0.39')
  assert.ok(info)
  assert.equal(info.version, '1.0.40')
  assert.equal(info.sha256, installerHash)
  assert.equal(primaryServedUpdates, 1)
  assert.equal(fastServedManifest, 1)

  const progress = []
  const filePath = await updates.install(info, downloadDir, (p) => progress.push(p))
  assert.deepEqual(readFileSync(filePath), installerBytes)
  assert.equal(fastServedBinary, 1)
  assert.ok(progress.includes(100))

  // Sidecar .origins.json written for Update.cs fallback with pinned origins in priority order
  const sidecar = JSON.parse(readFileSync(filePath + '.origins.json', 'utf8'))
  assert.deepEqual(
    sidecar.map((o) => o.host),
    ['127.0.0.2', '127.0.0.1', '127.0.0.3', '127.0.0.4', '127.0.0.5'],
  )
})

test('ops/publish.cjs and ops/publisher.cjs parse --host and --core flags safely', async () => {
  assert.deepEqual(publishTool.parseArgs(['1.0.40', '--host', 'de.example.com']), {
    version: '1.0.40',
    explicitHost: 'de.example.com',
    forceCore: false,
  })
  assert.deepEqual(publishTool.parseArgs(['--upload-only', '--core']), {
    version: '--upload-only',
    explicitHost: '',
    forceCore: true,
  })
  assert.deepEqual(publisherTool.parseArgs(['client', '--host=203.0.113.5']), {
    mode: 'client',
    explicitHost: '203.0.113.5',
    forceCore: false,
  })
  assert.deepEqual(publisherTool.parseArgs(['admin', '--core']), {
    mode: 'admin',
    explicitHost: '',
    forceCore: true,
  })
  assert.equal(
    await publishTool.resolveTargetHost({ explicitHost: '203.0.113.10', forceCore: false }),
    '203.0.113.10',
  )
  assert.equal(
    await publisherTool.resolveTargetHost('', { forceCore: true, skipDiscover: true }),
    require('../desktop/host.json').host,
  )
  await assert.rejects(
    publishTool.resolveTargetHost({ explicitHost: 'bad host;rm -rf /', forceCore: false }),
    /Invalid target host/,
  )
})
