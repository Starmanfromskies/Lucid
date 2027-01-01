// A media node has no chat DB, owner password or signing key.
import { createServer } from 'node:https'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { WebSocket } from 'ws'
import { livekit } from './livekit.mjs'
import { serveUpdate } from './index.mjs'
import { edgeTransport } from './relay.mjs'
import { usage } from './fleet.mjs'
import { createUpdateSync, resolveReleasePublicKey } from './updateSync.mjs'
import { createNodeTraffic } from './traffic.mjs'

function normalizeCoreEntry(entry) {
  if (!entry || typeof entry !== 'object') return null
  const host = typeof entry.host === 'string' ? entry.host.trim() : ''
  const port = Number(entry.port)
  const target =
    typeof entry.target === 'string' && entry.target.trim()
      ? entry.target.trim()
      : host
        ? port && port !== 443
          ? `${host}:${port}`
          : host
        : ''
  if (!target) return null
  let ca = ''
  const rawCert = entry.ca ?? entry.cert
  if (typeof rawCert === 'string' && rawCert.trim()) {
    if (rawCert.includes('-----BEGIN')) ca = rawCert
    else {
      try {
        ca = readFileSync(rawCert.trim(), 'utf8')
      } catch {}
    }
  } else if (Buffer.isBuffer(rawCert)) {
    ca = rawCert.toString('utf8')
  }
  if (!ca) return null
  return { target, ca }
}

function dedupeCores(primary, extras) {
  const seen = new Set([primary.target])
  const list = [primary]
  for (const item of extras) {
    const norm = normalizeCoreEntry(item)
    if (!norm || seen.has(norm.target)) continue
    seen.add(norm.target)
    list.push(norm)
  }
  return list
}

