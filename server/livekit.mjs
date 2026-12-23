import { request as upstreamRequest } from 'node:http'
import { RoomServiceClient, TokenVerifier } from 'livekit-server-sdk'
import { callGuard, tokenFits } from './callGuard.mts'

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
    intervalMs: Number(config.CALL_CHECK_MS) || undefined,
  })
  const params = (req) => ({
    hostname: '127.0.0.1',
    port,
    path: req.url,
    method: 'GET',
    agent: false,
    headers: { 'X-Forwarded-For': req.socket.remoteAddress, 'X-Forwarded-Proto': 'https' },
  })

  function validate(req, res) {
    const upstream = upstreamRequest(params(req), (response) => {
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
    // channel or a block between the two people in a direct call.
    let uid = null
    let leave = () => {}
    try {
      const params = new URL(req.url, 'https://localhost').searchParams
      const token = params.get('access_token')
      if (!token || params.getAll('access_token').length !== 1) throw Error()
      const claims = await verify.verify(token)
      const channelId = Number(/^channel-(\d+)$/.exec(claims.video?.room)?.[1])
      const parsedUid = Number(claims.sub)
      const allowed = claims.video?.roomJoin && channelId && (await store.voiceAccess(parsedUid, channelId))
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
    const options = params(req)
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
  // Disconnects everyone in a deleted channel or a blocked direct call.
  function closeRoom(cid) {
    rooms.deleteRoom(`channel-${cid}`).catch((e) => {
      if (e.code !== 'not_found' && e.status !== 404) console.warn('LiveKit room removal failed.', e.code)
    })
  }
  return { validate, upgrade, kick, closeRoom, refresh: guard.refresh, stop: guard.stop }
}
