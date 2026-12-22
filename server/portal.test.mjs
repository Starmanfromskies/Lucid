import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes, X509Certificate } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createHttp, request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { createServer as createNet } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocket } from 'ws'
import { DEFAULT_LAUNCH_PHRASES, PORTAL_SECTIONS, sanitizeSvg } from './portal.mjs'
import { start } from './index.mjs'

const gitOpenSSL = 'C:/Program Files/Git/usr/bin/openssl.exe'
const openssl = existsSync(gitOpenSSL) ? gitOpenSSL : 'openssl'

function makeCert(dir, name = 'core') {
  const keyPath = join(dir, name + '.key')
  const certPath = join(dir, name + '.crt')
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
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    { stdio: 'pipe' },
  )
  const cert = readFileSync(certPath, 'utf8')
  return { keyPath, certPath, cert, pin: new X509Certificate(cert).fingerprint256 }
}

function httpsFetch(port, ca, path, { method = 'GET', headers = {}, body, token } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined
    const req = httpsRequest(
      {
        hostname: '127.0.0.1',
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

function httpFetch(port, path, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const buf = Buffer.concat(chunks)
        resolve({ status: res.statusCode, headers: res.headers, body: buf, text: buf.toString('utf8') })
      })
    })
    req.on('error', reject)
    req.end()
  })
}

async function freePort() {
  const probe = createNet().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address()
  probe.close()
  await once(probe, 'close')
  return port
}

async function closeServer(srv) {
  if (!srv || !srv.listening) return
  srv.closeAllConnections?.()
  srv.close()
  await once(srv, 'close')
}

function waitWsEvent(ws, type, predicate = () => true, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg)
      reject(new Error(`Timed out waiting for WS event "${type}"`))
    }, timeoutMs)
    function onMsg(raw) {
      let msg
      try {
        msg = JSON.parse(raw.toString())
      } catch {
        return
      }
      if (msg.type === type && predicate(msg)) {
        clearTimeout(timer)
        ws.off('message', onMsg)
        resolve(msg)
      }
    }
    ws.on('message', onMsg)
  })
}

test('DEFAULT_LAUNCH_PHRASES matches the 53 built-in phrases and sanitizeSvg strips dangerous vectors', () => {
  assert.equal(DEFAULT_LAUNCH_PHRASES.length, 53)
  assert.equal(DEFAULT_LAUNCH_PHRASES[0], 'Lucid Dreams')
  assert.equal(DEFAULT_LAUNCH_PHRASES[52], 'Where were we?')
  assert.equal(PORTAL_SECTIONS.length, 11)

  const dirty = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE svg [<!ENTITY xxe "bad">]>',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" onload="alert(1)" ONCLICK=\'evil()\'>',
    '  <defs><linearGradient id="g"><stop offset="0%" stop-color="#d9ff66"/></linearGradient></defs>',
    '  <script>alert("xss")</script>',
    '  <scr<script>ipt>alert("nested")</scr</script>ipt>',
    '  <foreignObject width="50" height="50"><body xmlns="http://www.w3.org/1999/xhtml">bad</body></foreignObject>',
    '  <iframe src="https://evil.example"></iframe>',
    '  <object data="https://evil.example/a"></object>',
    '  <embed src="https://evil.example/b"/>',
    '  <use href="https://evil.example/sprite.svg#x"/>',
    '  <use xlink:href="http://evil.example/sprite.svg#y"></use>',
    '  <use href="#local-shape"/>',
    '  <a href="javascript:alert(2)" xlink:href="java&#x09;script:alert(3)"><circle cx="50" cy="50" r="40" fill="url(#g)" onmouseover="steal()"/></a>',
    '  <a href="data:text/html,<script>alert(4)</script>"><rect x="0" y="0" width="10" height="10"/></a>',
    '  <style>@import url(https://evil.example/a.css); .ok { fill: #fff; background: url(javascript:alert(5)); }</style>',
    '</svg>',
  ].join('\n')

  const clean = sanitizeSvg(dirty)
  assert.ok(clean.startsWith('<svg'))
  assert.ok(clean.endsWith('</svg>'))
  assert.doesNotMatch(clean, /<script/i)
  assert.doesNotMatch(clean, /<foreignObject/i)
  assert.doesNotMatch(clean, /<iframe/i)
  assert.doesNotMatch(clean, /<object/i)
  assert.doesNotMatch(clean, /<embed/i)
  assert.doesNotMatch(clean, /evil\.example/i)
  assert.doesNotMatch(clean, /\bon[a-z]+\s*=/i)
  assert.doesNotMatch(clean, /javascript:/i)
  assert.doesNotMatch(clean, /data:text\/html/i)
  assert.doesNotMatch(clean, /@import/i)
  assert.match(clean, /<use href="#local-shape"\/>/)
  assert.match(clean, /<circle cx="50" cy="50" r="40" fill="url\(#g\)"\/>/)

  // Non-<svg input is strictly rejected.
  for (const bad of ['', '   ', '<html><svg></svg></html>', '<div>hi</div>', '<script>1</script>', 'hello', '<svg></svg><script>1</script>']) {
    assert.throws(() => sanitizeSvg(bad), /Invalid SVG/i)
  }
})

