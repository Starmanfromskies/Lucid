import { turnAccess } from './relay.mjs'
import { X509Certificate } from 'node:crypto'
import { readFileSync, statfsSync } from 'node:fs'
import { request as httpsRequest } from 'node:https'
import { freemem, totalmem, uptime, loadavg, cpus } from 'node:os'
import { isIP, isIPv4 } from 'node:net'

export function usage(path) {
  const { blocks, bavail, bsize } = statfsSync(path)
  let rx = 0,
    tx = 0
  try {
    for (const line of readFileSync('/proc/net/dev', 'utf8').trim().split('\n').slice(2)) {
      const [nic, rest] = line.split(':')
      if (nic.trim() === 'lo') continue
      const fields = rest.trim().split(/\s+/)
      rx += Number(fields[0])
      tx += Number(fields[8])
    }
  } catch {
    rx = null
    tx = null
  }
  return {
    rx,
    tx,
    memory: totalmem() - freemem(),
    ram: totalmem(),
    disk: blocks * bsize,
    free: bavail * bsize,
    load: loadavg()[0],
    cores: cpus().length,
    uptime: uptime(),
  }
}

export function bestRoute(candidates, samples, preferred) {
  const cost = (n) =>
    samples.map((p) => p?.[n.id]).map((v) => (Number.isFinite(v) && v >= 0 && v < 10000 ? v : Infinity))
  const score = (n) => Math.max(...cost(n))
  return candidates
    .filter((n) => Number.isFinite(score(n)))
    .sort(
      (a, b) => Number(b.id === preferred) - Number(a.id === preferred) || score(a) - score(b) || a.id - b.id,
    )[0]
}

const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const validHost = (host) => isIPv4(host) || DOMAIN_RE.test(host)

function certPort(certObj, fallback = 443) {
  try {
    const m = /URI:https:\/\/[^:,\s]+:(\d+)/i.exec(certObj?.subjectAltName || '')
    if (m) {
      const p = Number(m[1])
      if (Number.isInteger(p) && p >= 1 && p <= 65535) return p
    }
  } catch {}
  return fallback
}

function certFirstHost(certObj) {
  try {
    const san = certObj?.subjectAltName || ''
    const ip = /IP Address:([^,\s]+)/i.exec(san)?.[1]
    if (ip) return ip
    const dns = /DNS:([^,\s]+)/i.exec(san)?.[1]
    if (dns) return dns
  } catch {}
  return ''
}

