const { BrowserWindow, ipcMain, session } = require('electron')
const {
  searchURL,
  tenorPage,
  gifURL,
  previewMediaURL,
  selectedGif,
  fetchPreviewMedia,
  sanitizeTenorItems,
  mergeTenorItems,
  sanitizeTenorTags,
  parseTenorHtml,
} = require('./tenor-media.cjs')

// Native Tenor backend: keeps all Tenor traffic inside its own isolated Electron
// session (`tenor-picker`) without ever showing a Tenor browser window or webview.
// Fast-path HTTP extraction runs first; if Tenor requires client-side hydration
// (or pagination), a hidden offscreen BrowserWindow extracts clean structured GIF
// metadata and all preview media is streamed back over IPC as verified bytes.

const MAX_CACHE_ITEMS = 96
const MAX_CACHE_BYTES = 36 * 1024 * 1024
const WORKER_IDLE_MS = 60_000

const EXTRACT_SCRIPT = `(() => {
  const items = [];
  const anchors = document.querySelectorAll('a[href*="/view/"]');
  for (const a of anchors) {
    const img = a.querySelector('img');
    if (!img) continue;
    const src = img.currentSrc || img.src || img.getAttribute('data-src') || '';
    if (!src) continue;
    const w = img.naturalWidth || Number(img.getAttribute('width')) || Math.round(img.getBoundingClientRect().width) || 0;
    const h = img.naturalHeight || Number(img.getAttribute('height')) || Math.round(img.getBoundingClientRect().height) || 0;
    items.push({
      link: a.href,
      gifUrl: src,
      previewUrl: src,
      title: img.alt || a.getAttribute('aria-label') || '',
      width: w,
      height: h,
    });
  }
  const tags = [];
  for (const el of document.querySelectorAll('.RelatedTag')) {
    const text = (el.textContent || '').trim();
    if (text) tags.push(text);
  }
  return { items, tags };
})()`

