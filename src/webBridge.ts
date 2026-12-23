// Browser stand-in for the Electron preload bridge (desktop/preload.cjs).
//
// Only the web build (`vite build --mode web`) installs it. The desktop build drops this
// module because `import.meta.env.MODE` is replaced at build time. The web gateway in
// web/server.mjs serves the page and forwards /api, /ws, /rtc and media signalling to the
// pinned Lucid hosts, so every request here stays on the page's own origin.
//
// Import this module first in main.tsx: other modules read window.drift while loading.

type Listener<T extends unknown[]> = (...args: T) => void

function channel<T extends unknown[]>() {
  const listeners = new Set<Listener<T>>()
  return {
    emit: (...args: T) => listeners.forEach((listener) => listener(...args)),
    on(listener: Listener<T>) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

const sessionKey = 'lucid.web.session'
const version: string = import.meta.env.LUCID_VERSION
const screenSource = { id: 'screen:browser', name: 'Choose in the browser dialog', thumbnail: '' }

const transfers = channel<[number, number]>()
const notificationActions = channel<[DesktopNotificationAction]>()
const shown = new Map<string, Notification>()
let latest: { version: string; size: number } | null = null

function readSession() {
  try {
    return localStorage.getItem(sessionKey) ?? ''
  } catch {
    return ''
  }
}

function safeName(name: string) {
  return (name.split(/[\\/]/).pop() || 'download').replace(/[<>:"|?*\x00-\x1f]/g, '_')
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement('a'), { href: url, download: safeName(name) })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

type SaveHandle = { createWritable(): Promise<WritableStream<Uint8Array>> }
type SavePicker = (options: { suggestedName: string }) => Promise<SaveHandle>

async function download(messageId: number, name: string, token: string) {
  // Chromium can stream straight to disk. Other browsers collect the file in memory.
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker
  let target: WritableStream<Uint8Array> | undefined
  if (picker) {
    try {
      target = await (await picker({ suggestedName: safeName(name) })).createWritable()
    } catch (error) {
      if ((error as DOMException)?.name === 'AbortError') return
    }
  }
  const res = await fetch('/api/download', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ messageId }),
  })
  const size = Number(res.headers.get('content-length'))
  if (!res.ok || !res.body) {
    await target?.abort().catch(() => {})
    throw Error('Could not download the attachment.')
  }
  let count = 0,
    last = -1
  const progress = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      count += chunk.byteLength
      if (size > 0) {
        if (count > size) throw Error('Unexpected download size.')
        const n = Math.floor((100 * count) / size)
        if (n !== last) transfers.emit(messageId, (last = n))
      }
      controller.enqueue(chunk)
    },
  })
  const counted = res.body.pipeThrough(progress)
  if (target) {
    await counted.pipeTo(target)
  } else {
    saveBlob(await new Response(counted).blob(), name)
  }
  if (size > 0 && count !== size) throw Error('Download incomplete.')
}

function notify(payload: string | DesktopNotificationPayload, body?: string) {
  const item: DesktopNotificationPayload =
    typeof payload === 'string' ? { id: crypto.randomUUID(), kind: 'message', title: payload, body } : payload
  if (!('Notification' in window)) return
  const show = () => {
    if (Notification.permission !== 'granted') return
    shown.get(item.id)?.close()
    const note = new Notification(item.title, {
      body: [item.subtitle, item.body].filter(Boolean).join('\n') || undefined,
      icon: item.avatarImage || './favicon.png',
      tag: item.id,
      requireInteraction: !!item.persistent,
    })
    shown.set(item.id, note)
    note.onclose = () => shown.get(item.id) === note && shown.delete(item.id)
    note.onclick = () => {
      window.focus()
      note.close()
      const { id, kind, channelId, serverId, userId, messageId } = item
      notificationActions.emit({ id, kind, action: 'open', channelId, serverId, userId, messageId })
    }
  }
  if (Notification.permission === 'default') void Notification.requestPermission().then(show, () => {})
  else show()
}

