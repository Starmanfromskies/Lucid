import { createReadStream, createWriteStream, readFileSync } from 'node:fs'
import { open, unlink, stat } from 'node:fs/promises'
import { ingress } from './relay.mjs'
import { randomUUID, sign } from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { createServer } from 'node:https'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { WebSocketServer, WebSocket } from 'ws'
import { createStore, PICTURE_TOO_LARGE, RequestError } from './store.mjs'
import { livekit } from './livekit.mjs'
import { coreBundleHash, coreVersion } from './version.mjs'
import {
  ALL_BODY_BYTES,
  createLanes,
  createLimits,
  MAX_FILE_ANSWERS,
  MAX_SOCKETS,
  MAX_WAITING_SOCKETS,
  MEMBER_BODY_BYTES,
  watchStall,
} from './limits.mts'
import { isPictureName, tooLarge } from './pictures.mts'
import { createUpdateSync, resolveReleasePublicKey } from './updateSync.mjs'

const MAX_BODY = 12 * 1024 * 1024
// Coming back to the same voice room this soon counts as a reconnect, not a new entrance.
const voiceReturnMs = 20000
// A body without an end must not stay open for the two hours that a large upload may take.
const BODY_MS = 15 * 60000
// Pictures above this size are ordinary files for the app, which never opens them by itself.
const SHOWN_PICTURE = 50 * 1024 * 1024
const DISK_CHECK_BYTES = 32 * 1024 * 1024
// Connections that download an update at the same time, on a core or a gateway.
const MAX_UPDATE_DOWNLOADS = 1000
let updateDownloads = 0

// Bodies that are still arriving, by member. `charge` refuses what would fill the memory.
function bodyBudget() {
  const members = new Map()
  let total = 0
  return {
    charge(who, n) {
      const used = (members.get(who) ?? 0) + n
      if (used > MEMBER_BODY_BYTES) throw new RequestError('Too many uploads at the same time.', 429)
      if (total + n > ALL_BODY_BYTES) throw new RequestError('The server is busy. Try again soon.', 503)
      members.set(who, used)
      total += n
    },
    free(who, n) {
      total -= n
      const left = (members.get(who) ?? 0) - n
      if (left > 0) members.set(who, left)
      else members.delete(who)
    },
  }
}

async function readJson(req, limit, onBytes, budget, who) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
    throw new RequestError('Expected JSON.', 415)
  if (Number(req.headers['content-length']) > limit) throw new RequestError('Request too large.', 413)
  let length = 0
  let charged = 0
  const parts = []
  const stall = watchStall(() => req.destroy())
  const deadline = setTimeout(() => req.destroy(), BODY_MS).unref()
  try {
    for await (const chunk of req) {
      if ((length += chunk.length) > limit) throw new RequestError('Request too large.', 413)
      budget?.charge(who, chunk.length)
      charged += chunk.length
      stall.seen(chunk.length)
      parts.push(chunk)
    }
  } finally {
    stall.stop()
    clearTimeout(deadline)
    budget?.free(who, charged)
    if (length > 0 && typeof onBytes === 'function') onBytes(length)
  }
  try {
    const body = JSON.parse(Buffer.concat(parts).toString())
    if (body && typeof body === 'object' && !Array.isArray(body)) return body
  } catch {}
  throw new RequestError('Invalid JSON.')
}

// Writes an upload to disk. It ends when nothing arrives anymore or the disk runs low meanwhile.
async function receive(req, path, size, checkSpace, onBytes) {
  const out = createWriteStream(path, { flags: 'wx', mode: 0o600 })
  let problem = null
  const fail = (error) => {
    problem ??= error
    req.destroy(problem)
  }
  const stall = watchStall(() => fail(new RequestError('The upload stopped. Try again.', 408)))
  let sinceCheck = 0
  req.on('data', (chunk) => {
    stall.seen(chunk.length)
    if ((sinceCheck += chunk.length) < DISK_CHECK_BYTES) return
    sinceCheck = 0
    checkSpace().catch(fail)
  })
  try {
    await pipeline(req, out)
  } catch (error) {
    throw problem ?? error
  } finally {
    stall.stop()
    if (out.bytesWritten > 0) onBytes(out.bytesWritten)
  }
  if (out.bytesWritten !== size) throw new RequestError('Upload incomplete.')
}

async function refusePictureBomb(path, name, size) {
  if (!isPictureName(String(name)) || size > SHOWN_PICTURE) return
  const file = await open(path)
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(Math.min(size, 1024 * 1024)))
    if (tooLarge(buffer.subarray(0, bytesRead), size)) throw new RequestError(PICTURE_TOO_LARGE, 413)
  } finally {
    await file.close()
  }
}