module.exports = function tenor(win) {
  const ses = session.fromPartition('tenor-picker')
  ses.setPermissionCheckHandler(() => false)
  ses.setPermissionRequestHandler((_contents, _permission, done) => done(false))
  ses.on('will-download', (e) => e.preventDefault())

  const mediaCache = new Map()
  const inflightMedia = new Map()
  let cacheBytes = 0

  let worker = null
  let workerQuery = ''
  let workerIdleTimer = null
  let searchSeq = 0
  // What the picker shows now, so loading more always adds to it.
  let shown = { url: '', items: [] }

  const trusted = (event) => !win.isDestroyed() && event.senderFrame === win.webContents.mainFrame

  function cacheGet(url) {
    const entry = mediaCache.get(url)
    if (!entry) return null
    mediaCache.delete(url)
    mediaCache.set(url, entry)
    return entry
  }

  function cacheSet(url, entry) {
    const size = entry.bytes.byteLength
    if (size > 8 * 1024 * 1024) return
    const prev = mediaCache.get(url)
    if (prev) {
      cacheBytes -= prev.bytes.byteLength
      mediaCache.delete(url)
    }
    mediaCache.set(url, entry)
    cacheBytes += size
    while (mediaCache.size > MAX_CACHE_ITEMS || cacheBytes > MAX_CACHE_BYTES) {
      const oldestKey = mediaCache.keys().next().value
      if (!oldestKey) break
      const oldest = mediaCache.get(oldestKey)
      cacheBytes -= oldest.bytes.byteLength
      mediaCache.delete(oldestKey)
    }
  }

  function destroyWorker() {
    clearTimeout(workerIdleTimer)
    workerIdleTimer = null
    workerQuery = ''
    if (worker && !worker.isDestroyed()) {
      try {
        worker.destroy()
      } catch {}
    }
    worker = null
  }

  function bumpWorkerIdle() {
    clearTimeout(workerIdleTimer)
    workerIdleTimer = setTimeout(destroyWorker, WORKER_IDLE_MS)
    workerIdleTimer.unref?.()
  }

  function ensureWorker() {
    if (worker && !worker.isDestroyed()) {
      bumpWorkerIdle()
      return worker
    }
    worker = new BrowserWindow({
      width: 1080,
      height: 1500,
      show: false,
      frame: false,
      skipTaskbar: true,
      focusable: false,
      paintWhenInitiallyHidden: true,
      webPreferences: {
        session: ses,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        disableDialogs: true,
        spellcheck: false,
        backgroundThrottling: false,
      },
    })
    const wc = worker.webContents
    wc.setAudioMuted(true)
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    const guardNav = (e, url) => {
      if (!tenorPage(e.url || url)) e.preventDefault()
    }
    wc.on('will-navigate', guardNav)
    wc.on('will-redirect', guardNav)
    wc.on('render-process-gone', () => {
      worker = null
      workerQuery = ''
    })
    worker.on('closed', () => {
      worker = null
      workerQuery = ''
    })
    bumpWorkerIdle()
    return worker
  }

  async function extractFromWorker(w) {
    if (!w || w.isDestroyed() || w.webContents.isDestroyed()) return { items: [], tags: [] }
    const raw = await w.webContents.executeJavaScript(EXTRACT_SCRIPT, true).catch(() => null)
    if (!raw || typeof raw !== 'object') return { items: [], tags: [] }
    return {
      items: sanitizeTenorItems(raw.items),
      tags: sanitizeTenorTags(raw.tags),
    }
  }

  async function waitForResults(w, seq, minCount, timeoutMs, known = []) {
    const deadline = Date.now() + timeoutMs
    let best = { items: known, tags: [] }
    while (Date.now() < deadline) {
      if (seq !== searchSeq || !w || w.isDestroyed()) return best
      const current = await extractFromWorker(w)
      best = {
        items: mergeTenorItems(best.items, current.items),
        tags: current.tags.length ? current.tags : best.tags,
      }
      if (best.items.length >= minCount) return best
      await new Promise((r) => setTimeout(r, 240))
    }
    return best
  }

  async function fastFetchSearch(url) {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), 7000)
    try {
      const res = await ses.fetch(url, {
        signal: abort.signal,
        credentials: 'omit',
        headers: {
          Accept: 'text/html,application/xhtml+xml',
        },
      })
      if (!res.ok) return { items: [], tags: [] }
      const html = await res.text()
      return parseTenorHtml(html)
    } catch {
      return { items: [], tags: [] }
    } finally {
      clearTimeout(timer)
    }
  }

  async function runSearch(query, page) {
    const seq = ++searchSeq
    const cleanQuery = String(query ?? '').trim()
    const targetUrl = searchURL(cleanQuery)
    const isMore = Number(page) > 0

    // Fast path for initial page: if Tenor returns SSR HTML with >= 6 GIFs, skip headless hydration.
    if (!isMore) {
      const fast = await fastFetchSearch(targetUrl)
      if (seq !== searchSeq) return { items: [], tags: [], stale: true }
      if (fast.items.length >= 6) {
        shown = { url: targetUrl, items: fast.items }
        return { items: fast.items, tags: fast.tags, hasMore: true }
      }
    }

    const w = ensureWorker()
    if (!isMore || workerQuery !== targetUrl) {
      workerQuery = ''
      let loadTimer
      const loadAbort = new Promise((_, reject) => {
        loadTimer = setTimeout(() => reject(new Error('Tenor search timed out.')), 18_000)
      })
      await Promise.race([
        w.webContents.loadURL(targetUrl).catch((e) => {
          if (e && e.code !== 'ERR_ABORTED') throw e
        }),
        loadAbort,
      ]).finally(() => clearTimeout(loadTimer))
      if (seq !== searchSeq) return { items: [], tags: [], stale: true }
      workerQuery = targetUrl
      const result = await waitForResults(w, seq, 12, 8000)
      bumpWorkerIdle()
      if (seq !== searchSeq) return { items: [], tags: [], stale: true }
      if (!result.items.length) {
        throw new Error('Tenor could not load. Check your connection, retry or use My GIFs.')
      }
      if (!isMore) {
        shown = { url: targetUrl, items: result.items }
        return { items: result.items, tags: result.tags, hasMore: result.items.length < 60 }
      }
    }

    // Load more: scroll the hidden worker down and collect newly hydrated items. After a fast
    // search the worker has only just opened the page and starts with the GIFs already shown.
    const known = shown.url === targetUrl ? shown.items : []
    const wanted = Math.min(60, known.length + 8)
    let result = { items: known, tags: [] }
    for (let step = 0; step < 3 && result.items.length < wanted; step++) {
      await w.webContents
        .executeJavaScript('window.scrollBy(0, Math.max(1200, document.body.scrollHeight * 0.45))', true)
        .catch(() => {})
      const next = await waitForResults(w, seq, wanted, step ? 1500 : 3000, result.items)
      if (seq !== searchSeq) return { items: [], tags: [], stale: true }
      result = { items: next.items, tags: next.tags.length ? next.tags : result.tags }
    }
    bumpWorkerIdle()
    shown = { url: targetUrl, items: result.items }
    return {
      items: result.items,
      tags: result.tags,
      hasMore: result.items.length > known.length && result.items.length < 60,
    }
  }

  async function loadMedia(url) {
    const valid = previewMediaURL(url)
    if (!valid) throw new Error('Invalid Tenor media URL.')
    const cached = cacheGet(valid)
    if (cached) return cached
    const existing = inflightMedia.get(valid)
    if (existing) return existing
    const job = (async () => {
      const abort = new AbortController()
      const timer = setTimeout(() => abort.abort(), 16_000)
      try {
        const result = await fetchPreviewMedia(ses.fetch.bind(ses), valid, abort.signal)
        cacheSet(valid, result)
        return result
      } finally {
        clearTimeout(timer)
        inflightMedia.delete(valid)
      }
    })()
    inflightMedia.set(valid, job)
    return job
  }

  ipcMain.handle('tenor:search', async (event, payload) => {
    if (!trusted(event)) throw new Error('Unknown window')
    const query = payload && typeof payload === 'object' ? payload.query : ''
    const page = payload && typeof payload === 'object' ? payload.page : 0
    return runSearch(query, page)
  })

  ipcMain.handle('tenor:media', async (event, url) => {
    if (!trusted(event)) throw new Error('Unknown window')
    const { bytes, mime } = await loadMedia(url)
    return { bytes, mime }
  })

  ipcMain.handle('tenor:select', async (event, src, link) => {
    if (!trusted(event)) throw new Error('Unknown window')
    const validGif = gifURL(src)
    if (!validGif || !tenorPage(link)) throw new Error('Choose a GIF from Tenor.')
    const cached = cacheGet(validGif)
    if (cached && cached.mime === 'image/gif') {
      return {
        bytes: cached.bytes,
        link,
        name: new URL(validGif).pathname.split('/').pop() || 'tenor.gif',
      }
    }
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), 20_000)
    try {
      const bytes = await selectedGif(ses.fetch.bind(ses), validGif, abort.signal)
      cacheSet(validGif, { bytes, mime: 'image/gif' })
      return {
        bytes,
        link,
        name: new URL(validGif).pathname.split('/').pop() || 'tenor.gif',
      }
    } finally {
      clearTimeout(timer)
    }
  })

  ipcMain.on('tenor:close', (event) => {
    if (!trusted(event)) return
    searchSeq++
    destroyWorker()
  })

  win.webContents.on('did-start-loading', destroyWorker)
  win.webContents.on('render-process-gone', destroyWorker)
  win.on('closed', destroyWorker)
}