function zoom(factor: number) {
  const value = Math.min(Math.max(Number(factor) || 1, 0.5), 2)
  const root = document.getElementById('root')
  // Keep 100% zoom cleared so mobile CSS `var(--app-vh, 100dvh)` stays in control.
  if (value === 1) {
    document.documentElement.style.zoom = ''
    if (root) root.style.height = ''
    return
  }
  // Electron zooms the page with webFrame. CSS zoom also scales dvh, so keep the root filled.
  document.documentElement.style.zoom = String(value)
  if (root) root.style.height = 100 / value + 'dvh'
}

function syncMobileViewport() {
  const root = document.documentElement
  const mobile = window.innerWidth <= 760
  if (mobile) root.dataset.mobile = 'true'
  else delete root.dataset.mobile

  const vv = window.visualViewport
  if (mobile && vv) {
    root.style.setProperty('--app-vh', Math.round(vv.height) + 'px')
    if (window.innerHeight - vv.height > 120) root.dataset.keyboard = 'true'
    else delete root.dataset.keyboard
  } else {
    root.style.removeProperty('--app-vh')
    delete root.dataset.keyboard
  }
}

function setFavicon(href: string) {
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!link) {
    link = Object.assign(document.createElement('link'), { rel: 'icon' })
    document.head.append(link)
  }
  link.href = href
}