test('Lucid Portal full HTTPS, WebSocket live push, customization VIP, assets, and web gateway integration', { timeout: 60000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-portal-test-'))
  const servers = []
  const sockets = new Set()
  const children = []
  t.after(async () => {
    for (const child of children) child.kill()
    for (const ws of sockets) ws.terminate()
    for (const srv of servers.reverse()) await closeServer(srv)
    rmSync(dir, { recursive: true, force: true })
  })

  const tls = makeCert(dir, 'core')
  const updatesDir = join(dir, 'updates')
  mkdirSync(updatesDir)
  const lkUpstream = createHttp((_req, res) => res.writeHead(200).end('{}'))
  lkUpstream.listen(0, '127.0.0.1')
  await once(lkUpstream, 'listening')
  servers.push(lkUpstream)

  const dbPath = join(dir, 'portal.sqlite')
  const invite = randomBytes(16).toString('hex')
  const config = {
    HOST: '127.0.0.1',
    CORE_HOST: '127.0.0.1',
    PORT: 0,
    DB: dbPath,
    UPDATES: updatesDir,
    TLS_CERT: tls.certPath,
    TLS_KEY: tls.keyPath,
    INVITE: invite,
    LK_KEY: randomBytes(16).toString('hex'),
    LK_SECRET: randomBytes(32).toString('hex'),
    LK_PORT: lkUpstream.address().port,
  }

  let app = start(config)
  await once(app, 'listening')
  servers.push(app)
  let port = app.address().port

  // Register Owner (user 1) and normal User (user 2)
  const ownerPass = 'OwnerPortalPass123!'
  const userPass = 'UserPortalPass123!'
  const regOwner = await httpsFetch(port, tls.cert, '/api/register', {
    method: 'POST',
    body: { username: 'owner', password: ownerPass, invite },
  })
  assert.equal(regOwner.status, 200)
  const ownerToken = JSON.parse(regOwner.text).token

  const adminLogin = await httpsFetch(port, tls.cert, '/api/adminLogin', {
    method: 'POST',
    body: { username: 'owner', password: ownerPass },
  })
  assert.equal(adminLogin.status, 200)
  const adminToken = JSON.parse(adminLogin.text).token

  const regUser = await httpsFetch(port, tls.cert, '/api/register', {
    method: 'POST',
    body: { username: 'member1', password: userPass, invite },
  })
  assert.equal(regUser.status, 200)
  const userToken = JSON.parse(regUser.text).token

  const adminOp = async (op, body = {}, expectedStatus = 200, tok = adminToken) => {
    const res = await httpsFetch(port, tls.cert, '/api/admin', {
      method: 'POST',
      token: tok,
      body: { op, ...body },
    })
    assert.equal(res.status, expectedStatus, `${op}: ${res.text}`)
    return JSON.parse(res.text)
  }

  const userApi = async (action, body = {}, expectedStatus = 200, tok = userToken) => {
    const res = await httpsFetch(port, tls.cert, '/api/' + action, {
      method: 'POST',
      token: tok,
      body,
    })
    assert.equal(res.status, expectedStatus, `${action}: ${res.text}`)
    return JSON.parse(res.text)
  }

  // Non-admin user cannot call portal admin ops
  await adminOp('portalGet', {}, 403, userToken)
  await adminOp('portalGet', {}, 403, ownerToken) // non-admin session token

  // 1. Initial manifest has 53 seeded phrases, ETag "portal-1", Cache-Control: no-cache, and supports 304
  const m1 = await httpsFetch(port, tls.cert, '/portal/manifest')
  assert.equal(m1.status, 200)
  assert.equal(m1.headers.etag, '"portal-1"')
  assert.equal(m1.headers['cache-control'], 'no-cache')
  const manifest1 = JSON.parse(m1.text)
  assert.equal(manifest1.revision, 1)
  assert.equal(manifest1.launch.mode, 'random')
  assert.equal(manifest1.launch.intervalMs, 1700)
  assert.equal(manifest1.launch.phrases.length, 53)
  assert.equal(manifest1.launch.phrases[0].id, 'builtin-0')
  assert.equal(manifest1.launch.phrases[0].text, 'Lucid Dreams')
  assert.equal(manifest1.launch.phrases[52].id, 'builtin-52')
  assert.equal(manifest1.launch.phrases[52].text, 'Where were we?')

  const m1NotMod = await httpsFetch(port, tls.cert, '/portal/manifest', {
    headers: { 'If-None-Match': '"portal-1"' },
  })
  assert.equal(m1NotMod.status, 304)
  assert.equal(m1NotMod.body.length, 0)
  assert.equal(m1NotMod.headers.etag, '"portal-1"')

  const m1Head = await httpsFetch(port, tls.cert, '/portal/manifest', { method: 'HEAD' })
  assert.equal(m1Head.status, 200)
  assert.equal(m1Head.body.length, 0)
  assert.equal(m1Head.headers.etag, '"portal-1"')

  // Connect authenticated WebSocket to verify live `{ type: 'portal', revision }` pushes!
  const ws = new WebSocket(`wss://127.0.0.1:${port}/ws`, { ca: tls.cert })
  sockets.add(ws)
  await once(ws, 'open')
  const readyP = waitWsEvent(ws, 'ready')
  ws.send(JSON.stringify({ type: 'auth', token: userToken }))
  await readyP

  // 2. Launch settings & phrases CRUD + reorder + reset defaults
  await adminOp('portalLaunchSettings', { mode: 'invalid', intervalMs: 1700 }, 400)
  await adminOp('portalLaunchSettings', { mode: 'random', intervalMs: 500 }, 400)
  await adminOp('portalLaunchSettings', { mode: 'random', intervalMs: 16000 }, 400)

  let pushP = waitWsEvent(ws, 'portal', (e) => e.revision === 2)
  let state = await adminOp('portalLaunchSettings', { mode: 'sequential', intervalMs: 2400 })
  assert.equal(state.revision, 2)
  assert.equal(state.launch.mode, 'sequential')
  assert.equal(state.launch.intervalMs, 2400)
  assert.equal((await pushP).revision, 2)

  // Save new custom phrase
  pushP = waitWsEvent(ws, 'portal', (e) => e.revision === 3)
  state = await adminOp('portalPhraseSave', { text: 'Welcome to Lucid Portal!', weight: 42, isNew: true })
  assert.equal(state.revision, 3)
  await pushP
  const customPhrase = state.launch.phrases.find((p) => p.text === 'Welcome to Lucid Portal!')
  assert.ok(customPhrase)
  assert.match(customPhrase.id, /^ph_[a-f0-9]{12}$/)
  assert.equal(customPhrase.weight, 42)
  assert.equal(customPhrase.isNew, true)
  assert.equal(state.launch.phrases.length, 54)

  // Disable a built-in phrase -> hidden from public manifest, present in adminState
  state = await adminOp('portalPhraseSave', { id: 'builtin-1', text: 'Lucid Games Edited', enabled: false })
  const pubAfterDisable = JSON.parse((await httpsFetch(port, tls.cert, '/portal/manifest')).text)
  assert.equal(pubAfterDisable.launch.phrases.length, 53)
  assert.equal(pubAfterDisable.launch.phrases.some((p) => p.id === 'builtin-1'), false)
  assert.equal(state.launch.phrases.find((p) => p.id === 'builtin-1').enabled, false)

  // Reorder phrases (array of IDs and object entries)
  state = await adminOp('portalPhraseReorder', { order: [customPhrase.id, 'builtin-0'] })
  assert.equal(state.launch.phrases[0].id, customPhrase.id)
  assert.equal(state.launch.phrases[0].sortOrder, 0)
  assert.equal(state.launch.phrases[1].id, 'builtin-0')
  assert.equal(state.launch.phrases[1].sortOrder, 1)

  state = await adminOp('portalPhraseReorder', {
    order: [
      { id: 'builtin-0', sortOrder: -5 },
      { id: customPhrase.id, sortOrder: 100 },
    ],
  })
  assert.equal(state.launch.phrases[0].id, 'builtin-0')
  assert.equal(state.launch.phrases[0].sortOrder, -5)

  // Delete a built-in phrase then reset defaults without wiping custom phrase
  state = await adminOp('portalPhraseDelete', { id: 'builtin-2' })
  assert.equal(state.launch.phrases.some((p) => p.id === 'builtin-2'), false)

  state = await adminOp('portalPhraseResetDefaults', {})
  assert.equal(state.launch.phrases.length, 54)
  assert.equal(state.launch.phrases.find((p) => p.id === 'builtin-1').text, 'Lucid Games')
  assert.equal(state.launch.phrases.find((p) => p.id === 'builtin-1').enabled, true)
  assert.equal(state.launch.phrases.find((p) => p.id === 'builtin-2').text, 'Chat in lucidity')
  assert.ok(state.launch.phrases.find((p) => p.id === customPhrase.id))

  // Reset defaults with replaceAll: true wipes custom phrases too
  state = await adminOp('portalPhraseResetDefaults', { replaceAll: true })
  assert.equal(state.launch.phrases.length, 53)
  assert.equal(state.launch.phrases.some((p) => p.id === customPhrase.id), false)

  // 3. Assets: upload PNG, upload SVG (sanitized), deduplication, validation errors, delivery headers, in-use delete protection
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8])
  const pngAsset = await adminOp('portalAssetUpload', {
    mime: 'image/png',
    data: 'data:image/png;base64,' + pngBytes.toString('base64'),
  })
  assert.match(pngAsset.id, /^pa_[a-f0-9]{16}$/)
  assert.equal(pngAsset.mime, 'image/png')
  assert.equal(pngAsset.size, pngBytes.length)
  assert.equal(pngAsset.sha256, createHash('sha256').update(pngBytes).digest('hex'))
  assert.equal(pngAsset.assetUrl, '/portal/asset/' + pngAsset.id)

  // Deduplication: uploading identical bytes returns existing ID without bumping revision!
  const revBeforeDedup = (await adminOp('portalGet')).revision
  const pngAssetDup = await adminOp('portalAssetUpload', {
    mime: 'image/png',
    data: pngBytes.toString('base64'),
  })
  assert.equal(pngAssetDup.id, pngAsset.id)
  assert.equal((await adminOp('portalGet')).revision, revBeforeDedup)

  // Upload SVG containing malicious markup -> sanitized on store & delivered with sandbox CSP
  const rawSvg = '<svg xmlns="http://www.w3.org/2000/svg" onload="evil()"><script>bad()</script><foreignObject><div>x</div></foreignObject><circle r="12" fill="#d9ff66"/></svg>'
  const svgAsset = await adminOp('portalAssetUpload', {
    mime: 'image/svg+xml',
    data: Buffer.from(rawSvg, 'utf8').toString('base64'),
  })
  assert.equal(svgAsset.mime, 'image/svg+xml')

  // Reject invalid MIME, non-SVG markup, and oversized (> 4 MiB) asset
  await adminOp('portalAssetUpload', { mime: 'text/html', data: Buffer.from('<b>hi</b>').toString('base64') }, 400)
  await adminOp('portalAssetUpload', { mime: 'image/svg+xml', data: Buffer.from('<html>no</html>').toString('base64') }, 400)
  const oversized = Buffer.alloc(4 * 1024 * 1024 + 16, 0xaa)
  await adminOp('portalAssetUpload', { mime: 'image/png', data: oversized.toString('base64') }, 413)

  // Public delivery of PNG & SVG assets
  const pngRes = await httpsFetch(port, tls.cert, pngAsset.assetUrl)
  assert.equal(pngRes.status, 200)
  assert.equal(pngRes.headers['content-type'], 'image/png')
  assert.equal(Number(pngRes.headers['content-length']), pngBytes.length)
  assert.equal(pngRes.headers['cache-control'], 'public, max-age=31536000, immutable')
  assert.equal(pngRes.headers.etag, '"' + pngAsset.sha256 + '"')
  assert.equal(pngRes.headers['content-security-policy'], undefined)
  assert.deepEqual(pngRes.body, pngBytes)

  const pngNotMod = await httpsFetch(port, tls.cert, pngAsset.assetUrl, {
    headers: { 'If-None-Match': '"' + pngAsset.sha256 + '"' },
  })
  assert.equal(pngNotMod.status, 304)

  const svgRes = await httpsFetch(port, tls.cert, svgAsset.assetUrl)
  assert.equal(svgRes.status, 200)
  assert.equal(svgRes.headers['content-type'], 'image/svg+xml')
  assert.equal(svgRes.headers['content-security-policy'], 'sandbox')
  assert.doesNotMatch(svgRes.text, /<script|onload|foreignObject/i)
  assert.match(svgRes.text, /<circle r="12" fill="#d9ff66"\/>/)

  // Unknown asset -> 404
  assert.equal((await httpsFetch(port, tls.cert, '/portal/asset/pa_0000000000000000')).status, 404)

  // 4. All 11 Portal sections CRUD, isNew / newUntil, announcement expiration, and item-asset linkage
  const sectionManifestKeys = {
    frame: 'frames',
    scene: 'scenes',
    nameStyle: 'nameStyles',
    effect: 'effects',
    profileTheme: 'profileThemes',
    appTheme: 'appThemes',
    patchNote: 'patchNotes',
    announcement: 'announcements',
    cameraBackground: 'cameraBackgrounds',
    expression: 'expressions',
    game: 'games',
  }

  for (const section of PORTAL_SECTIONS) {
    state = await adminOp('portalItemSave', {
      section,
      label: `Test ${section}`,
      group: 'Launch Drop',
      config: { sample: section, version: 1 },
      assetId: section === 'frame' ? svgAsset.id : section === 'cameraBackground' ? pngAsset.id : '',
      vip: false,
      enabled: true,
      isNew: true,
      newUntil: Date.now() + 60_000,
    })
  }

  // Add an expired announcement & future announcement (excluded from manifest) and an expired isNew item
  await adminOp('portalItemSave', {
    id: 'ann_expired',
    section: 'announcement',
    label: 'Old Banner',
    config: { body: 'expired', expiresAt: Date.now() - 5000 },
    enabled: true,
  })
  await adminOp('portalItemSave', {
    id: 'ann_future',
    section: 'announcement',
    label: 'Scheduled Banner',
    config: { body: 'later', startsAt: Date.now() + 60_000 },
    enabled: true,
  })
  await adminOp('portalItemSave', {
    id: 'item_expired_new',
    section: 'expression',
    label: 'Older Sticker',
    config: { kind: 'sticker' },
    isNew: true,
    newUntil: Date.now() - 1000,
  })
  await adminOp('portalItemSave', {
    id: 'item_disabled',
    section: 'game',
    label: 'Hidden Game',
    config: { exe: 'hidden.exe' },
    enabled: false,
  })

  // Validate config > 32 KiB rejected
  await adminOp(
    'portalItemSave',
    { section: 'appTheme', label: 'Too Big', config: { blob: 'x'.repeat(35000) } },
    400,
  )

  const pubManifestRes = await httpsFetch(port, tls.cert, '/portal/manifest')
  assert.equal(pubManifestRes.status, 200)
  const pubManifest = JSON.parse(pubManifestRes.text)
  for (const section of PORTAL_SECTIONS) {
    const key = sectionManifestKeys[section]
    assert.ok(Array.isArray(pubManifest[key]), `Missing manifest array ${key}`)
    assert.ok(
      pubManifest[key].some((item) => item.label === `Test ${section}` && item.group === 'Launch Drop' && item.isNew === true),
      `Missing active item in ${key}`,
    )
  }
  // Expired & future announcements excluded from public manifest
  assert.equal(pubManifest.announcements.some((a) => a.id === 'ann_expired' || a.id === 'ann_future'), false)
  // Expired isNew computes to false
  const olderSticker = pubManifest.expressions.find((e) => e.id === 'item_expired_new')
  assert.ok(olderSticker)
  assert.equal(olderSticker.isNew, false)
  // Disabled game excluded from public manifest
  assert.equal(pubManifest.games.some((g) => g.id === 'item_disabled'), false)
  // Linked assetUrl populated
  const frameItem = pubManifest.frames.find((f) => f.label === 'Test frame')
  assert.equal(frameItem.assetId, svgAsset.id)
  assert.equal(frameItem.assetUrl, '/portal/asset/' + svgAsset.id)

  // A scheduled announcement is pushed to open clients when it starts and again when it ends
  const live = async () =>
    JSON.parse((await httpsFetch(port, tls.cert, '/portal/manifest')).text).announcements.some(
      (a) => a.id === 'ann_soon',
    )
  const soon = Date.now() + 900
  const { revision: planned } = await adminOp('portalItemSave', {
    id: 'ann_soon',
    section: 'announcement',
    label: 'Starting soon',
    config: { body: 'now', startsAt: soon, expiresAt: soon + 900 },
    enabled: true,
  })
  assert.equal(await live(), false)
  await waitWsEvent(ws, 'portal', (e) => e.revision === planned + 1)
  assert.ok(Date.now() >= soon)
  assert.equal(await live(), true)
  await waitWsEvent(ws, 'portal', (e) => e.revision === planned + 2)
  assert.ok(Date.now() >= soon + 900)
  assert.equal(await live(), false)

  // toggleItemNew turns NEW badge off and back on
  const revToggle = planned + 3
  pushP = waitWsEvent(ws, 'portal', (e) => e.revision === revToggle)
  await adminOp('portalItemToggleNew', { id: frameItem.id, isNew: false, newUntil: 0 })
  await pushP
  let updatedManifest = JSON.parse((await httpsFetch(port, tls.cert, '/portal/manifest')).text)
  assert.equal(updatedManifest.frames.find((f) => f.id === frameItem.id).isNew, false)

  await adminOp('portalItemToggleNew', { id: frameItem.id, isNew: true, newUntil: Date.now() + 120_000 })
  updatedManifest = JSON.parse((await httpsFetch(port, tls.cert, '/portal/manifest')).text)
  assert.equal(updatedManifest.frames.find((f) => f.id === frameItem.id).isNew, true)

  // Asset deletion blocked while referenced by frameItem, succeeds once item is deleted
  await adminOp('portalAssetDelete', { id: svgAsset.id }, 409)
  await adminOp('portalItemDelete', { id: frameItem.id })
  await adminOp('portalAssetDelete', { id: svgAsset.id })
  assert.equal((await httpsFetch(port, tls.cert, svgAsset.assetUrl)).status, 404)

  // Re-upload SVG asset for gateway test below
  const svgAsset2 = await adminOp('portalAssetUpload', {
    mime: 'image/svg+xml',
    data: Buffer.from(rawSvg, 'utf8').toString('base64'),
  })

  // 5. Customization integration: 40-char Portal IDs & VIP Portal cosmetic enforcement + revokeStyle!
  const freeFrameId = 'p_portal_free_frame_40chars_abcdefghij01' // 40 chars!
  const vipFrameId = 'p_portal_vip_frame_40chars_klmnopqrst002' // 40 chars!
  const vipSceneId = 'p_portal_vip_scene_40chars_uvwxyz0123003' // 40 chars!
  const vipNameId = 'p_portal_vip_name_40chars_style012345004' // 40 chars!
  const vipEffectId = 'p_portal_vip_effect_40chars_fx0123456005' // 40 chars!
  assert.equal(freeFrameId.length, 40)
  assert.equal(vipFrameId.length, 40)
  assert.equal(vipSceneId.length, 40)
  assert.equal(vipNameId.length, 40)
  assert.equal(vipEffectId.length, 40)

  await adminOp('portalItemSave', { id: freeFrameId, section: 'frame', label: 'Free Portal Frame', vip: false })
  await adminOp('portalItemSave', { id: vipFrameId, section: 'frame', label: 'VIP Portal Frame', vip: true })
  await adminOp('portalItemSave', { id: vipSceneId, section: 'scene', label: 'VIP Portal Scene', vip: true })
  await adminOp('portalItemSave', { id: vipNameId, section: 'nameStyle', label: 'VIP Portal Name', vip: true })
  await adminOp('portalItemSave', { id: vipEffectId, section: 'effect', label: 'VIP Portal Effect', vip: true })

  // Non-VIP user CAN equip free 40-char Portal frame
  await userApi('profile', { decoration: freeFrameId }, 200)
  let memberState = await userApi('state', {}, 200)
  const meId = memberState.me
  assert.equal(memberState.users.find((u) => u.id === meId).decoration, freeFrameId)

  // Non-VIP user is BLOCKED (403) from equipping ANY VIP Portal cosmetic (frame, scene, nameStyle, effect)
  await userApi('profile', { decoration: vipFrameId }, 403)
  await userApi('profile', { scene: vipSceneId }, 403)
  await userApi('profile', { nameStyle: vipNameId }, 403)
  await userApi('profile', { effect: vipEffectId }, 403)

  // Grant VIP to member1 -> now CAN equip all 4 VIP 40-char Portal cosmetics!
  await adminOp('vip', { userId: meId, vip: true })
  await userApi(
    'profile',
    {
      decoration: vipFrameId,
      scene: vipSceneId,
      nameStyle: vipNameId,
      effect: vipEffectId,
    },
    200,
  )
  memberState = await userApi('state', {}, 200)
  let meUser = memberState.users.find((u) => u.id === meId)
  assert.equal(meUser.decoration, vipFrameId)
  assert.equal(meUser.scene, vipSceneId)
  assert.equal(meUser.nameStyle, vipNameId)
  assert.equal(meUser.effect, vipEffectId)

  // Revoke VIP -> revokeStyle + publicLook strip all 4 VIP Portal cosmetics!
  await adminOp('vip', { userId: meId, vip: false })
  memberState = await userApi('state', {}, 200)
  meUser = memberState.users.find((u) => u.id === meId)
  assert.equal(meUser.decoration, '')
  assert.equal(meUser.scene, '')
  assert.equal(meUser.nameStyle, '')
  assert.equal(meUser.effect, '')

  // Verify admin_log captured Portal mutations
  const dash = await adminOp('dashboard')
  assert.ok(dash.log.some((entry) => entry.operation === 'portalLaunchSettings'))
  assert.ok(dash.log.some((entry) => entry.operation === 'portalItemSave'))
  assert.ok(dash.log.some((entry) => entry.operation === 'portalAssetUpload'))

  // 6. Web gateway (`web/server.mjs`) proxies /portal/manifest and /portal/asset/:id (preserving SVG sandbox CSP!)
  const webRoot = join(dir, 'web-root')
  const hostDir = join(dir, 'web-host')
  mkdirSync(webRoot)
  mkdirSync(hostDir)
  writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>Lucid</title>')
  writeFileSync(join(hostDir, 'host.json'), JSON.stringify({ host: '127.0.0.1', port, pin: tls.pin }))
  writeFileSync(join(hostDir, 'server.crt'), tls.cert)

  const gwPort = await freePort()
  const gw = spawn(process.execPath, ['web/server.mjs'], {
    env: {
      ...process.env,
      PORT: String(gwPort),
      HOST: '127.0.0.1',
      LUCID_WEB_ROOT: webRoot,
      LUCID_HOST_DIR: hostDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  children.push(gw)
  let gwOut = ''
  gw.stdout.setEncoding('utf8')
  gw.stdout.on('data', (c) => (gwOut += c))
  while (!gwOut.includes('Lucid web on')) {
    if (gw.exitCode !== null) throw new Error('Web gateway exited prematurely')
    await new Promise((r) => setTimeout(r, 40))
  }

  const gwManifest = await httpFetch(gwPort, '/portal/manifest')
  assert.equal(gwManifest.status, 200)
  assert.equal(gwManifest.headers['cache-control'], 'no-cache')
  assert.ok(gwManifest.headers.etag?.startsWith('"portal-'))
  assert.equal(JSON.parse(gwManifest.text).frames.some((f) => f.id === freeFrameId), true)

  const gwManifest304 = await httpFetch(gwPort, '/portal/manifest', {
    headers: { 'If-None-Match': gwManifest.headers.etag },
  })
  assert.equal(gwManifest304.status, 304)

  const gwPng = await httpFetch(gwPort, pngAsset.assetUrl)
  assert.equal(gwPng.status, 200)
  assert.equal(gwPng.headers['content-type'], 'image/png')
  assert.deepEqual(gwPng.body, pngBytes)

  const gwSvg = await httpFetch(gwPort, svgAsset2.assetUrl)
  assert.equal(gwSvg.status, 200)
  assert.equal(gwSvg.headers['content-type'], 'image/svg+xml')
  assert.match(gwSvg.headers['content-security-policy'], /\bsandbox\b/)
  assert.match(gwSvg.headers['content-security-policy'], /frame-ancestors 'none'/)

  // Invalid portal subpath is NOT proxied and returns 404
  assert.equal((await httpFetch(gwPort, '/portal/unknown')).status, 404)

  // 7. Persistence across server restart (no re-seeding or revision reset)
  const revBeforeRestart = JSON.parse(gwManifest.text).revision
  ws.terminate()
  gw.kill()
  await closeServer(app)

  app = start(config)
  await once(app, 'listening')
  servers.push(app)
  port = app.address().port

  const afterRestart = JSON.parse((await httpsFetch(port, tls.cert, '/portal/manifest')).text)
  assert.equal(afterRestart.revision, revBeforeRestart)
  assert.equal(afterRestart.launch.mode, 'sequential')
  assert.equal(afterRestart.launch.intervalMs, 2400)
  assert.ok(afterRestart.frames.some((f) => f.id === freeFrameId))
})