export function startNode(config) {
  const pending = new Map()
  let serial = 0,
    ws,
    retry,
    closed = false,
    ready = false

  const primaryCore = {
    target: config.CORE,
    ca: readFileSync(config.CORE_CERT, 'utf8'),
  }
  const fallbacksPath =
    config.CORE_FALLBACKS_FILE || (config.UPDATES ? join(config.UPDATES, '..', 'core-fallbacks.json') : '')

  const initialExtras = []
  if (config.CORE_FALLBACKS) {
    try {
      const parsed =
        typeof config.CORE_FALLBACKS === 'string' ? JSON.parse(config.CORE_FALLBACKS) : config.CORE_FALLBACKS
      if (Array.isArray(parsed)) initialExtras.push(...parsed)
    } catch {}
  }
  if (fallbacksPath && existsSync(fallbacksPath)) {
    try {
      const saved = JSON.parse(readFileSync(fallbacksPath, 'utf8'))
      if (Array.isArray(saved)) initialExtras.push(...saved)
    } catch {}
  }

  let coreTargets = dedupeCores(primaryCore, initialExtras)
  let coreIndex = 0
  let consecutiveFailures = 0
  const activeCore = () => coreTargets[coreIndex] || primaryCore

  const nodeTraffic = createNodeTraffic({
    stateFile:
      config.TRAFFIC_STATE_FILE !== undefined
        ? config.TRAFFIC_STATE_FILE
        : config.UPDATES
          ? join(config.UPDATES, '..', 'traffic-state.json')
          : '',
  })
  nodeTraffic.start()

  let syncOrigin = null
  const updateSync = createUpdateSync({
    folder: config.UPDATES,
    releasePublicKey: resolveReleasePublicKey(config),
    getOrigin: () => syncOrigin,
    serveDisk: serveUpdate,
    intervalMs: Number(config.UPDATE_SYNC_INTERVAL_MS || 300000),
    manifestTtlMs: Number(config.UPDATE_MANIFEST_TTL_MS || 60000),
    onTraffic: (rx, tx) => nodeTraffic.record('updates', rx, tx),
  })
  updateSync.start()

  const rtc = livekit(
    config,
    {
      voiceAccess(uid, cid, login) {
        if (ws?.readyState !== 1 || !ready) return false
        const request = ++serial
        return new Promise((resolve) => {
          const timer = setTimeout(() => {
            pending.delete(request)
            resolve(false)
          }, 5000)
          timer.unref()
          pending.set(request, (allowed) => {
            clearTimeout(timer)
            pending.delete(request)
            resolve(allowed)
          })
          ws.send(JSON.stringify({ type: 'access', uid, cid, login, request }))
        })
      },
      streamStopped(uid, cid, { height, mbps }) {
        if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'streamStopped', uid, cid, height, mbps }))
      },
    },
    (rx, tx) => nodeTraffic.record('media', rx, tx),
  )
  let connected = false,
    turn = 0
  const relay = edgeTransport(
    config,
    () => connected && ws?.readyState === 1,
    activeCore,
    (rx, tx) => nodeTraffic.record('relay', rx, tx),
  )

  function updateFallbacks(cores) {
    if (!Array.isArray(cores)) return
    const candidates = cores.filter((c) => c && c.host && c.cert)
    const current = activeCore()
    const onPrimary = current.target === primaryCore.target
    if (onPrimary) {
      coreTargets = dedupeCores(primaryCore, candidates)
      coreIndex = 0
      if (fallbacksPath && (coreTargets.length > 1 || existsSync(fallbacksPath))) {
        try {
          const persisted = coreTargets.slice(1).map((c) => ({ target: c.target, cert: c.ca }))
          writeFileSync(fallbacksPath, JSON.stringify(persisted, null, 2))
        } catch {}
      }
      return
    }
    const existing = coreTargets.slice(1).map((c) => ({ target: c.target, cert: c.ca }))
    coreTargets = dedupeCores(primaryCore, [
      { target: current.target, cert: current.ca },
      ...candidates,
      ...existing,
    ])
    const idx = coreTargets.findIndex((c) => c.target === current.target)
    coreIndex = idx >= 0 ? idx : 0
  }

  function link() {
    if (closed) return
    const targetCore = activeCore()
    const socket = (ws = new WebSocket('wss://' + targetCore.target + '/node', {
      ca: targetCore.ca,
      headers: { Authorization: 'Bearer ' + config.LK_SECRET },
      handshakeTimeout: 8000,
      maxPayload: 256 * 1024,
    }))
    let last = Date.now(),
      acked = false,
      timer
    function check(port) {
      return new Promise((resolve) => {
        const probe = connect(Number(port), '127.0.0.1')
        const finish = (ok) => {
          probe.destroy()
          resolve(ok)
        }
        probe
          .setTimeout(1800, () => finish(false))
          .once('error', () => finish(false))
          .once('connect', () => finish(true))
      })
    }
    async function report() {
      try {
        if (last < Date.now() - 25000) return socket.terminate()
        const [ok, forward] = await Promise.all([
          check(config.LK_PORT || 7880),
          config.TURN_PORT && check(config.TURN_PORT),
        ])
        if (socket.readyState !== 1 || ws !== socket) return
        turn = forward ? Number(config.TURN_PORT) : 0
        ready = ok
        let stats = {}
        try {
          stats = usage(config.UPDATES)
        } catch {}
        socket.send(
          JSON.stringify({
            type: 'report',
            ready,
            relay: 1,
            turn,
            stats,
            sync: updateSync.status(),
            traffic: nodeTraffic.snapshot(),
          }),
        )
      } catch {}
    }
    socket.on('open', () => {
      report()
      timer = setInterval(report, 8000)
      timer.unref()
    })
    socket.on('message', (raw) => {
      try {
        const m = JSON.parse(raw)
        if (m.type === 'ack') {
          last = Date.now()
          acked = true
          consecutiveFailures = 0
          connected = m.relay === 1
        } else if (m.type === 'syncConfig') {
          syncOrigin = m.updateOrigin || null
          updateSync.setOrigin(syncOrigin)
          if (typeof m.releasePublicKey === 'string' && m.releasePublicKey) {
            updateSync.setReleasePublicKey(m.releasePublicKey)
          }
          updateSync.syncNow().catch(() => {})
        } else if (m.type === 'syncNow') {
          updateSync.syncNow(true).catch(() => {})
        } else if (m.type === 'cores') {
          updateFallbacks(m.cores)
        } else if (m.type === 'kick') rtc.kick(m.uid, [m.cid])
        else if (m.type === 'kickAll') void rtc.kickAll(m.uid, m.except)
        else if (m.type === 'close') rtc.closeRoom(m.cid)
        else if (m.type === 'refresh') void rtc.refresh()
        else
          pending.get(m.request)?.(
            // A fallback core may not know this member yet, so only the first core can end a call.
            m.denied === true && coreIndex === 0 ? null : m.allowed === true && { grant: m.grant },
          )
      } catch {
        socket.terminate()
      }
    })
    socket.on('error', () => socket.terminate())
    socket.on('close', () => {
      clearInterval(timer)
      ready = false
      connected = false
      relay.stop()
      for (const finish of pending.values()) finish(false)
      if (!acked) {
        consecutiveFailures++
        if (consecutiveFailures >= 3 && coreTargets.length > 1) {
          coreIndex = (coreIndex + 1) % coreTargets.length
          consecutiveFailures = 0
        }
      }
      if (!closed) {
        retry = setTimeout(link, Number(config.CORE_RETRY_MS || 4000))
        retry.unref()
      }
    })
  }
  const server = createServer(
    { key: readFileSync(config.TLS_KEY), cert: readFileSync(config.TLS_CERT) },
    async (req, res) => {
      const path = req.url.split('?')[0]
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Cache-Control', 'no-store')
      try {
        if (['GET', 'HEAD'].includes(req.method)) {
          if (path === '/health') {
            const payload = JSON.stringify({
              ok: ready,
              relay: connected,
              turn: connected && !!turn,
              core: activeCore().target,
              sync: updateSync.status(),
            })
            if (req.method !== 'HEAD') nodeTraffic.record('chat', 0, Buffer.byteLength(payload))
            return res
              .writeHead(ready || connected ? 200 : 503, {
                'Content-Type': 'application/json; charset=utf-8',
              })
              .end(payload)
          }
          if (/^\/rtc(?:\/v1)?(?:\/validate)?$/.test(path)) return rtc.validate(req, res)
          const update =
            /^\/updates\/((?:admin-|linux-)?latest\.json|[A-Za-z0-9._-]+\.(?:exe|AppImage|deb))$/.exec(path)
          if (update) return await updateSync.serve(req, res, update[1])
        }
      } catch {
        if (res.headersSent) return res.destroy()
      }
      res.writeHead(404).end()
    },
  )
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy())
    if (req.url === '/relay') return relay.forward(req, socket, head)
    if (/^\/rtc(?:\/v1)?$/.test(req.url.split('?')[0]))
      rtc.upgrade(req, socket, head).catch(() => socket.destroy())
    else socket.destroy()
  })
  const origClose = server.close.bind(server)
  server.close = (cb) => {
    closed = true
    rtc.stop()
    updateSync.stop()
    nodeTraffic.stop()
    relay.stop()
    clearTimeout(retry)
    ws?.terminate()
    server.closeAllConnections?.()
    return origClose(cb)
  }
  server.on('close', () => {
    closed = true
    rtc.stop()
    updateSync.stop()
    nodeTraffic.stop()
    relay.stop()
    clearTimeout(retry)
    ws?.terminate()
  })
  link()
  return server.listen(Number(config.PORT ?? 443), config.HOST || '0.0.0.0')
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startNode(process.env)