async function health() {
  try {
    const res = await fetch('/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) })
    return res.ok
  } catch {
    return false
  }
}

const off = () => () => {}

export const webBridge: Window['drift'] = {
  platform: 'web',
  launchStage() {},
  async startupIncidents() {
    return []
  },
  reportIncident() {},
  onIncident: off,
  onLaunchRetry: off,
  async recoverLaunch(action) {
    if (action === 'reset-session') {
      try {
        localStorage.removeItem(sessionKey)
      } catch {}
    }
    location.reload()
  },
  async init() {
    return { version, token: readSession(), invite: '' }
  },
  async savedSession() {
    return readSession()
  },
  async gpuInfo(): Promise<GpuInfo | null> {
    try {
      const canvas = document.createElement('canvas')
      const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl')
      if (!gl || !('getExtension' in gl)) return null
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      const raw = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : ''
      const vendor = /nvidia|geforce|rtx|gtx/i.test(raw)
        ? 'NVIDIA'
        : /amd|radeon/i.test(raw)
          ? 'AMD'
          : /intel|arc|uhd|iris/i.test(raw)
            ? 'Intel'
            : /apple/i.test(raw)
              ? 'Apple'
              : 'Unknown'
      return { vendor, model: raw.slice(0, 140), videoEncode: 'web', videoDecode: 'web' }
    } catch {
      return null
    }
  },
  async session(token) {
    try {
      if (token) localStorage.setItem(sessionKey, token)
      else localStorage.removeItem(sessionKey)
    } catch {}
  },
  async route() {
    return { reachable: await health() }
  },
  async probeNodes() {
    // Latency through the gateway approximates the desktop probe on the same network.
    const res = await fetch('/lucid-web/probe', { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    return res.ok ? ((await res.json()) as Record<string, number>) : {}
  },
  async mediaUrl(host) {
    if (!/^[a-z0-9][a-z0-9.-]{0,252}$/.test(host)) throw Error('Refresh the server list and retry the call.')
    return location.origin.replace(/^http/, 'ws') + '/media/' + host
  },
  async copy(text) {
    await navigator.clipboard.writeText(text)
  },
  async paste() {
    return (await navigator.clipboard?.readText?.()) ?? ''
  },
  // The browser shows its own picker for tabs, windows and screens after getDisplayMedia.
  async sources() {
    return [screenSource]
  },
  async select() {},
  async open(link) {
    const url = new URL(link)
    if (['https:', 'http:'].includes(url.protocol)) window.open(url.href, '_blank', 'noopener,noreferrer')
  },
  async save(name, base64) {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    saveBlob(new Blob([bytes]), name)
    return true
  },
  download,
  transferProgress: (cb) => transfers.on(cb),
  // The gateway serves the newest web build. A different version.json means a reload updates it.
  async check() {
    const res = await fetch('./version.json', { cache: 'no-store' })
    if (!res.ok) throw Error('Check failed')
    const next = (await res.json()) as { version?: unknown }
    latest =
      typeof next.version === 'string' && next.version !== version ? { version: next.version, size: 0 } : null
    return latest
  },
  async upgrade() {
    if (!latest) throw Error('Check for updates again.')
    if ('serviceWorker' in navigator) {
      try {
        const reg =
          (await navigator.serviceWorker.getRegistration('./')) ??
          (await navigator.serviceWorker.getRegistration())
        if (reg) {
          await Promise.race([
            reg.update().catch(() => {}),
            new Promise<void>((resolve) => setTimeout(resolve, 1500)),
          ])
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' })
            await new Promise<void>((resolve) => {
              const timer = setTimeout(resolve, 1000)
              navigator.serviceWorker.addEventListener(
                'controllerchange',
                () => {
                  clearTimeout(timer)
                  resolve()
                },
                { once: true },
              )
            })
          }
        }
      } catch {}
    }
    location.reload()
  },
  progress: off,
  async icon(png) {
    setFavicon(png || './favicon.png')
  },
  chrome() {},
  popoutChrome() {},
  zoom,
  async tenorSearch() {
    return { items: [], tags: [], hasMore: false }
  },
  async tenorMedia() {
    throw Error('Tenor media is unavailable in browser mode.')
  },
  async tenorSelect() {
    throw Error('Tenor is unavailable in browser mode.')
  },
  tenorClose() {},
  async chooseGame() {
    return null
  },
  trackGames() {},
  onGame: off,
  trayState(state) {
    const live = state.inCall && state.channelName ? state.channelName + ' · ' : ''
    document.title = (state.inCall && state.speaking && !state.muted ? '● ' : '') + live + 'Lucid'
  },
  onTrayAction: off,
  notify,
  dismissNotification(id) {
    if (id === undefined) {
      shown.forEach((note) => note.close())
      shown.clear()
      return
    }
    shown.get(id)?.close()
    shown.delete(id)
  },
  onNotificationAction: (cb) => notificationActions.on(cb),
  async appSettings() {
    throw Error('Desktop options are not available in the browser.')
  },
  async setAppSettings() {
    throw Error('Desktop options are not available in the browser.')
  },
  streamOverlay: {
    start() {},
    setAnnotate() {},
    sync() {},
    stop() {},
    onPacket: off,
    onControl: off,
  },
}

export const isWeb = import.meta.env.MODE === 'web'

if (isWeb && !(window as Partial<Window>).drift) {
  window.drift = webBridge
  document.documentElement.dataset.web = 'true'
  syncMobileViewport()
  window.addEventListener('resize', syncMobileViewport, { passive: true })
  window.visualViewport?.addEventListener('resize', syncMobileViewport, { passive: true })
  window.visualViewport?.addEventListener('scroll', syncMobileViewport, { passive: true })
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    ;(window as unknown as { __lucidInstallPrompt?: Event }).__lucidInstallPrompt = event
    window.dispatchEvent(new Event('lucid-install-ready'))
  })
  window.addEventListener('appinstalled', () => {
    ;(window as unknown as { __lucidInstallPrompt?: Event }).__lucidInstallPrompt = undefined
    window.dispatchEvent(new Event('lucid-install-ready'))
  })
  if ('serviceWorker' in navigator) {
    const registerSw = () => {
      void navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {})
    }
    if (document.readyState === 'complete') registerSw()
    else window.addEventListener('load', registerSw, { once: true })
  }
}