function json(res, value = {}, status = 200, onSent) {
  const payload = JSON.stringify(value)
  if (typeof onSent === 'function') onSent(Buffer.byteLength(payload))
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(payload)
}

const zip = promisify(gzip)
// The state is large and repetitive. Compressing it saves about nine tenths of the traffic.
async function jsonZipped(req, res, value, onSent) {
  const payload = JSON.stringify(value)
  if (payload.length < 4096 || !/\bgzip\b/.test(req.headers['accept-encoding'] || ''))
    return json(res, value, 200, onSent)
  const packed = await zip(payload, { level: 1 })
  if (typeof onSent === 'function') onSent(packed.length)
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Encoding': 'gzip',
    'Content-Length': packed.length,
  })
  res.end(packed)
}

function etagMatches(ifNoneMatch, etag) {
  if (typeof ifNoneMatch !== 'string' || !ifNoneMatch.trim()) return false
  const trimmed = ifNoneMatch.trim()
  if (trimmed === '*') return true
  return trimmed
    .split(',')
    .map((part) => part.trim().replace(/^W\//i, ''))
    .includes(etag)
}

export async function serveUpdate(req, res, folder, name, onBytes) {
  const path = join(folder, name)
  const file = await stat(path).catch(() => null)
  if (!file?.isFile()) throw new RequestError('File not found.', 404)
  const installer = !name.endsWith('.json')
  const headers = { 'Content-Type': installer ? 'application/octet-stream' : 'application/json' }
  let start = 0,
    end = file.size - 1
  if (installer) headers['Accept-Ranges'] = 'bytes'
  const range = installer && req.method === 'GET' && /^bytes=(\d*)-(\d*)$/i.exec(req.headers.range || '')
  if (range) {
    if (range[1]) {
      start = Number(range[1])
      if (range[2]) end = Math.min(end, Number(range[2]))
    } else start = Math.max(0, file.size - Number(range[2]))
    if (start > end || start >= file.size) {
      res.writeHead(416, { ...headers, 'Content-Range': 'bytes */' + file.size }).end()
      return
    }
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + file.size
  }
  const sends = req.method !== 'HEAD' && file.size > 0
  if (res.destroyed) return
  if (sends && installer) {
    if (updateDownloads >= MAX_UPDATE_DOWNLOADS)
      throw new RequestError('Too many downloads right now. Try again in a minute.', 503)
    updateDownloads++
    res.once('close', () => updateDownloads--)
    // A reader that takes nothing for a minute has gone.
    res.setTimeout(60000, () => res.destroy())
  }
  res.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': end - start + 1 })
  if (!sends) return res.end()
  const stream = createReadStream(path, { start, end })
  if (typeof onBytes === 'function') stream.on('data', (chunk) => onBytes(chunk.length))
  res.on('close', () => stream.destroy())
  stream.on('error', () => res.destroy()).pipe(res)
}

export function start(config) {
  for (const key of ['DB', 'TLS_KEY', 'TLS_CERT', 'LK_KEY', 'LK_SECRET', 'UPDATES']) {
    if (!config[key]) throw Error('Missing configuration ' + key)
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false })
  const agents = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024, perMessageDeflate: false })
  const version = coreVersion()
  const bundleHash = coreBundleHash()
  const releasePublicKey = resolveReleasePublicKey(config)
  const limits = createLimits()
  const bodies = bodyBudget()
  const fileLane = createLanes(MAX_FILE_ANSWERS)
  let updateSync = null
  // Anyone may ask for this without an account, so the answer is kept for a moment.
  let portalAnswer = null
  let server = null
  function sendWs(ws, data) {
    const payload = typeof data === 'string' ? data : JSON.stringify(data)
    ws.send(payload)
    store.traffic.record('chat', 0, Buffer.byteLength(payload), ws.session?.userId ?? null)
  }
  // Returns the number of sockets that got the event. `only` limits it to these members.
  function broadcast(event, channelId, only) {
    const data = JSON.stringify(event)
    const len = Buffer.byteLength(data)
    let sent = 0
    for (const ws of wss.clients) {
      if (!ws.session || ws.session.expires <= Date.now() || ws.readyState !== WebSocket.OPEN) continue
      if (only && !only.has(ws.session.userId)) continue
      if (channelId && !store.access(ws.session.userId, channelId)) continue
      ws.send(data)
      sent++
      store.traffic.record('chat', 0, len, ws.session.userId)
    }
    return sent
  }
  // Every state event makes each client refetch its whole state. The first change
  // after a quiet period goes out at once. Further changes share one follow-up event
  // sent at the end of an interval. It starts at 50 ms and grows with the number of
  // clients that must reload, so a crowd cannot keep the core busy with reloads.
  const everyone = Symbol('everyone')
  let stateTimer = null
  let stateFor = null
  function sendState(audience) {
    const sent = broadcast({ type: 'state' }, undefined, audience === everyone ? undefined : audience)
    stateTimer = setTimeout(flushState, Math.min(3000, Math.max(50, sent * 5))).unref()
  }
  function flushState() {
    stateTimer = null
    if (!stateFor) return
    const audience = stateFor
    stateFor = null
    sendState(audience)
  }
  // `audience` is a Set of the members who can see the change. Without it everyone reloads.
  function changed(audience = everyone) {
    store.forgetCards()
    announce(audience)
  }
  function announce(audience) {
    if (!stateTimer) return sendState(audience)
    if (audience === everyone || stateFor === everyone) stateFor = everyone
    else stateFor = stateFor ? stateFor.union(audience) : audience
  }
  // Presence only: online, voice, game or music of one member.
  const changedFor = (userId) => announce(store.audience(userId))
  // Open chat sockets by member. Presence is read for every member in every state.
  const sockets = new Map()
  const none = new Set()
  // Entrance sounds belong to entering a voice room. Coming online or joining a server stays silent.
  // A dropped socket or a short media reconnect returns to the same room without a second entrance.
  const lastVoice = new Map()
  function leftVoice(ws) {
    if (ws.voice && ws.session)
      lastVoice.set(ws.session.userId, { voiceId: ws.voice.voiceId, at: Date.now() })
  }
  function returning(ws, channelId) {
    const { userId } = ws.session
    for (const other of wss.clients)
      if (other !== ws && other.session?.userId === userId && other.voice?.voiceId === channelId) return true
    const last = lastVoice.get(userId)
    return last?.voiceId === channelId && Date.now() - last.at < voiceReturnMs
  }
  function announceEntrance(userId, serverId, channelId) {
    const soundId = store.entranceSound(userId, serverId)
    if (!soundId) return
    const now = Date.now()
    const payload = JSON.stringify({ type: 'entrance', userId, serverId, channelId, soundId })
    const len = Buffer.byteLength(payload)
    for (const client of wss.clients) {
      if (
        !client.session ||
        client.session.userId === userId ||
        client.session.expires <= now ||
        client.readyState !== WebSocket.OPEN
      )
        continue
      if (!store.member(client.session.userId, serverId)) continue
      if (store.blocked(client.session.userId, userId)) continue
      client.send(payload)
      store.traffic.record('chat', 0, len, client.session.userId)
    }
  }
  const store = createStore(config, {
    changed,
    limits,
    portalChanged(revision) {
      portalAnswer = null
      broadcast({ type: 'portal', revision })
    },
    message(channelId, userId, messageId, action, meta) {
      broadcast({ type: 'messages', channelId, userId, messageId, action, ...(meta || {}) }, channelId)
    },
    // These members can now open more, or somebody they write to has new keys.
    keysChanged(users) {
      broadcast({ type: 'keys' }, undefined, users)
    },
    moveCall(cid, old, nodeId) {
      if (old) store.fleet.command(old, { type: 'close', cid })
      else rtc.closeRoom(cid)
      for (const ws of wss.clients)
        if (ws.voice?.voiceId === cid && ws.readyState === 1) {
          sendWs(ws, { type: 'moveCall', channelId: cid, nodeId })
        }
    },
    inRoom(uid, cid) {
      for (const ws of wss.clients)
        if (ws.session?.userId === uid && ws.voice?.voiceId === cid && ws.readyState === 1) return true
      return false
    },
    pings(uid) {
      for (const ws of wss.clients)
        if (ws.session?.userId === uid && ws.measured > Date.now() - 90000 && ws.readyState === 1)
          return ws.pings
    },
    deliver(uid, event) {
      let delivered = false
      for (const client of wss.clients) {
        if (
          !client.voiceActions ||
          client.session?.userId !== uid ||
          client.session.expires <= Date.now() ||
          client.readyState !== WebSocket.OPEN
        )
          continue
        if (event.type === 'moveVoice' && client.voice?.voiceId !== event.from) continue
        sendWs(client, event)
        delivered = true
      }
      return delivered
    },
    presence(uid) {
      let online = false,
        voice,
        game,
        listening
      for (const ws of sockets.get(uid) ?? none) {
        if (ws.readyState !== WebSocket.OPEN) continue
        online = true
        voice ??= ws.voice
        game ??= ws.game
        listening ??= ws.listening
      }
      return { online, voice, game, listening }
    },
    logout(hash) {
      for (const ws of wss.clients) if (ws.session?.hash === hash) ws.close(4001)
    },
    // The voice room that the chat socket of this session reports.
    voiceOf(hash) {
      for (const ws of wss.clients) if (ws.session?.hash === hash && ws.voice) return ws.voice.voiceId
    },
    kick(uid, channelIds) {
      for (const ws of wss.clients) {
        if (ws.session?.userId === uid && channelIds.includes(ws.voice?.voiceId)) {
          ws.voice = null
          if (ws.readyState === WebSocket.OPEN) sendWs(ws, { type: 'disconnected' })
        }
      }
      store.fleet.moderate(uid, channelIds)
      rtc.kick(uid, channelIds)
    },
    // Ends every call of this member, also one that their app keeps quiet about.
    endCalls(uid, except) {
      const known = new Set(store.fleet.roomsOf(uid))
      for (const ws of sockets.get(uid) ?? none) if (ws.voice) known.add(ws.voice.voiceId)
      known.delete(except)
      this.kick(uid, [...known])
      store.fleet.kickAll(uid, except)
      void rtc.kickAll(uid, except)
    },
    closeRooms(channelIds) {
      for (const ws of wss.clients) if (channelIds.includes(ws.voice?.voiceId)) ws.voice = null
      store.fleet.moderate(null, channelIds)
      for (const cid of channelIds) rtc.closeRoom(cid)
    },
    // A role, a subscription or a lock changed. Calls in progress follow at once.
    accessChanged,
    coreVersion: () => version,
    coreHash: () => bundleHash,
    coreSync: () => updateSync?.status() ?? null,
    releasePublicKey: () => releasePublicKey,
    port: () => server?.address?.()?.port || Number(config.CORE_PORT || config.PORT || 443),
    onUpdateOriginChange: () => {
      updateSync?.syncNow().catch(() => {})
    },
    syncUpdatesNow: () => updateSync?.syncNow(true),
  })
  store.traffic.start()
  updateSync = createUpdateSync({
    folder: config.UPDATES,
    releasePublicKey,
    getOrigin: () => store.fleet.updateOriginForCore(),
    serveDisk: serveUpdate,
    intervalMs: Number(config.UPDATE_SYNC_INTERVAL_MS || 300000),
    manifestTtlMs: Number(config.UPDATE_MANIFEST_TTL_MS || 60000),
    onTraffic: (rx, tx) => store.traffic.record('updates', rx, tx, null),
  })
  updateSync.start()
  // Null: may not be in this room at all. False: allowed, but not through this call server right now.
  // The sign-in is known only while someone connects. Gateways before core 1.0.55 do not send it.
  const access = (uid, cid, nid, login) =>
    !store.voiceAccess(uid, cid) || (login !== undefined && !store.callLogin(uid, login))
      ? null
      : store.fleet.allowed(uid, cid, nid) && { grant: store.callGrant(uid) }
  // Tells the member why their picture stopped.
  function streamStopped(uid, cid, grant) {
    const event = { type: 'streamStopped', channelId: cid, height: grant.height, mbps: grant.mbps }
    for (const ws of wss.clients)
      if (ws.session?.userId === uid && ws.readyState === WebSocket.OPEN) sendWs(ws, event)
  }
  const rtc = livekit(
    config,
    { voiceAccess: (uid, cid, login) => access(uid, cid, 0, login), streamStopped },
    (rx, tx, uid) => store.traffic.record('media', rx, tx, uid),
  )
  function accessChanged() {
    void rtc.refresh()
    store.fleet.refreshAccess()
  }
  const heartbeat = setInterval(() => {
    const now = Date.now()
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate()
      else if (ws.session?.expires <= now) ws.close(4001)
      else {
        ws.alive = false
        ws.ping()
      }
    }
    // Time ran out or a waiting subscription began.
    if (store.subscriptions.turned(now)) {
      changed()
      accessChanged()
    }
    const occupants = (cid) =>
      [...wss.clients].filter((ws) => ws.session && ws.voice?.voiceId === cid).map((ws) => ws.session.userId)
    if (store.addons.sweep(occupants, now)) changed()
    limits.sweep(now)
    for (const [uid, last] of lastVoice) if (now - last.at >= voiceReturnMs) lastVoice.delete(uid)
  }, 20000)
  heartbeat.unref()

  // An error in a handler of a socket would otherwise end the whole core.
  const guarded = (ws, handle) => (value) => {
    try {
      handle(value)
    } catch (error) {
      console.error('Socket event failed.', error.code || error.name)
      ws.terminate()
    }
  }
  const waitingFrom = new Map()
  wss.on('connection', (ws, address) => {
    ws.alive = true
    const waiting = (waitingFrom.get(address) ?? 0) + 1
    waitingFrom.set(address, waiting)
    let counted = true
    const arrived = () => {
      clearTimeout(timeout)
      if (!counted) return
      counted = false
      const left = waitingFrom.get(address) - 1
      if (left) waitingFrom.set(address, left)
      else waitingFrom.delete(address)
    }
    const timeout = setTimeout(() => ws.close(4001), 10000)
    ws.on('pong', () => {
      ws.alive = true
    })
    ws.on('error', () => ws.terminate())
    ws.on(
      'close',
      guarded(ws, () => {
        arrived()
        leftVoice(ws)
        if (!ws.session) return
        const { userId } = ws.session
        const open = sockets.get(userId)
        open?.delete(ws)
        if (!open?.size) sockets.delete(userId)
        if (server.listening) {
          store.lastSeen(userId)
          changedFor(userId)
        }
      }),
    )
    if (waiting > MAX_WAITING_SOCKETS) return ws.terminate()
    ws.on(
      'message',
      guarded(ws, (raw) => {
        if (ws.readyState !== WebSocket.OPEN) return
        ws.limitKey ??= randomUUID()
        if (!limits.take('frame', ws.session ? 'user ' + ws.session.userId : ws.limitKey))
          return ws.close(1008)
        const rxBytes = Buffer.isBuffer(raw) ? raw.length : Buffer.byteLength(String(raw))
        if (ws.session) store.traffic.record('chat', rxBytes, 0, ws.session.userId)
        if (ws.session?.expires <= Date.now()) return ws.close(4001)
        let event
        try {
          event = JSON.parse(raw.toString())
        } catch {
          if (!ws.session) store.traffic.record('chat', rxBytes, 0, null)
          return ws.close(1007)
        }
        if (!ws.session) {
          const candidate = event?.type === 'auth' && store.authenticate(event.token)
          if (!candidate) {
            store.traffic.record('chat', rxBytes, 0, null)
            return ws.close(4001)
          }
          store.traffic.record('chat', rxBytes, 0, candidate.userId)
          ws.session = candidate
          if (!sockets.has(candidate.userId)) sockets.set(candidate.userId, new Set())
          const open = sockets.get(candidate.userId).add(ws)
          if (open.size > MAX_SOCKETS) open.values().next().value.close(4000)
          ws.voiceActions = event.voiceActions === true
          store.lastSeen(ws.session.userId)
          arrived()
          sendWs(ws, { type: 'ready' })
          changedFor(candidate.userId)
          return
        }
        const userId = ws.session.userId
        const channelId = event?.channelId
        if (event?.type === 'game') {
          const name =
            store.entitlements.allowed(userId, 'app.gameActivity') && typeof event.name === 'string'
              ? event.name.trim().slice(0, 100)
              : ''
          if (name && /[\x00-\x1f\\/]/.test(name)) return
          if (name === (ws.game?.name ?? '')) return
          const now = Date.now()
          if (name && ws.lastGame && now - ws.lastGame < 3000) return
          ws.lastGame = now
          ws.game = name
            ? {
                name,
                since: now,
                total: Number.isSafeInteger(event.total) ? Math.max(0, Math.min(event.total, 3153600000)) : 0,
              }
            : undefined
          changedFor(userId)
          return
        }
        // Members of a room play the same song by the clock of this server.
        if (event?.type === 'clock' && Number.isFinite(event.sent)) {
          sendWs(ws, { type: 'clock', sent: event.sent, now: Date.now() })
          return
        }
        if (event?.type === 'listening') {
          const now = Date.now()
          if (event.track && ws.lastListening && now - ws.lastListening < 1000) return
          const next = store.addons.listening(userId, event.track)
          const before = ws.listening
          // A repeated report of the same song only matters when its position has moved.
          if (before?.id === next?.id && Math.abs((before?.startedAt ?? 0) - (next?.startedAt ?? 0)) < 2500)
            return
          ws.lastListening = now
          ws.listening = next
          changedFor(userId)
          return
        }
        if (
          event?.type === 'pings' &&
          event.pings &&
          typeof event.pings === 'object' &&
          !Array.isArray(event.pings)
        ) {
          ws.pings = event.pings
          ws.measured = Date.now()
          return
        }
        if (event?.type === 'voice' && ws.voice && ws.voice.voiceId !== channelId)
          store.fleet.release(userId, ws.voice.voiceId, ws.voice.nodeId)
        if (event?.type === 'voice' && channelId === null) {
          leftVoice(ws)
          ws.voice = null
          changedFor(userId)
          return
        }
        if (!Number.isSafeInteger(channelId)) return
        const channel = store.access(userId, channelId)
        if (!channel || store.blockedChannel(channel)) return
        // The keys of an encrypted call travel between the people in it. The core cannot read them and
        // keeps nothing. Their apps check the signatures, and the frame limit above applies.
        if (event.type === 'callKey') {
          const { to, data } = event
          if (ws.voice?.voiceId !== channelId || typeof data !== 'string') return
          if (to !== undefined && !Number.isSafeInteger(to)) return
          const frame = JSON.stringify({ type: 'callKey', channelId, from: userId, data })
          for (const other of wss.clients)
            if (
              other !== ws &&
              other.voice?.voiceId === channelId &&
              (to === undefined || other.session?.userId === to) &&
              other.session?.expires > Date.now() &&
              other.readyState === WebSocket.OPEN &&
              store.access(other.session.userId, channelId)
            )
              sendWs(other, frame)
          return
        }
        if (event.type === 'typing' && (!ws.lastTyping || Date.now() - ws.lastTyping >= 400)) {
          ws.lastTyping = Date.now()
          broadcast({ type: 'typing', userId, channelId }, channelId)
        } else if (event.type === 'voice' && channel.type !== 'text') {
          const entered = ws.voice?.voiceId !== channelId && !returning(ws, channelId)
          ws.voice = {
            voiceId: channelId,
            nodeId: store.fleet.assigned(channelId),
            streaming: !!event.streaming,
            muted: !!event.muted,
            deafened: !!event.deafened,
          }
          changedFor(userId)
          if (entered && channel.serverId) announceEntrance(userId, channel.serverId, channelId)
        }
      }),
    )
  })

  const signingKey = readFileSync(config.TLS_KEY)
  let cached
  function directory() {
    const { nodes } = store.fleet.directory()
    const { cores, updateOrigin, trafficPriority } = store.fleet.directoryV2()
    const issued = Math.floor(Date.now() / 86400000) * 86400000
    const rawV1 = JSON.stringify({ issued, nodes })
    const rawV2 = JSON.stringify({ issued, cores, nodes, updateOrigin, trafficPriority })
    const cacheKey = rawV1 + '\n' + rawV2
    if (cached?.key !== cacheKey)
      cached = {
        key: cacheKey,
        value: {
          issued,
          nodes,
          signature: sign('sha256', Buffer.from('lucid-routes-v1\n' + rawV1), signingKey).toString('base64'),
          cores,
          updateOrigin,
          trafficPriority,
          signatureV2: sign('sha256', Buffer.from('lucid-routes-v2\n' + rawV2), signingKey).toString(
            'base64',
          ),
        },
      }
    return cached.value
  }
  server = createServer(
    {
      cert: readFileSync(config.TLS_CERT),
      key: readFileSync(config.TLS_KEY),
      maxHeaderSize: 65536,
      requestTimeout: 2 * 60 * 60 * 1000,
    },
    async (req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type,x-drift-meta,if-none-match')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, HEAD')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      let session = null
      let reqBytes = 0
      let reqRecorded = false
      const onTx = (cat, uid = null) =>
        req.method === 'HEAD' ? null : (tx) => store.traffic.record(cat, 0, tx, uid)
      try {
        const path = req.url.split('?')[0]
        if (req.method === 'OPTIONS') return res.writeHead(204).end()
        if (req.method === 'GET' || req.method === 'HEAD') {
          if (path === '/health') {
            return json(
              res,
              {
                ok: true,
                role: 'core',
                coreVersion: version,
                coreHash: bundleHash,
                coreName: store.fleet.coreName(),
                sync: updateSync.status(),
                traffic: store.traffic.snapshotSelf(),
              },
              200,
              onTx('chat', null),
            )
          }
          if (path === '/routes') return json(res, directory(), 200, onTx('chat', null))
          if (path === '/portal/manifest') {
            if (!portalAnswer || portalAnswer.until <= Date.now()) {
              const manifest = store.portal.manifest()
              portalAnswer = {
                until: Date.now() + 1000,
                etag: '"portal-' + manifest.revision + '"',
                payload: JSON.stringify(manifest),
              }
            }
            const { etag, payload } = portalAnswer
            if (etagMatches(req.headers['if-none-match'], etag)) {
              res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' })
              return res.end()
            }
            const length = Buffer.byteLength(payload)
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Content-Length': length,
              ETag: etag,
              'Cache-Control': 'no-cache',
            })
            if (req.method === 'HEAD') return res.end()
            store.traffic.record('chat', 0, length, null)
            return res.end(payload)
          }
          const portalAsset = /^\/portal\/asset\/([A-Za-z0-9_-]{4,64})$/.exec(path)
          if (portalAsset) {
            const asset = store.portal.getAsset(portalAsset[1])
            if (!asset) throw new RequestError('Asset not found.', 404)
            const etag = '"' + asset.sha256 + '"'
            const cacheControl = 'public, max-age=31536000, immutable'
            const csp = asset.mime === 'image/svg+xml' ? { 'Content-Security-Policy': 'sandbox' } : {}
            if (etagMatches(req.headers['if-none-match'], etag)) {
              res.writeHead(304, { ETag: etag, 'Cache-Control': cacheControl, ...csp })
              return res.end()
            }
            res.writeHead(200, {
              'Content-Type': asset.mime,
              'Content-Length': asset.size,
              'Cache-Control': cacheControl,
              ETag: etag,
              ...csp,
            })
            if (req.method === 'HEAD') return res.end()
            store.traffic.record('files', 0, asset.size, null)
            return res.end(asset.data)
          }
          const update =
            /^\/updates\/((?:admin-|linux-)?latest\.json|[A-Za-z0-9._-]+\.(?:exe|AppImage|deb))$/.exec(path)
          if (update) return await updateSync.serve(req, res, update[1])
          if (/^\/rtc(?:\/v1)?(?:\/validate)?$/.test(path)) return rtc.validate(req, res)
        }
        const action = /^\/api\/([a-zA-Z]+)$/.exec(path)?.[1]
        if (!action || req.method !== 'POST') throw new RequestError('Unknown route.', 404)
        if (
          [
            'register',
            'login',
            'adminLogin',
            'emailCode',
            'emailSet',
            'resetAccounts',
            'passwordReset',
          ].includes(action)
        ) {
          const ip = relay.address(req.socket)
          if (!limits.take('signIn', ip))
            throw new RequestError('Too many login attempts. Try again in one minute.', 429)
          const loginBody = await readJson(req, 16384, (n) => {
            reqBytes = n
          })
          if (reqBytes > 0) {
            store.traffic.record('chat', reqBytes, 0, null)
            reqRecorded = true
          }
          return json(
            res,
            action === 'emailCode'
              ? await store.sendEmailCode(loginBody, ip)
              : action === 'emailSet'
                ? await store.setEmail(loginBody, ip)
                : action === 'resetAccounts'
                  ? await store.resetAccounts(loginBody)
                  : action === 'passwordReset'
                    ? await store.resetPassword(loginBody)
                    : await store.login(loginBody, action === 'register', action === 'adminLogin', ip),
            200,
            onTx('chat', null),
          )
        }
        const bearer = /^Bearer (\S+)$/i.exec(req.headers.authorization)?.[1]
        session = store.authenticate(bearer)
        if (!session) throw new RequestError('Please sign in again.', 401)
        if (action === 'upload') {
          const size = Number(req.headers['content-length'])
          if (!Number.isSafeInteger(size) || size <= 8388608 || size > 1_000_000_000)
            throw new RequestError('Large files must be over 8 MiB and up to 1 GB.', 413)
          let meta
          try {
            meta = JSON.parse(Buffer.from(req.headers['x-drift-meta'], 'base64').toString('utf8'))
          } catch {
            throw new RequestError('Invalid upload.')
          }
          if (!Number.isSafeInteger(meta?.channelId)) throw new RequestError('Conversation unavailable.', 403)
          // Access, blocks, the member quota and free space are checked before any byte is stored.
          const release = await store.reserveUpload(session.userId, meta.channelId, size)
          const storageKey = randomUUID()
          const path = join(store.storage, storageKey)
          let result
          try {
            await receive(req, path, size, store.checkSpace, (n) =>
              store.traffic.record('files', n, 0, session.userId),
            )
            await refusePictureBomb(path, meta.name, size)
            if (!store.authenticate(bearer)) throw new RequestError('Please sign in again.', 401)
            result = store.send(
              session.userId,
              {
                channelId: meta.channelId,
                text: meta.text,
                enc: meta.enc,
                expression: meta.expression,
                replyTo: meta.replyTo,
                file: { name: meta.name },
              },
              { storageKey, size },
            )
          } catch (e) {
            await unlink(path).catch(() => {})
            throw e
          } finally {
            release()
          }
          return json(res, result, 200, onTx('files', session.userId))
        }
        if (action === 'musicUpload') {
          const size = Number(req.headers['content-length'])
          let meta
          try {
            meta = JSON.parse(Buffer.from(req.headers['x-drift-meta'], 'base64').toString('utf8'))
          } catch {
            throw new RequestError('Invalid upload.')
          }
          const upload = await store.addons.reserve(session.userId, meta, size)
          let result
          try {
            await receive(req, upload.path, size, store.checkSpace, (n) =>
              store.traffic.record('files', n, 0, session.userId),
            )
            if (!store.authenticate(bearer)) throw new RequestError('Please sign in again.', 401)
            result = await upload.finish()
          } catch (e) {
            await unlink(upload.path).catch(() => {})
            throw e
          } finally {
            upload.release()
          }
          return json(res, result, 200, onTx('files', session.userId))
        }
        const body = await readJson(
          req,
          // A new epoch carries one sealed key of about 2 KB for each member.
          ['send', 'uploadPicture', 'epochCreate', 'epochShare'].includes(action) ||
            (action === 'admin' && store.panel(session))
            ? MAX_BODY
            : action === 'diagReport'
              ? 131072
              : 65536,
          (n) => {
            reqBytes = n
          },
          bodies,
          session.userId,
        )
        const category =
          action === 'uploadPicture' ||
          action === 'file' ||
          action === 'picture' ||
          action === 'download' ||
          action === 'musicTrack' ||
          (action === 'send' && body.file) ||
          (action === 'admin' && body.op === 'portalAssetUpload')
            ? 'files'
            : 'chat'
        if (reqBytes > 0) {
          store.traffic.record(category, reqBytes, 0, session.userId)
          reqRecorded = true
        }
        // A slow upload can finish after the sender has signed out.
        if (!store.authenticate(bearer)) throw new RequestError('Please sign in again.', 401)
        // The answers of several megabytes wait for their turn, and a reader that stopped is dropped.
        if (['download', 'musicTrack', 'file', 'picture'].includes(action)) {
          const leave = await fileLane(session.userId)
          if (res.destroyed) return leave()
          res.once('close', leave)
          res.setTimeout(60000, () => res.destroy())
        }
        if (action === 'download' || action === 'musicTrack') {
          store.allow('read', session.userId)
          const file =
            action === 'download'
              ? store.download(session.userId, body.messageId)
              : store.addons.file(session.userId, body.trackId)
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': file.size })
          let sentBytes = 0
          const stream = createReadStream(file.path)
          stream.on('data', (chunk) => {
            sentBytes += chunk.length
          })
          try {
            await pipeline(stream, res)
          } finally {
            if (sentBytes > 0) store.traffic.record('files', 0, sentBytes, session.userId)
          }
          return
        }
        if (action === 'state')
          return await jsonZipped(
            req,
            res,
            await store.api(session, action, body),
            onTx(category, session.userId),
          )
        return json(
          res,
          await store.api(session, action, body, relay.node(req.socket)),
          200,
          onTx(category, session.userId),
        )
      } catch (error) {
        if (reqBytes > 0 && !reqRecorded) {
          store.traffic.record('chat', reqBytes, 0, session?.userId ?? null)
          reqRecorded = true
        }
        if (res.headersSent) return res.destroy()
        if (error instanceof RequestError)
          json(res, { error: error.message }, error.status, onTx('chat', session?.userId ?? null))
        else {
          console.error('Request failed.', error.code || error.name)
          json(res, { error: 'Server error. Try again.' }, 500, onTx('chat', session?.userId ?? null))
        }
      }
    },
  )
  const relay = ingress(server, store.fleet)
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy())
    const path = req.url.split('?')[0]
    if (req.url === '/ingress') return relay.accept(req, socket, head)
    if (path === '/node') {
      const secret = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization)?.[1]
      // An unknown gateway never gets a socket, so it cannot send us a single frame.
      if (!secret || !store.fleet.knows(secret)) return socket.destroy()
      agents.handleUpgrade(req, socket, head, (ws) => {
        ws.on('error', () => ws.terminate())
        store.fleet.attach(ws, secret, access, streamStopped)
      })
    } else if (path === '/ws')
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, relay.address(req.socket)))
    else if (/^\/rtc(?:\/v1)?$/.test(path)) rtc.upgrade(req, socket, head).catch(() => socket.destroy())
    else socket.destroy()
  })
  const origClose = server.close.bind(server)
  server.close = (cb) => {
    updateSync?.stop()
    store.traffic?.stop()
    for (const ws of wss.clients) ws.terminate()
    for (const ws of agents.clients) ws.terminate()
    server.closeAllConnections?.()
    return origClose(cb)
  }
  server.on('close', () => {
    updateSync?.stop()
    store.traffic?.stop()
    for (const ws of wss.clients) ws.terminate()
    for (const ws of agents.clients) ws.terminate()
    clearInterval(heartbeat)
    rtc.stop()
    clearTimeout(stateTimer)
    stateTimer = null
    stateFor = null
    store.close()
  })
  return server.listen(Number(config.PORT ?? 443), config.HOST || '0.0.0.0')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = start(process.env)
  app.once('listening', () => console.log('Driftcall listening on port', app.address().port))
}
