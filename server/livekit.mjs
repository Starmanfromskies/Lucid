import { request as upstreamRequest } from 'node:http'
import { RoomServiceClient, TokenVerifier } from 'livekit-server-sdk'
import { callGuard, tokenFits } from './callGuard.mts'

// LiveKit reads a URL by other rules than we do: it skips a part with ';' and reads on after '#'.
// It must never see the original text, or a second token hidden in there passes our check.
// The result holds only what was read here, written out again with every such sign encoded.
function signaling(req) {
  const { pathname, searchParams } = new URL(req.url, 'https://localhost')
  const tokens = searchParams.getAll('access_token')
  if (tokens.length > 1 || (tokens[0] && !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(tokens[0]))) throw Error()
  return { token: tokens[0], path: pathname + '?' + searchParams }
}

// LiveKit accepts signaling on a private HTTP port. Forward only signaling,
// never the server administration routes or arbitrary request headers.
export function livekit(config, store, onTraffic) {
  const port = Number(config.LK_PORT || 7880)
  const verify = new TokenVerifier(config.LK_KEY, config.LK_SECRET)
  const rooms = new RoomServiceClient(`http://127.0.0.1:${port}`, config.LK_KEY, config.LK_SECRET)
  const guard = callGuard({
    rooms,
    access: store.voiceAccess,
    onStopped: store.streamStopped,
    // Lost the membership or the account, whatever their app reports about the call.
    onDenied: (uid, cid) => kick(uid, [cid]),
    intervalMs: Number(config.CALL_CHECK_MS) || undefined,
  })
  const params = (req, path) => ({
    hostname: '127.0.0.1',
    port,
    path,
    method: 'GET',
    agent: false,
    headers: { 'X-Forwarded-For': req.socket.remoteAddress, 'X-Forwarded-Proto': 'https' },
  })

  function validate(req, res) {
    let path
    try {
      path = signaling(req).path
    } catch {
      return res.writeHead(400).end()
    }
    const upstream = upstreamRequest(params(req, path), (response) => {
      res.writeHead(response.statusCode, { 'Content-Type': response.headers['content-type'] || 'text/plain' })
      response.pipe(res)
      if (onTraffic) response.on('data', (c) => onTraffic(0, c.length, null))
    })
    upstream.setTimeout(10000, () => upstream.destroy())
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    })
    upstream.end()
  }

  async function upgrade(req, client, head) {
    // Re-check membership on reconnection, including after a kick, a deleted
    // channel or a block between the two people in a direct call. LiveKit renews tokens by itself
    // and keeps the metadata, which names the sign-in that the call belongs to.
    let uid = null
    let leave = () => {}
    let path
    try {
      const asked = signaling(req)
      const { token } = asked
      path = asked.path
      if (!token) throw Error()
      const claims = await verify.verify(token)
      const channelId = Number(/^channel-(\d+)$/.exec(claims.video?.room)?.[1])
      const parsedUid = Number(claims.sub)
      const allowed =
        claims.video?.roomJoin &&
        channelId &&
        (await store.voiceAccess(parsedUid, channelId, claims.metadata ?? ''))
      if (!allowed || (allowed.grant && !tokenFits(claims.video, allowed.grant))) throw Error()
      if (Number.isSafeInteger(parsedUid) && parsedUid > 0) uid = parsedUid
      if (!client.destroyed) {
        leave = guard.enter(parsedUid, channelId, allowed.grant, claims.video)
        client.once('close', leave)
      }
    } catch {
      client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    const options = params(req, path)
    Object.assign(options.headers, { Connection: 'Upgrade', Upgrade: 'websocket' })
    for (const [k, v] of Object.entries(req.headers)) {
      if (k.startsWith('sec-websocket-')) options.headers[k] = v
    }
    const upstream = upstreamRequest(options)
    upstream.on('error', () => client.destroy())
    upstream.on('response', (res) => {
      res.resume()
      client.end(`HTTP/1.1 ${res.statusCode} Upgrade failed\r\nConnection: close\r\n\r\n`)
    })
    upstream.on('upgrade', (res, peer, peerHead) => {
      peer.on('error', () => client.destroy())
      client.on('close', () => peer.destroy())
      peer.on('close', () => client.destroy())
      if (client.destroyed) return peer.destroy()
      const headers = Object.entries(res.headers)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\r\n')
      client.write(`HTTP/1.1 101 Switching Protocols\r\n${headers}\r\n\r\n`)
      if (peerHead.length) {
        client.write(peerHead)
        onTraffic?.(0, peerHead.length, uid)
      }
      if (head.length) {
        peer.write(head)
        onTraffic?.(head.length, 0, uid)
      }
      peer.pipe(client).pipe(peer)
      if (onTraffic) {
        client.on('data', (d) => onTraffic(d.length, 0, uid))
        peer.on('data', (d) => onTraffic(0, d.length, uid))
      }
    })
    upstream.end()
  }

  function kick(uid, channelIds) {
    for (const cid of channelIds) {
      rooms.removeParticipant(`channel-${cid}`, String(uid)).catch((e) => {
        if (e.code !== 'not_found' && e.status !== 404)
          console.warn('LiveKit participant removal failed.', e.code)
      })
    }
  }
  // Ends every call of one member on this call server. It asks LiveKit for the open rooms, because
  // neither the app nor the signaling connection has to tell the truth about a running call.
  async function kickAll(uid, except) {
    try {
      const open = (await rooms.listRooms()).map((room) => Number(/^channel-(\d+)$/.exec(room.name)?.[1]))
      kick(
        uid,
        open.filter((cid) => cid && cid !== except),
      )
    } catch (e) {
      console.warn('LiveKit room list failed.', e?.code)
    }
  }
  // Disconnects everyone in a deleted channel or a blocked direct call.
  function closeRoom(cid) {
    rooms.deleteRoom(`channel-${cid}`).catch((e) => {
      if (e.code !== 'not_found' && e.status !== 404) console.warn('LiveKit room removal failed.', e.code)
    })
  }
  return { validate, upgrade, kick, kickAll, closeRoom, refresh: guard.refresh, stop: guard.stop }
}