export function fleet({ db, get, run, all, events, requireValue: check, config, id, text, traffic }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS nodes(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT,host TEXT UNIQUE,cert TEXT,lk TEXT UNIQUE,secret TEXT,enabled INTEGER DEFAULT 1,updates INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS routes(serverId INTEGER PRIMARY KEY REFERENCES servers ON DELETE CASCADE,nodeId INTEGER);
    CREATE TABLE IF NOT EXISTS fleet_settings(key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS cores(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      host TEXT UNIQUE NOT NULL,
      port INTEGER DEFAULT 443,
      syncHost TEXT DEFAULT '',
      syncPort INTEGER DEFAULT 0,
      cert TEXT NOT NULL,
      priority INTEGER DEFAULT 100,
      region TEXT DEFAULT '',
      enabled INTEGER DEFAULT 1,
      updates INTEGER DEFAULT 0
    );
  `)
  for (const col of ["region TEXT DEFAULT ''", "syncHost TEXT DEFAULT ''", 'syncPort INTEGER DEFAULT 0']) {
    try {
      db.exec(`ALTER TABLE nodes ADD COLUMN ${col}`)
    } catch {}
  }

  function getSetting(k, def = '') {
    const row = get('SELECT value FROM fleet_settings WHERE key=?', k)
    return row ? row.value : def
  }
  function setSetting(k, v) {
    run('INSERT OR REPLACE INTO fleet_settings(key,value) VALUES(?,?)', k, String(v ?? ''))
  }

  // Migrate legacy nodes.updates=1 into fleet_settings once if not initialized.
  if (!get('SELECT value FROM fleet_settings WHERE key=?', 'update_origin_kind')) {
    const legacy = get('SELECT id FROM nodes WHERE updates=1 AND enabled=1 LIMIT 1')
    if (legacy) {
      setSetting('update_origin_kind', 'node')
      setSetting('update_origin_id', String(legacy.id))
    }
  }

  let primaryCert = ''
  let primaryCertObj = null
  let primaryPin = ''
  if (config?.TLS_CERT) {
    try {
      primaryCert = readFileSync(config.TLS_CERT, 'utf8')
      primaryCertObj = new X509Certificate(primaryCert)
      primaryPin = primaryCertObj.fingerprint256
    } catch {}
  }

  let desktopHost = ''
  try {
    const raw = readFileSync(new URL('../desktop/host.json', import.meta.url), 'utf8')
    const parsed = JSON.parse(raw)
    if (typeof parsed?.host === 'string') desktopHost = parsed.host.trim()
  } catch {}

  function primaryHost() {
    if (config?.CORE_HOST && String(config.CORE_HOST).trim()) return String(config.CORE_HOST).trim()
    if (
      desktopHost &&
      primaryCertObj &&
      (isIPv4(desktopHost) ? primaryCertObj.checkIP(desktopHost) : primaryCertObj.checkHost(desktopHost))
    ) {
      return desktopHost
    }
    if (config?.HOST && config.HOST !== '0.0.0.0' && config.HOST !== '::') return config.HOST
    const fromCert = certFirstHost(primaryCertObj)
    if (fromCert) return fromCert
    return desktopHost || '127.0.0.1'
  }

  function primaryPort() {
    const livePort = events?.port?.()
    if (Number.isInteger(livePort) && livePort > 0) return livePort
    const configured = Number(config?.CORE_PORT ?? config?.PORT)
    if (Number.isInteger(configured) && configured > 0) return configured
    return 443
  }

  function coreName() {
    return getSetting('core_name', 'Core') || 'Core'
  }

  function primaryCore() {
    return { id: 0, name: coreName(), online: true }
  }

  const peers = new Map(),
    rooms = new Map(),
    coreHealth = new Map(),
    activeProbes = new Set()

  let closed = false

  function nodes() {
    return [
      primaryCore(),
      ...all('SELECT id,name,host,enabled,region,syncHost,syncPort FROM nodes').map((n) => ({
        ...n,
        region: n.region || '',
        syncHost: n.syncHost || '',
        syncPort: Number(n.syncPort) || 0,
        online: !!peers.get(n.id)?.ready,
        relay: !!peers.get(n.id)?.relay,
        turn: !!peers.get(n.id)?.turn,
      })),
    ]
  }
  function publicNodes() {
    return nodes().filter((n) => !n.id || n.enabled)
  }
  function directory() {
    return { nodes: all('SELECT host,cert,updates FROM nodes WHERE enabled=1') }
  }

  function updateOriginInfo() {
    const kind = getSetting('update_origin_kind', 'core')
    const oid = Number(getSetting('update_origin_id', '0')) || 0
    if (kind === 'node' && oid > 0) {
      const row = get('SELECT id,name,host,cert,region,syncHost,syncPort,enabled FROM nodes WHERE id=?', oid)
      if (row && row.enabled) {
        let certObj = null
        try {
          certObj = new X509Certificate(row.cert)
        } catch {}
        return {
          kind: 'node',
          id: row.id,
          name: row.name,
          host: row.host,
          port: certPort(certObj, 443),
          syncHost: row.syncHost || '',
          syncPort: Number(row.syncPort) || 0,
          cert: row.cert,
          pin: certObj?.fingerprint256 || '',
          region: row.region || '',
          self: false,
        }
      }
    }
    if (kind === 'core' && oid > 0) {
      const row = get(
        'SELECT id,name,host,port,syncHost,syncPort,cert,region,enabled FROM cores WHERE id=?',
        oid,
      )
      if (row && row.enabled) {
        let certObj = null
        try {
          certObj = new X509Certificate(row.cert)
        } catch {}
        return {
          kind: 'core',
          id: row.id,
          name: row.name,
          host: row.host,
          port: Number(row.port) || 443,
          syncHost: row.syncHost || '',
          syncPort: Number(row.syncPort) || 0,
          cert: row.cert,
          pin: certObj?.fingerprint256 || '',
          region: row.region || '',
          self: false,
        }
      }
    }
    return {
      kind: 'core',
      id: 0,
      name: coreName(),
      host: primaryHost(),
      port: primaryPort(),
      syncHost: getSetting('core_sync_host', ''),
      syncPort: Number(getSetting('core_sync_port', '0')) || 0,
      cert: primaryCert,
      pin: primaryPin,
      region: getSetting('core_region', ''),
      self: true,
    }
  }

  function updateOriginForCore() {
    return updateOriginInfo()
  }

  function getSyncOriginForPeer(nodeRow) {
    const info = updateOriginInfo()
    return {
      ...info,
      self: info.kind === 'node' && info.id === nodeRow.id,
    }
  }

  function directoryCores() {
    const origin = updateOriginInfo()
    const list = [
      {
        id: 0,
        primary: true,
        name: coreName(),
        host: primaryHost(),
        port: primaryPort(),
        cert: primaryCert,
        priority: 0,
        region: getSetting('core_region', ''),
        updates: origin.kind === 'core' && origin.id === 0 ? 1 : 0,
      },
      ...all(
        'SELECT id,name,host,port,cert,priority,region,updates FROM cores WHERE enabled=1 ORDER BY priority ASC, id ASC',
      ).map((c) => ({
        id: c.id,
        primary: false,
        name: c.name,
        host: c.host,
        port: Number(c.port) || 443,
        cert: c.cert,
        priority: Number(c.priority) || 100,
        region: c.region || '',
        updates: origin.kind === 'core' && origin.id === c.id ? 1 : 0,
      })),
    ]
    return list
  }

  function directoryV2() {
    const origin = updateOriginInfo()
    const trafficPriority = getSetting('traffic_priority', 'preferred-first')
    return {
      cores: directoryCores(),
      nodes: directory().nodes,
      updateOrigin: {
        kind: origin.kind,
        id: origin.id,
        name: origin.name,
        host: origin.host,
        port: origin.port,
        region: origin.region || '',
      },
      trafficPriority,
    }
  }

  function pushConfigToPeer(nid, socket) {
    if (!socket || socket.readyState !== 1) return
    const releasePublicKey = config?.RELEASE_PUBLIC_KEY || events?.releasePublicKey?.() || ''
    try {
      socket.send(
        JSON.stringify({
          type: 'syncConfig',
          updateOrigin: getSyncOriginForPeer({ id: nid }),
          releasePublicKey,
        }),
      )
      socket.send(
        JSON.stringify({
          type: 'cores',
          cores: directoryCores(),
        }),
      )
    } catch {}
  }

  function broadcastSyncConfig() {
    for (const [nid, peer] of peers) {
      pushConfigToPeer(nid, peer.socket)
    }
    try {
      events?.onUpdateOriginChange?.(updateOriginForCore())
    } catch {}
  }

  function probeCore(row) {
    return new Promise((resolve) => {
      if (closed) return resolve(null)
      const started = Date.now()
      const prev = coreHealth.get(row.id)
      let pin = ''
      try {
        pin = new X509Certificate(row.cert).fingerprint256.toUpperCase()
      } catch {}
      const dialHost = row.syncHost || row.host
      const dialPort = Number(row.syncPort) || Number(row.port) || 443
      const servername = row.host && !isIP(row.host) ? row.host : undefined

      let settled = false
      const finish = (entry) => {
        if (settled) return
        settled = true
        coreHealth.set(row.id, entry)
        resolve(entry)
      }

      const req = httpsRequest(
        {
          hostname: dialHost,
          port: dialPort,
          path: '/health',
          method: 'GET',
          agent: false,
          ca: row.cert,
          rejectUnauthorized: true,
          timeout: 2500,
          ...(servername ? { servername } : {}),
          checkServerIdentity(hostname, cert) {
            if (pin && (cert?.fingerprint256 || '').toUpperCase() === pin) return undefined
            return new Error('Core certificate pin mismatch')
          },
        },
        (res) => {
          let body = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => {
            if (body.length < 65536) body += chunk
          })
          res.on('end', () => {
            activeProbes.delete(req)
            const ms = Date.now() - started
            let data = null
            try {
              data = JSON.parse(body)
            } catch {}
            const ok = res.statusCode === 200 && data?.ok === true
            if (ok && data.traffic && typeof data.traffic === 'object') {
              try {
                traffic?.ingestRemote('core', row.id, data.traffic)
              } catch {}
            }
            finish({
              online: ok,
              ms,
              coreVersion: typeof data?.coreVersion === 'string' ? data.coreVersion : prev?.coreVersion || '',
              coreHash: typeof data?.coreHash === 'string' ? data.coreHash : prev?.coreHash || '',
              coreName: typeof data?.coreName === 'string' ? data.coreName : prev?.coreName || row.name,
              sync: data?.sync && typeof data.sync === 'object' ? data.sync : prev?.sync || null,
              checkedAt: Date.now(),
            })
          })
          res.on('error', () => {
            activeProbes.delete(req)
            finish({
              online: false,
              ms: null,
              coreVersion: prev?.coreVersion || '',
              coreHash: prev?.coreHash || '',
              coreName: prev?.coreName || row.name,
              sync: prev?.sync || null,
              checkedAt: Date.now(),
            })
          })
        },
      )
      activeProbes.add(req)
      req.once('close', () => activeProbes.delete(req))
      req.on('timeout', () => req.destroy(new Error('Probe timeout')))
      req.on('error', () => {
        activeProbes.delete(req)
        finish({
          online: false,
          ms: null,
          coreVersion: prev?.coreVersion || '',
          coreHash: prev?.coreHash || '',
          coreName: prev?.coreName || row.name,
          sync: prev?.sync || null,
          checkedAt: Date.now(),
        })
      })
      req.end()
    })
  }

  async function probeCores() {
    if (closed) return []
    const enabledCores = all('SELECT * FROM cores WHERE enabled=1')
    if (!enabledCores.length) return []
    return Promise.all(enabledCores.map((row) => probeCore(row)))
  }

  const probeTimer = setInterval(() => {
    if (closed) return
    try {
      const enabledCores = all('SELECT * FROM cores WHERE enabled=1')
      if (enabledCores.length) probeCores().catch(() => {})
    } catch {}
  }, 20000)
  probeTimer.unref()

  const knows = (secret) => !!get('SELECT 1 FROM nodes WHERE secret=? AND enabled=1', secret)
  function attach(socket, secret, access, streamStopped) {
    const row = get('SELECT id FROM nodes WHERE secret=? AND enabled=1', secret)
    if (!row) return socket.terminate()
    const nid = row.id
    peers.get(nid)?.socket.terminate()
    const peer = { socket, seen: Date.now(), ready: false, links: new Set(), sync: null }
    peers.set(nid, peer)
    const timer = setInterval(() => {
      if (Date.now() - peer.seen > 30000) socket.terminate()
    }, 10000)
    timer.unref()
    socket.on('close', () => {
      clearInterval(timer)
      for (const s of peer.links) s.destroy()
      if (peers.get(nid) === peer) {
        peers.delete(nid)
        events.changed()
      }
    })
    socket.on('message', (raw) => {
      if (peers.get(nid) !== peer) return
      try {
        const m = JSON.parse(raw)
        if (m.type === 'report') {
          const ready = m.ready === true
          peer.seen = Date.now()
          peer.stats = Object.fromEntries(
            ['rx', 'tx', 'memory', 'ram', 'disk', 'free', 'load', 'cores', 'uptime'].map((k) => [
              k,
              Number.isFinite(m.stats?.[k]) ? m.stats[k] : null,
            ]),
          )
          peer.sync = m.sync && typeof m.sync === 'object' ? m.sync : null
          if (m.traffic && typeof m.traffic === 'object') {
            try {
              traffic?.ingestRemote('node', nid, m.traffic)
            } catch {}
          }
          const relay = m.relay === 1
          const turn = relay && Number.isInteger(m.turn) && m.turn >= 18000 && m.turn < 30000 ? m.turn : 0
          if (ready !== peer.ready || relay !== peer.relay || turn !== peer.turn) {
            peer.relay = relay
            peer.turn = turn
            peer.ready = ready
            events.changed()
          }
          socket.send(JSON.stringify({ type: 'ack', relay: 1 }))
        } else if (m.type === 'access' && Number.isSafeInteger(m.uid) && Number.isSafeInteger(m.cid)) {
          const login = m.login === undefined ? undefined : String(m.login)
          const answer = access(m.uid, m.cid, nid, login)
          socket.send(
            JSON.stringify({
              request: m.request,
              allowed: !!answer,
              denied: answer === null,
              grant: answer?.grant,
            }),
          )
        } else if (m.type === 'streamStopped' && access(m.uid, m.cid, nid)) {
          streamStopped?.(m.uid, m.cid, { height: Number(m.height) || 0, mbps: Number(m.mbps) || 0 })
        }
      } catch {
        socket.close(1007)
      }
    })
    pushConfigToPeer(nid, socket)
  }
  function acceptRelay(secret, socket) {
    const row = get('SELECT id FROM nodes WHERE secret=? AND enabled=1', secret)
    const peer = row && peers.get(row.id)
    if (!peer?.relay || peer.socket.readyState !== 1 || peer.links.size >= 4096) return
    peer.links.add(socket)
    socket.once('close', () => peer.links.delete(socket))
    return row.id
  }
  function command(nid, data) {
    const socket = peers.get(nid)?.socket
    if (socket?.readyState === 1) socket.send(JSON.stringify(data))
  }
  // Gateways before 1.0.50 ignore this and apply a change when the member joins again.
  function refreshAccess() {
    for (const nid of peers.keys()) command(nid, { type: 'refresh' })
  }
  function moderate(uid, ids) {
    for (const cid of ids) {
      const room = rooms.get(cid)
      if (room?.node) command(room.node, { type: uid ? 'kick' : 'close', uid, cid })
      if (!uid) rooms.delete(cid)
      else {
        room?.members.delete(uid)
        room?.gateways.delete(uid)
      }
    }
  }
  /** The rooms this member was let into. */
  const roomsOf = (uid) => [...rooms].filter(([, room]) => room.members.has(uid)).map(([cid]) => cid)
  // Gateways before core 1.0.54 ignore this. They still get a kick for each room known here.
  function kickAll(uid, except) {
    for (const nid of peers.keys()) command(nid, { type: 'kickAll', uid, except })
  }
  function active(cid) {
    const room = rooms.get(cid)
    if (!room) return
    for (const [uid, until] of room.members)
      if (until < Date.now() && !events.inRoom?.(uid, cid)) {
        room.members.delete(uid)
        room.gateways.delete(uid)
      }
    if (room.members.size) return room
    rooms.delete(cid)
  }
  const route = (sid) => get('SELECT nodeId FROM routes WHERE serverId=?', sid)?.nodeId ?? -1
  function select(uid, c, pings, smart) {
    const existing = active(c.id)
    const candidates = publicNodes().filter((n) => n.online)
    let target
    const core = primaryCore()
    // Modern calls default to one shared SFU. Each participant can enter through
    // a different gateway without dividing the room into isolated conferences.
    const edges = smart && publicNodes().filter((n) => n.turn && n.id !== smart.avoid)
    const via =
      edges &&
      (edges.find((n) => n.id === smart.via) ||
        (smart.alternate || !Number.isFinite(pings?.[0]) ? bestRoute(edges, [pings], -1) : null))
    const preferred = c.serverId ? route(c.serverId) : -1
    const pinned = candidates.find((n) => n.id === preferred && Number.isFinite(pings?.[n.id]))
    if (
      smart &&
      (!existing ||
        existing.node === 0 ||
        !candidates.some((n) => n.id === existing.node && Number.isFinite(pings?.[n.id])) ||
        smart.alternate)
    ) {
      target = !existing && !smart.alternate && pinned ? pinned : core
      if (existing && existing.node !== target.id) {
        const old = existing.node
        existing.node = target.id
        events.moveCall(c.id, old, target.id)
      }
    } else if (existing) {
      target = candidates.find((n) => n.id === existing.node)
      const reachable = target && (!target.id || Number.isFinite(pings?.[target.id]))
      if (!reachable && c.type === 'dm' && pings) {
        // A network may have changed since the caller's last latency report.
        const other = c.a === uid ? c.b : c.a
        target = bestRoute(candidates, [pings, events.pings(other) ?? { 0: 0 }], -1)
        check(target, 'No common call server is reachable. Check the connection and retry.', 503)
        const old = existing.node
        existing.node = target.id
        events.moveCall(c.id, old, target.id)
      } else
        check(reachable, 'Cannot reach the active call server. Check your connection or update Lucid.', 409)
    } else if (pings) {
      const samples = [pings]
      if (c.type === 'dm') samples.push(events.pings(c.a === uid ? c.b : c.a) ?? { 0: 0 })
      target = bestRoute(candidates, samples, c.serverId ? route(c.serverId) : -1)
      check(target, 'No common call server is reachable. Check the connection and retry.', 503)
    } else target = core
    const room = existing ?? { node: target.id, members: new Map(), gateways: new Map() }
    room.members.set(uid, Date.now() + 30000)
    if (via && !target.id) room.gateways.set(uid, via.id)
    else room.gateways.delete(uid)
    rooms.set(c.id, room)
    const keys = target.id
      ? get('SELECT lk,secret FROM nodes WHERE id=?', target.id)
      : { lk: config.LK_KEY, secret: config.LK_SECRET }
    const turn =
      !target.id && via
        ? turnAccess(
            { ...get('SELECT host,secret FROM nodes WHERE id=?', via.id), port: peers.get(via.id).turn },
            uid,
            c.id,
          )
        : undefined
    return { ...keys, node: target.id, host: target.host, turn }
  }
  function allowed(uid, cid, nid) {
    const room = active(cid)
    return !!room && room.node === nid && room.members.has(uid)
  }
  function release(uid, cid, nid) {
    const room = rooms.get(cid)
    if (room && room.node === nid) {
      room.members.delete(uid)
      room.gateways.delete(uid)
    }
  }
  function assigned(cid) {
    return rooms.get(cid)?.node
  }
  function setRoute(sid, nid) {
    check(nid === -1 || publicNodes().some((n) => n.id === nid), 'Unknown call server.')
    run('INSERT OR REPLACE INTO routes VALUES(?,?)', sid, nid)
  }

  function parseOptionalSyncHost(val) {
    if (val == null || val === '') return ''
    const host = text(val, 253, 0).toLowerCase()
    if (!host) return ''
    check(validHost(host), 'Invalid sync domain or IPv4 address.')
    return host
  }
  function parsePort(val, fallback, allowZero = false) {
    if (val == null || val === '') return fallback
    const p = Number(val)
    check(
      Number.isInteger(p) && p >= (allowZero ? 0 : 1) && p <= 65535,
      allowZero ? 'Use port 0–65535.' : 'Use port 1–65535.',
    )
    return p
  }
  function parseCertForHost(rawCert, host) {
    let cert
    try {
      cert = new X509Certificate(rawCert)
    } catch {}
    check(
      cert && (isIPv4(host) ? cert.checkIP(host) : cert.checkHost(host)),
      'Certificate does not match the endpoint.',
    )
    return cert.toString()
  }

  function manage(action, b = {}) {
    if (action === 'nodeAdd') {
      const host = text(b.host, 253).toLowerCase()
      check(validHost(host), 'Invalid domain or IPv4 address.')
      check(!get('SELECT id FROM nodes WHERE host=?', host), 'This server already exists.')
      check(nodes().length <= 24, 'Server limit reached.')
      const certPem = parseCertForHost(b.cert, host)
      check(/^DC[a-f0-9]{20}$/.test(b.lk) && /^[a-f0-9]{64}$/.test(b.secret), 'Invalid media credentials.')
      const region = b.region != null ? text(b.region, 64, 0) : ''
      const syncHost = parseOptionalSyncHost(b.syncHost)
      const syncPort = parsePort(b.syncPort, 0, true)
      run(
        'INSERT INTO nodes(name,host,cert,lk,secret,region,syncHost,syncPort) VALUES(?,?,?,?,?,?,?,?)',
        text(b.name),
        host,
        certPem,
        b.lk,
        b.secret,
        region,
        syncHost,
        syncPort,
      )
      return
    }

    if (action === 'coreAdd') {
      const name = text(b.name)
      const host = text(b.host, 253).toLowerCase()
      check(validHost(host), 'Invalid domain or IPv4 address.')
      check(host !== primaryHost().toLowerCase(), 'This core is already the primary core.')
      check(!get('SELECT id FROM cores WHERE host=?', host), 'This core already exists.')
      check(all('SELECT id FROM cores').length < 11, 'Core server limit reached.')
      const port = parsePort(b.port, 443, false)
      const priority =
        b.priority == null || b.priority === ''
          ? 100
          : (() => {
              const p = Number(b.priority)
              check(Number.isInteger(p) && p >= 1 && p <= 10000, 'Use priority 1–10000.')
              return p
            })()
      const region = b.region != null ? text(b.region, 64, 0) : ''
      const syncHost = parseOptionalSyncHost(b.syncHost)
      const syncPort = parsePort(b.syncPort, 0, true)
      const certPem = parseCertForHost(b.cert, host)
      run(
        'INSERT INTO cores(name,host,port,syncHost,syncPort,cert,priority,region,enabled,updates) VALUES(?,?,?,?,?,?,?,?,1,0)',
        name,
        host,
        port,
        syncHost,
        syncPort,
        certPem,
        priority,
        region,
      )
      broadcastSyncConfig()
      probeCores().catch(() => {})
      return
    }

    if (action === 'coreRename') {
      const cid = b.coreId ?? b.id
      if (cid === 0) {
        setSetting('core_name', text(b.name))
        broadcastSyncConfig()
        return
      }
      const row = get('SELECT id FROM cores WHERE id=?', id(cid))
      check(row, 'Core not found.')
      run('UPDATE cores SET name=? WHERE id=?', text(b.name), cid)
      broadcastSyncConfig()
      return
    }

    if (action === 'coreUpdate') {
      const cid = b.coreId ?? b.id
      if (cid === 0) {
        if (b.name != null) setSetting('core_name', text(b.name))
        if (b.region != null) setSetting('core_region', text(b.region, 64, 0))
        if (b.syncHost != null) setSetting('core_sync_host', parseOptionalSyncHost(b.syncHost))
        if (b.syncPort != null) setSetting('core_sync_port', String(parsePort(b.syncPort, 0, true)))
        broadcastSyncConfig()
        return
      }
      const row = get('SELECT * FROM cores WHERE id=?', id(cid))
      check(row, 'Core not found.')
      const nextName = b.name != null ? text(b.name) : row.name
      const nextRegion = b.region != null ? text(b.region, 64, 0) : row.region || ''
      const nextPriority =
        b.priority != null && b.priority !== ''
          ? (() => {
              const p = Number(b.priority)
              check(Number.isInteger(p) && p >= 1 && p <= 10000, 'Use priority 1–10000.')
              return p
            })()
          : row.priority
      const nextPort = b.port != null ? parsePort(b.port, row.port || 443, false) : row.port
      const nextSyncHost = b.syncHost != null ? parseOptionalSyncHost(b.syncHost) : row.syncHost || ''
      const nextSyncPort = b.syncPort != null ? parsePort(b.syncPort, 0, true) : row.syncPort || 0
      const nextCert = b.cert != null ? parseCertForHost(b.cert, row.host) : row.cert
      run(
        'UPDATE cores SET name=?,region=?,priority=?,port=?,syncHost=?,syncPort=?,cert=? WHERE id=?',
        nextName,
        nextRegion,
        nextPriority,
        nextPort,
        nextSyncHost,
        nextSyncPort,
        nextCert,
        cid,
      )
      broadcastSyncConfig()
      probeCores().catch(() => {})
      return
    }

    if (action === 'coreToggle') {
      const cid = id(b.coreId ?? b.id)
      const row = get('SELECT * FROM cores WHERE id=?', cid)
      check(row, 'Core not found.')
      check(!row.updates, 'Switch the update origin first.')
      run('UPDATE cores SET enabled=NOT enabled WHERE id=?', cid)
      broadcastSyncConfig()
      return
    }

    if (action === 'coreRemove') {
      const cid = id(b.coreId ?? b.id)
      const row = get('SELECT * FROM cores WHERE id=?', cid)
      check(row, 'Core not found.')
      check(!row.updates, 'Switch the update origin first.')
      run('DELETE FROM cores WHERE id=?', cid)
      coreHealth.delete(cid)
      broadcastSyncConfig()
      return
    }

    if (action === 'setUpdateOrigin') {
      const kind = b.kind
      check(kind === 'core' || kind === 'node', 'Invalid update origin kind.')
      const rawId = b.id ?? (kind === 'core' ? b.coreId : b.nodeId)
      const tid = Number(rawId)
      check(Number.isSafeInteger(tid) && tid >= 0, 'Invalid server ID.')
      if (b.trafficPriority != null) {
        check(
          b.trafficPriority === 'preferred-first' || b.trafficPriority === 'nearest',
          'Invalid traffic priority.',
        )
      }
      if (kind === 'node') {
        check(tid > 0, 'Invalid server ID.')
        const row = get('SELECT * FROM nodes WHERE id=?', tid)
        check(row, 'Server not found.')
        check(row.enabled && peers.get(tid)?.ready, 'Server is offline.')
        run('UPDATE nodes SET updates=(id=?)', tid)
        run('UPDATE cores SET updates=0')
      } else if (tid > 0) {
        const row = get('SELECT * FROM cores WHERE id=?', tid)
        check(row, 'Core not found.')
        check(row.enabled, 'Core is disabled.')
        run('UPDATE nodes SET updates=0')
        run('UPDATE cores SET updates=(id=?)', tid)
      } else {
        run('UPDATE nodes SET updates=0')
        run('UPDATE cores SET updates=0')
      }
      setSetting('update_origin_kind', kind)
      setSetting('update_origin_id', String(tid))
      if (b.trafficPriority != null) setSetting('traffic_priority', b.trafficPriority)
      broadcastSyncConfig()
      return
    }

    if (action === 'setServerMeta') {
      const kind = b.kind
      check(kind === 'core' || kind === 'node', 'Invalid server kind.')
      const rawId = b.id ?? (kind === 'core' ? b.coreId : b.nodeId)
      const tid = Number(rawId)
      check(Number.isSafeInteger(tid) && tid >= 0, 'Invalid server ID.')
      if (kind === 'core') {
        return manage('coreUpdate', {
          coreId: tid,
          ...(b.region != null ? { region: b.region } : {}),
          ...(b.syncHost != null ? { syncHost: b.syncHost } : {}),
          ...(b.syncPort != null ? { syncPort: b.syncPort } : {}),
        })
      }
      const nid = id(tid)
      const row = get('SELECT * FROM nodes WHERE id=?', nid)
      check(row, 'Server not found.')
      const nextRegion = b.region != null ? text(b.region, 64, 0) : row.region || ''
      const nextSyncHost = b.syncHost != null ? parseOptionalSyncHost(b.syncHost) : row.syncHost || ''
      const nextSyncPort = b.syncPort != null ? parsePort(b.syncPort, 0, true) : row.syncPort || 0
      run(
        'UPDATE nodes SET region=?,syncHost=?,syncPort=? WHERE id=?',
        nextRegion,
        nextSyncHost,
        nextSyncPort,
        nid,
      )
      broadcastSyncConfig()
      return
    }

    if (action === 'syncUpdatesNow') {
      for (const peer of peers.values()) {
        if (peer.socket?.readyState === 1) {
          try {
            peer.socket.send(JSON.stringify({ type: 'syncNow' }))
          } catch {}
        }
      }
      return events?.syncUpdatesNow?.()
    }

    const nid = b.nodeId
    if (action === 'updates') {
      return manage('setUpdateOrigin', nid === 0 ? { kind: 'core', id: 0 } : { kind: 'node', id: id(nid) })
    }
    if (action === 'nodeRename' && nid === 0) {
      setSetting('core_name', text(b.name))
      broadcastSyncConfig()
      return
    }
    const row = get('SELECT * FROM nodes WHERE id=?', id(nid))
    check(row, 'Server not found.')
    if (action === 'nodeRename') {
      run('UPDATE nodes SET name=? WHERE id=?', text(b.name), nid)
    } else if (action === 'nodeToggle' || action === 'nodeRemove') {
      check(!row.updates, 'Switch the update origin first.')
      check(
        ![...rooms.keys()].some((cid) => {
          const r = active(cid)
          return r && (r.node === nid || [...r.gateways.values()].includes(nid))
        }),
        'Calls are still using this server.',
      )
      if (action === 'nodeRemove') run('DELETE FROM nodes WHERE id=?', nid)
      else run('UPDATE nodes SET enabled=NOT enabled WHERE id=?', nid)
      run('DELETE FROM routes WHERE nodeId=?', nid)
      peers.get(nid)?.socket.close()
      broadcastSyncConfig()
    } else check(false, 'Unknown operation.')
  }

  function report() {
    for (const cid of rooms.keys()) active(cid)
    const origin = updateOriginInfo()
    const trafficPriority = getSetting('traffic_priority', 'preferred-first')
    const nodesList = [
      {
        id: 0,
        name: coreName(),
        host: primaryHost(),
        port: primaryPort(),
        online: true,
        region: getSetting('core_region', ''),
        syncHost: getSetting('core_sync_host', ''),
        syncPort: Number(getSetting('core_sync_port', '0')) || 0,
        sync: events?.coreSync?.() ?? null,
        stats: usage(config.DB),
        updates: origin.kind === 'core' && origin.id === 0,
        connections: 0,
        calls: [...rooms.values()].filter((r) => r.node === 0).length,
      },
      ...all('SELECT id,name,host,enabled,region,syncHost,syncPort FROM nodes').map((n) => ({
        ...n,
        region: n.region || '',
        syncHost: n.syncHost || '',
        syncPort: Number(n.syncPort) || 0,
        online: !!peers.get(n.id)?.ready,
        relay: !!peers.get(n.id)?.relay,
        turn: !!peers.get(n.id)?.turn,
        sync: peers.get(n.id)?.sync ?? null,
        stats: peers.get(n.id)?.stats,
        updates: origin.kind === 'node' && origin.id === n.id,
        connections: peers.get(n.id)?.links.size ?? 0,
        calls: [...rooms.values()].filter((r) => r.node === n.id).length,
      })),
    ]

    const coresList = [
      {
        id: 0,
        primary: true,
        name: coreName(),
        host: primaryHost(),
        port: primaryPort(),
        syncHost: getSetting('core_sync_host', ''),
        syncPort: Number(getSetting('core_sync_port', '0')) || 0,
        priority: 0,
        region: getSetting('core_region', ''),
        enabled: 1,
        updates: origin.kind === 'core' && origin.id === 0,
        online: true,
        ms: 0,
        coreVersion: events?.coreVersion?.() || '',
        coreHash: events?.coreHash?.() || '',
        checkedAt: Date.now(),
        sync: events?.coreSync?.() ?? null,
      },
      ...all(
        'SELECT id,name,host,port,syncHost,syncPort,priority,region,enabled,updates FROM cores ORDER BY priority ASC, id ASC',
      ).map((c) => {
        const h = coreHealth.get(c.id)
        return {
          ...c,
          port: Number(c.port) || 443,
          syncHost: c.syncHost || '',
          syncPort: Number(c.syncPort) || 0,
          priority: Number(c.priority) || 100,
          region: c.region || '',
          primary: false,
          updates: origin.kind === 'core' && origin.id === c.id,
          online: !!h?.online,
          ms: h?.ms ?? null,
          coreVersion: h?.coreVersion || '',
          coreHash: h?.coreHash || '',
          checkedAt: h?.checkedAt || 0,
          sync: h?.sync ?? null,
        }
      }),
    ]

    return {
      nodes: nodesList,
      cores: coresList,
      updateOrigin: {
        kind: origin.kind,
        id: origin.id,
        name: origin.name,
        host: origin.host,
        port: origin.port,
        syncHost: origin.syncHost || '',
        syncPort: Number(origin.syncPort) || 0,
        region: origin.region || '',
        self: origin.self,
      },
      trafficPriority,
    }
  }

  return {
    select,
    allowed,
    roomsOf,
    kickAll,
    release,
    assigned,
    command,
    refreshAccess,
    moderate,
    knows,
    attach,
    acceptRelay,
    manage,
    report,
    route,
    setRoute,
    publicNodes,
    directory,
    directoryV2,
    updateOriginInfo,
    updateOriginForCore,
    coreName,
    probeCores,
    close() {
      closed = true
      clearInterval(probeTimer)
      for (const req of activeProbes) {
        try {
          req.destroy()
        } catch {}
      }
      activeProbes.clear()
      for (const p of peers.values()) p.socket.terminate()
    },
  }
}
