import config from '../desktop/host.json'
const address = config.host + (config.port === 443 ? '' : ':' + config.port)
export const host = 'https://' + address
export const ws = 'wss://' + address
let token = ''
export function setToken(t: string) {
  token = t
}
export function currentSession() {
  return token
}

const unreachable = 'Could not reach Lucid. Check your connection and try again.'

// Turns a failed response into a readable error. `data` is undefined when the body was not
// JSON, for example a proxy error page during a restart. A 401 for the session that sent the
// request signs out.
export function responseError(status: number, data: unknown, sentWith: string) {
  if (status === 401 && sentWith && sentWith === token) window.dispatchEvent(new Event('session-expired'))
  const error = (data as { error?: unknown } | null | undefined)?.error
  if (typeof error === 'string' && error) return Error(error)
  if (data === undefined)
    return Error('Lucid is unavailable right now (HTTP ' + status + '). Please try again shortly.')
  return Error('Request failed. Please try again.')
}

// Reads a response while reporting the received bytes. `alive` runs for every chunk.
async function readBytes(res: Response, alive: () => void, progress?: (received: number) => void) {
  if (!res.body) return new Uint8Array(await res.arrayBuffer())
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = res.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    alive()
    chunks.push(value)
    size += value.byteLength
    progress?.(size)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

// Media can take minutes on a weak connection, so these requests time out only after the connection
// has been silent for a while. Everything else must finish within the limit.
const patience = 30_000
function stallTimer() {
  const control = new AbortController()
  let timer = 0
  const alive = () => {
    clearTimeout(timer)
    timer = window.setTimeout(() => control.abort(new DOMException('Stalled', 'TimeoutError')), patience)
  }
  alive()
  return { signal: control.signal, alive, stop: () => clearTimeout(timer) }
}

const slow = 'Lucid took too long to respond. Check your connection and try again.'

/** Downloads an attachment over 8 MB as raw bytes. Smaller ones come from `api('file')`. */
export function downloadBytes(messageId: number, progress?: (received: number) => void) {
  return bytesFrom('download', { messageId }, progress)
}

/** Downloads a song of the Music bot. */
export function trackBytes(trackId: number) {
  return bytesFrom('musicTrack', { trackId })
}

async function bytesFrom(action: string, payload: unknown, progress?: (received: number) => void) {
  const sentWith = token
  const stall = stallTimer()
  try {
    const res = await fetch(host + '/api/' + action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + sentWith },
      body: JSON.stringify(payload),
      signal: stall.signal,
    })
    if (!res.ok) throw responseError(res.status, await res.json().catch(() => undefined), sentWith)
    return await readBytes(res, stall.alive, progress)
  } catch (e) {
    if (e instanceof DOMException) throw Error(e.name === 'TimeoutError' ? slow : unreachable)
    throw e instanceof TypeError ? Error(unreachable) : e
  } finally {
    stall.stop()
  }
}

/** `progress` receives the bytes read so far and turns the overall time limit into a stall limit. */
export async function api<T = any>(
  action: string,
  payload: any = {},
  progress?: (received: number) => void,
): Promise<T> {
  const stall = progress && stallTimer()
  try {
    return await call<T>(action, payload, stall, progress)
  } finally {
    stall?.stop()
  }
}

async function call<T>(
  action: string,
  payload: any,
  stall?: ReturnType<typeof stallTimer>,
  progress?: (received: number) => void,
): Promise<T> {
  const before = token
  const failed = (e: unknown): never => {
    throw Error(e instanceof DOMException && e.name === 'TimeoutError' ? slow : unreachable)
  }
  const content = JSON.stringify(payload)
  const request = () =>
    fetch(host + '/api/' + action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: content,
      // A photo gets the time it needs to upload at 20 KB/s.
      signal: stall?.signal ?? AbortSignal.timeout(patience + Math.floor(content.length / 20)),
    })
  const res = await request().catch(async (error) => {
    if (!window.drift.route) return failed(error)
    const next = await window.drift.route(true).catch(() => null)
    // Only replay reads. A transport failure can come after the core
    // committed a send, account registration or another write.
    if (
      !next?.reachable ||
      before !== token ||
      !['state', 'history', 'messages', 'picture', 'file', 'login', 'musicLibrary'].includes(action)
    )
      return failed(error)
    return request().catch(failed)
  })
  const body = stall
    ? new TextDecoder().decode(await readBytes(res, stall.alive, progress).catch(failed))
    : await res.text().catch(failed)
  let data: any
  try {
    data = JSON.parse(body)
  } catch {
    data = undefined
  }
  if (!res.ok) throw responseError(res.status, data, before)
  if (data === undefined)
    throw Error('Lucid sent an unreadable response (HTTP ' + res.status + '). Please try again.')
  return data
}
