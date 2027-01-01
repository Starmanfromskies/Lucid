const {
  app,
  BrowserWindow,
  session,
  desktopCapturer,
  dialog,
  shell,
  ipcMain,
  clipboard,
  safeStorage,
  Tray,
  Menu,
  nativeImage,
  systemPreferences,
  screen,
  powerSaveBlocker,
} = require('electron')
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const { spawn } = require('node:child_process')
const updates = require('./update.cjs')
const appSettings = require('./settings.cjs')
const { trayAnimator, trayMenu } = require('./tray.cjs')
const { createNotificationCenter } = require('./notifications.cjs')
const { createStreamOverlay } = require('./stream-overlay.cjs')
const { createLaunchUpdater, isCompactUpdater, cardOrigin } = require('./launch-updater.cjs')
const {
  SLOW_THRESHOLD_MS,
  STALL_TIMEOUT_MS,
  FORCE_REVEAL_EXTRA_MS,
  planRecovery,
  createLaunchHealth,
} = require('./launch-health.cjs')
const { normal, minimum, destination, cards, cardRegion, splashOptions } = require('./launch.cjs')
const network = require('./network.cjs')
const { createSessionStore } = require('./session-store.cjs')
const { ownFile } = require('./own-files.cjs')
const { scheme, createSignInLink } = require('./sign-in-link.cjs')
const { appId, taskbarDetails, brandWindow } = require('./identity.cjs')
const linux = process.platform === 'linux' ? require('./linux.cjs') : null
const supportLink = 'https://t.me/lucid_support'
const reducedMotion = () => systemPreferences.getAnimationSettings?.().prefersReducedMotion ?? false
app.setName('Lucid')
if (linux) app.enableSandbox()
// Keep the existing account, preferences, Chromium storage and single-instance lock.
const profile = path.join(app.getPath('appData'), linux ? 'lucid' : 'Driftcall')
fs.mkdirSync(profile, { recursive: true, ...(linux ? { mode: 0o700 } : {}) })
app.setPath('userData', profile)
app.setPath('sessionData', profile)
app.on('window-all-closed', () => app.quit())
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? appId : appId + '.dev')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
// Route Chromium's AEC through the audio service so Web Audio playback
// (webAudioMix, Soundboard and cues) is cancelled on open microphones.
// Enable platform hardware video encoding across AMD, NVIDIA, and Intel GPUs:
// - Windows MediaFoundation (including H.264 CBP 42e01f)
// - Linux VA-API (including NVIDIA libva-nvidia-driver bridge)
app.commandLine.appendSwitch(
  'enable-features',
  process.platform === 'win32'
    ? 'ChromeWideEchoCancellation,AcceleratedVideoEncoder,PlatformH264CbpEncoding,MediaFoundationH264CbpEncoding'
    : process.platform === 'linux'
      ? 'ChromeWideEchoCancellation,AcceleratedVideoEncoder,VaapiVideoEncoder,VaapiVideoDecoder,VaapiOnNvidiaGPUs,VaapiIgnoreDriverChecks,PlatformH264CbpEncoding'
      : 'ChromeWideEchoCancellation,PlatformH264CbpEncoding',
)
// Keep voice, WebRTC keepalives and chat sockets responsive when Lucid is
// minimized, in the tray or behind fullscreen games on Windows 11.
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
// Linux: without DbusSecretPortal the keyring asks a second time after Escape.
app.commandLine.appendSwitch(
  'disable-features',
  'DbusSecretPortal,CalculateNativeWinOcclusion,UseEcoQoSForBackgroundProcess',
)
const signInLink = createSignInLink()
let win,
  splash,
  tray,
  wave,
  quitting = false,
  selection,
  available = [],
  availableTimer,
  latest,
  updating = false,
  powerBlocker = null,
  settings = { ...appSettings.defaults }
if (!app.requestSingleInstanceLock()) app.quit()
else {
  signInLink.offer(process.argv)
  // Only the installed app opens the links of the website. The Debian package registers them itself.
  if (process.platform === 'win32' && app.isPackaged) app.setAsDefaultProtocolClient(scheme)
  // A sign-in launch while Lucid is already running leaves the window as it is.
  app.on('second-instance', (_event, argv) => {
    if (signInLink.offer(argv) && win && !win.isDestroyed()) win.webContents.send('sign-in-link')
    if (!appSettings.launchedHidden(argv)) showWindow()
  })
  app.on('before-quit', () => {
    quitting = true
  })
  app.on('will-quit', () => {
    if (powerBlocker !== null && powerSaveBlocker.isStarted(powerBlocker)) powerSaveBlocker.stop(powerBlocker)
    powerBlocker = null
    wave?.stop()
    tray?.destroy()
  })
  app.whenReady().then(start)
}

async function openLink(link) {
  const url = new URL(link)
  if (['https:', 'http:'].includes(url.protocol)) await shell.openExternal(url.href)
}

function showWindow() {
  if (splash && !splash.isDestroyed()) {
    if (splash.isMinimized()) splash.restore()
    splash.show()
    splash.focus()
    return
  }
  if (!win || win.isDestroyed()) return
  // A crashed page leaves a dead window behind. Opening Lucid again has to bring it back.
  if (win.webContents.isCrashed())
    void win.loadFile(path.join(__dirname, '../dist/index.html')).catch(() => {})
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

let lastMenuKey,
  trayState = {},
  menuIcons = {},
  trayArt
function updateTray(state = {}) {
  trayState = state
  wave.update(state)
  const { signedIn, inCall, channelName, muted, deafened, sharing } = state
  const key = JSON.stringify([
    signedIn,
    inCall,
    channelName,
    muted,
    deafened,
    sharing,
    state.connected,
    state.online,
    state.serverName,
    state.manualMute,
  ])
  if (key === lastMenuKey) return
  lastMenuKey = key
  // Prevent OS app suspension during active calls while visual animations stay
  // paused independently via `syncMotion` when the window is hidden.
  if (inCall) {
    if (powerBlocker === null || !powerSaveBlocker.isStarted(powerBlocker))
      powerBlocker = powerSaveBlocker.start('prevent-app-suspension')
  } else if (powerBlocker !== null) {
    if (powerSaveBlocker.isStarted(powerBlocker)) powerSaveBlocker.stop(powerBlocker)
    powerBlocker = null
  }
  if (
    win &&
    !win.isDestroyed() &&
    !win.webContents.isDestroyed() &&
    win.webContents.getBackgroundThrottling()
  )
    win.webContents.setBackgroundThrottling(false)

  const send = (action) => () => {
    if (action === 'settings' || action === 'show-call') showWindow()
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed())
      win.webContents.send('tray-action', action)
  }
  if (!tray || tray.isDestroyed()) return
  const { items, tooltip } = trayMenu(state, menuIcons, showWindow, send, () => app.quit())
  tray.setToolTip(tooltip)
  tray.setContextMenu(Menu.buildFromTemplate(items))
}

async function start() {
  if (process.platform === 'win32' && app.isPackaged && process.env.APPDATA)
    require('./identity.cjs').separateDevShortcut(
      shell,
      path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    )
  const folder = app.getPath('userData'),
    sessionFile = path.join(folder, 'account.bin'),
    inviteFile = path.join(folder, 'owner-invite'),
    settingsFile = path.join(folder, 'settings.json')
  const sessions = createSessionStore({ file: sessionFile, storage: safeStorage, linux })
  settings = appSettings.load(settingsFile)
  // Not every Linux desktop exposes a tray. Hiding on close is opt-in there.
  if (linux && !fs.existsSync(settingsFile)) settings.closeToTray = false
  const ses = session.defaultSession
  const health = createLaunchHealth(folder)
  const launchBoot = health.beginLaunch({ version: app.getVersion(), platform: process.platform })
  let incidentSeq = 0
  let rendererCrashCount = 0
  let loadFailCount = 0
  let incidentsConsumed = false
  const pushIncident = (incident, { persist = true } = {}) => {
    const tagged = {
      id: Date.now() + '-' + ++incidentSeq,
      ...incident,
    }
    const stored = persist || !incidentsConsumed ? health.recordIncident(tagged) : tagged
    const payload = stored ? { ...stored, id: tagged.id } : tagged
    if (incidentsConsumed && win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send('diag-incident', payload)
    }
    return payload
  }
  app.on('child-process-gone', (_event, details) => {
    if (!details || details.reason === 'clean-exit') return
    if (details.type === 'GPU' || details.reason === 'crashed' || details.reason === 'oom') {
      pushIncident(
        {
          kind: details.type === 'GPU' ? 'gpu_process_crash' : 'child_process_crash',
          reason: details.reason,
          message: `${details.type} process exited (${details.reason}, code ${details.exitCode})`,
        },
        { persist: true },
      )
    }
  })
  network.init(folder)
  health.setStage('routing')
  const routing = network
    .boot(ses, (value) => {
      if (win && !win.isDestroyed()) win.webContents.send('route-change', value)
    })
    .catch(() => {})
  // Limit the renderer's dynamic connect-src to pinned Lucid hosts.
  ses.webRequest.onBeforeRequest((details, done) => {
    let url
    try {
      url = new URL(details.url)
    } catch {
      return done({ cancel: true })
    }
    // The pages of Lucid come from its own folders. Any other file, also on a network share, stays closed.
    if (url.protocol === 'file:') return done({ cancel: !ownFile(details.url) })
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) return done({})
    const isCoreHost = url.hostname === network.core.host
    const endpoint = network.lookup(url.hostname)
    const expectedPort = isCoreHost ? (network.core.port ?? 443) : (endpoint?.port ?? 443)
    done({
      cancel:
        !endpoint ||
        Number(url.port || 443) !== expectedPort ||
        !['https:', 'wss:'].includes(url.protocol) ||
        (!isCoreHost && !/^\/rtc(?:\/|$)/.test(url.pathname)),
    })
  })
  ses.setCertificateVerifyProc(({ hostname, certificate }, done) => {
    const endpoint = network.lookup(hostname)
    if (!endpoint) return done(-2)
    try {
      const cert = new crypto.X509Certificate(certificate.data)
      if (cert.fingerprint256 === endpoint.pin) return done(0)
      if (hostname === network.core.host && network.trustedCorePin(cert.fingerprint256)) return done(0)
      return done(-2)
    } catch {
      return done(-2)
    }
  })
  const popouts = new Set()
  const isPopoutContents = (contents) => {
    for (const child of popouts) {
      if (!child.isDestroyed() && child.webContents === contents) return true
    }
    return false
  }
  const allowed = (contents, permission) =>
    (contents === win?.webContents &&
      ['media', 'display-capture', 'speaker-selection', 'fullscreen'].includes(permission)) ||
    (isPopoutContents(contents) && permission === 'fullscreen')
  ses.setPermissionCheckHandler(allowed)
  ses.setPermissionRequestHandler((contents, permission, done) => done(allowed(contents, permission)))
  ses.setDisplayMediaRequestHandler((req, done) => {
    const choice = selection
    selection = null
    if (!choice || req.frame !== win.webContents.mainFrame) return done({})
    done({ video: choice.source, ...(choice.audio && req.audioRequested ? { audio: 'loopback' } : {}) })
  })
  const startHidden = appSettings.launchedHidden(process.argv)
  const identity = taskbarDetails({
    packaged: app.isPackaged,
    resources: process.resourcesPath,
    root: app.getAppPath(),
    exe: process.execPath,
    exists: fs.existsSync,
  })
  const defaultIcon = nativeImage.createFromPath(path.join(__dirname, 'icon.png'))
  let currentIcon = defaultIcon
  const area = screen.getPrimaryDisplay().workArea
  win = new BrowserWindow({
    title: 'Lucid',
    width: Math.min(area.width, normal.width),
    height: Math.min(area.height, normal.height),
    minWidth: Math.min(area.width, minimum.width),
    minHeight: Math.min(area.height, minimum.height),
    frame: false,
    show: false,
    backgroundColor: '#141519',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      additionalArguments: startHidden ? [] : ['--lucid-main'],
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  })

  brandWindow(win, identity, () => currentIcon)
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (frameName === 'lucid-stream-popout' && (url === '' || url === 'about:blank')) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          title: 'Lucid — Stream',
          width: 1080,
          height: 640,
          minWidth: 420,
          minHeight: 260,
          frame: false,
          autoHideMenuBar: true,
          resizable: true,
          backgroundColor: '#090a0d',
          icon: currentIcon,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            backgroundThrottling: false,
          },
        },
      }
    }
    return { action: 'deny' }
  })
  win.webContents.on('did-create-window', (child) => {
    popouts.add(child)
    child.setMenuBarVisibility(false)
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    child.webContents.on('will-navigate', (e) => e.preventDefault())
    brandWindow(child, identity, () => currentIcon)
    child.once('closed', () => popouts.delete(child))
  })
  const notifications = createNotificationCenter({
    BrowserWindow,
    screen,
    ipcMain,
    iconPath: path.join(__dirname, 'icon.png'),
    showMainWindow: showWindow,
    onAction(action) {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('notify-action', action)
      }
    },
  })
  const streamOverlay = createStreamOverlay({
    BrowserWindow,
    screen,
    ipcMain,
    iconPath: path.join(__dirname, 'icon.png'),
    onHostPacket(packet) {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('stream-overlay:packet', packet)
      }
    },
    onHostControl(action) {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('stream-overlay:control', action)
      }
    },
  })
  let lastSharedDisplayId = ''
  let onMainCrashDuringLaunch = null
  let onMainLoadFailDuringLaunch = null
  let onMainUnresponsiveDuringLaunch = null
  win.webContents.on('render-process-gone', (_event, details) => {
    notifications.clearAll()
    streamOverlay.stop()
    if (quitting || details?.reason === 'clean-exit') return
    rendererCrashCount++
    pushIncident(
      {
        kind: 'renderer_crash',
        reason: details?.reason || 'crashed',
        message: `Renderer process terminated (${details?.reason || 'crashed'}, code ${details?.exitCode ?? 'unknown'})`,
      },
      { persist: true },
    )
    if (onMainCrashDuringLaunch) {
      onMainCrashDuringLaunch(details)
      return
    }
    if (!win.isDestroyed() && rendererCrashCount <= 2) {
      void win.loadFile(path.join(__dirname, '../dist/index.html')).catch(() => {})
    }
  })
  win.webContents.on('unresponsive', () => {
    if (quitting) return
    pushIncident(
      {
        kind: 'renderer_unresponsive',
        reason: 'Main window stopped responding',
      },
      { persist: true },
    )
    onMainUnresponsiveDuringLaunch?.()
  })
  win.webContents.on('did-fail-load', (_event, code, desc, _url, isMainFrame) => {
    if (!isMainFrame || code === -3 || quitting) return
    loadFailCount++
    pushIncident(
      {
        kind: 'load_failed',
        reason: `${desc || 'Load failed'} (${code})`,
      },
      { persist: true },
    )
    onMainLoadFailDuringLaunch?.(code, desc)
  })
  win.webContents.on('did-start-loading', () => {
    notifications.clearAll()
    streamOverlay.stop()
  })
  app.on('before-quit', () => {
    notifications.destroy()
    streamOverlay.destroy()
    for (const child of popouts) {
      if (!child.isDestroyed()) child.destroy()
    }
    popouts.clear()
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  require('./tenor.cjs')(win)
  const spotifyFile = createSessionStore({
    file: path.join(folder, 'spotify.bin'),
    storage: safeStorage,
    linux,
  })
  const spotify = require('./spotify.cjs')(win, {
    store: { load: spotifyFile.wait, save: spotifyFile.save, clear: spotifyFile.clear },
    openBrowser: (link) => shell.openExternal(link),
    clipboard: { read: () => clipboard.readText(), write: (text) => clipboard.writeText(text) },
    show: showWindow,
  })
  app.on('before-quit', spotify.close)
  tray = new Tray(path.join(__dirname, 'icon.png'))
  wave = trayAnimator(tray, reducedMotion)
  tray.on('click', showWindow)
  function syncMotion() {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return
    const hidden = !win.isVisible() || win.isMinimized()
    win.webContents.send('window-motion', hidden, !focused())
  }
  const focused = require('./focus.cjs').trackFocus(win, () => syncMotion())
  for (const event of ['show', 'hide', 'minimize', 'restore', 'focus', 'blur']) win.on(event, syncMotion)
  win.webContents.on('did-finish-load', syncMotion)
  win.webContents.on('render-process-gone', () => updateTray())
  updateTray()
  // Windows can end the session without sending Electron's before-quit event.
  win.on('session-end', () => {
    quitting = true
  })
  win.on('close', (event) => {
    if (quitting) return
    event.preventDefault()
    if (settings.closeToTray) win.hide()
    else app.quit()
  })
  // Only the app's own top-level page may use the desktop bridge.
  const trusted = (event) => !win.isDestroyed() && event.senderFrame === win.webContents.mainFrame
  const handle = (name, fn) =>
    ipcMain.handle(name, (event, ...args) => {
      if (!trusted(event)) throw Error('Unknown window')
      return fn(...args)
    })
  const on = (name, fn) =>
    ipcMain.on(name, (event, ...args) => {
      if (trusted(event)) fn(...args)
    })
  const stageMessage = (stage) =>
    ({
      boot: 'Starting Lucid…',
      routing: 'Finding best network route…',
      init: 'Initializing desktop session…',
      state: 'Connecting to Lucid servers…',
      messages: 'Loading messages…',
      update: 'Checking for updates…',
      expanding: 'Opening Lucid…',
    })[stage] || 'Still connecting to Lucid…'

  const clearAppCache = async () => {
    await ses.clearCache().catch(() => {})
    if (typeof ses.clearCodeCaches === 'function') {
      await ses.clearCodeCaches({}).catch(() => {})
    }
  }

  if (startHidden) {
    win.webContents.once('did-finish-load', () => health.markReady())
  }

  if (!startHidden) {
    const layer = (splash = new BrowserWindow({
      ...splashOptions(win.getBounds()),
      icon: path.join(__dirname, 'icon.png'),
      webPreferences: {
        preload: path.join(__dirname, 'splash.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    }))
    brandWindow(layer, identity, () => defaultIcon)
    let dismissed = false,
      revealed = false,
      readyResolved = false,
      watchdogTriggered = false,
      launchUpdating = false,
      recoveryAttempt = 0,
      card = 'hidden',
      expanding = false,
      cardTimer,
      slowTimer,
      stallTimer,
      forceTimer

    // Linux keeps the whole window until this is checked there.
    const shape = (...names) => {
      if (!linux && !layer.isDestroyed())
        layer.setShape(names.length ? [cardRegion(layer.getBounds(), ...names)] : [])
    }
    shape(card)
    // The region covers the old and the new card until the animation in src/launch.css ends.
    const setCard = (name) => {
      if (expanding || name === card || !Object.hasOwn(cards, name)) return
      clearTimeout(cardTimer)
      shape(card, name)
      card = name
      cardTimer = setTimeout(() => shape(name), 520)
    }

    const clearWatchdog = () => {
      clearTimeout(slowTimer)
      clearTimeout(stallTimer)
      clearTimeout(forceTimer)
      slowTimer = undefined
      stallTimer = undefined
      forceTimer = undefined
      onMainCrashDuringLaunch = null
      onMainLoadFailDuringLaunch = null
      onMainUnresponsiveDuringLaunch = null
    }
    const sendHealth = (payload) => {
      if (!layer.isDestroyed() && !layer.webContents.isDestroyed()) {
        layer.webContents.send('intro-health', payload)
      }
    }
    const reveal = () => {
      if (revealed || quitting || win.isDestroyed()) return
      revealed = true
      splash = undefined
      clearWatchdog()
      if (dismissed) return
      if (!layer.isDestroyed()) {
        const bounds = layer.getBounds()
        win.setBounds(destination(bounds, screen.getDisplayMatching(bounds).workArea))
        if (layer.isMinimized()) {
          win.showInactive()
          win.minimize()
          return
        }
        if (linux) win.show()
        else win.showInactive()
        if (!linux && !layer.isDestroyed()) layer.moveAbove(win.getMediaSourceId())
      } else win.show()
    }
    const finish = () => {
      clearWatchdog()
      const focus = !layer.isDestroyed() && layer.isFocused()
      reveal()
      if (!layer.isDestroyed()) layer.destroy()
      if (focus && !dismissed && !win.isDestroyed() && win.isVisible()) win.focus()
    }
    let ready
    const initialScreen = new Promise((resolve) => {
      ready = () => {
        if (readyResolved) return
        readyResolved = true
        clearWatchdog()
        health.markReady()
        resolve()
      }
    })
    // Opens Lucid although loading did not finish. Support details that somebody is reading stay until they
    // continue, because the launch screen is ready then and waits for them.
    const openAnyway = () => {
      ready()
      if (card !== 'open') finish()
    }
    const launchUpdater = createLaunchUpdater({
      updates,
      app,
      spawn,
      isLinux: Boolean(linux),
      currentVersion: app.getVersion(),
      getTempDir: () => app.getPath('temp'),
      sendToSplash: (status) => {
        launchUpdating = Boolean(status && status.stage && status.stage !== 'idle')
        if (launchUpdating) health.setStage('update')
        if (!layer.isDestroyed() && !layer.webContents.isDestroyed()) {
          layer.webContents.send('intro-update', status)
        }
      },
      getSplashBounds: () => (!layer.isDestroyed() ? layer.getBounds() : null),
      quitApp: () => {
        clearWatchdog()
        quitting = true
        app.quit()
      },
    })

    const runRecoveryAction = async (action, manual = false) => {
      const snap = health.peekState()
      if (manual) {
        pushIncident(
          {
            kind: 'launch_stall',
            stage: snap.stage,
            elapsedMs: snap.elapsedMs,
            action: 'manual:' + action,
            routeReachable: network.status().reachable,
            reason: `User triggered launcher recovery (${action})`,
          },
          { persist: true },
        )
      }
      if (action === 'open' || action === 'reveal-main') {
        launchUpdater.cancel()
        if (!manual) return openAnyway()
        ready()
        finish()
        return
      }
      if (action === 'cancel-update') {
        launchUpdater.cancel()
        launchUpdating = false
        if (!layer.isDestroyed() && !layer.webContents.isDestroyed()) {
          layer.webContents.send('intro-update', { stage: 'idle' })
        }
        return
      }
      if (action === 'reset-session') {
        sendHealth({
          state: 'recovering',
          stage: snap.stage,
          elapsedMs: snap.elapsedMs,
          message: 'Signing out and opening login screen…',
          action,
        })
        sessions.clear()
        await clearAppCache()
        if (!win.isDestroyed()) {
          void win.loadFile(path.join(__dirname, '../dist/index.html')).catch(() => {})
        }
        return
      }
      if (action === 'clear-cache' || action === 'clear-cache-reload') {
        sendHealth({
          state: 'recovering',
          stage: snap.stage,
          elapsedMs: snap.elapsedMs,
          message: 'Clearing cache and reloading Lucid…',
          action,
          suggestResetSession: fs.existsSync(sessionFile),
          suggestClearCache: true,
        })
        await clearAppCache()
        if (!win.isDestroyed()) {
          void win.loadFile(path.join(__dirname, '../dist/index.html')).catch(() => {})
        }
        return
      }
      // Default: 'retry' or 'retry-route'
      sendHealth({
        state: 'recovering',
        stage: snap.stage,
        elapsedMs: snap.elapsedMs,
        message: 'Retrying network route and reconnecting…',
        action: 'retry-route',
        suggestResetSession: fs.existsSync(sessionFile),
        suggestClearCache: true,
      })
      await network.choose(true, undefined, true).catch(() => {})
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send('launch-retry')
      }
    }

    const triggerWatchdog = async (reasonOverride) => {
      if (readyResolved || revealed || quitting) return
      const snap = health.peekState()
      if (launchUpdating && snap.stage !== 'update') return
      watchdogTriggered = true
      recoveryAttempt++
      const routeReachable = network.status().reachable
      const hasSession = fs.existsSync(sessionFile)
      const plan = planRecovery({
        stage: snap.stage,
        attempt: recoveryAttempt,
        consecutiveFailures: launchBoot.consecutiveFailures,
        routeReachable,
        hasSession,
      })
      pushIncident(
        {
          kind: 'launch_stall',
          stage: snap.stage,
          elapsedMs: snap.elapsedMs,
          action: plan.action,
          routeReachable,
          consecutiveFailures: launchBoot.consecutiveFailures,
          reason: reasonOverride || plan.label,
        },
        { persist: true },
      )
      sendHealth({
        state: 'recovering',
        stage: snap.stage,
        elapsedMs: snap.elapsedMs,
        message: plan.label,
        action: plan.action,
        suggestResetSession: plan.suggestResetSession,
        suggestClearCache: plan.suggestClearCache,
      })
      await runRecoveryAction(plan.action, false)
      clearTimeout(forceTimer)
      forceTimer = setTimeout(() => {
        if (readyResolved || revealed || quitting) return
        const late = health.peekState()
        pushIncident(
          {
            kind: 'launch_stall',
            stage: late.stage,
            elapsedMs: late.elapsedMs,
            action: 'force-reveal',
            routeReachable: network.status().reachable,
            reason: 'Auto-recovery timed out — forced main window open',
          },
          { persist: true },
        )
        openAnyway()
      }, FORCE_REVEAL_EXTRA_MS)
      forceTimer.unref?.()
    }

    const armWatchdog = () => {
      clearTimeout(slowTimer)
      clearTimeout(stallTimer)
      slowTimer = setTimeout(() => {
        if (readyResolved || revealed || quitting || launchUpdating) return
        const snap = health.peekState()
        sendHealth({
          state: 'slow',
          stage: snap.stage,
          elapsedMs: snap.elapsedMs,
          message: stageMessage(snap.stage),
        })
      }, SLOW_THRESHOLD_MS)
      slowTimer.unref?.()
      stallTimer = setTimeout(() => {
        void triggerWatchdog()
      }, STALL_TIMEOUT_MS)
      stallTimer.unref?.()
    }
    armWatchdog()

    onMainCrashDuringLaunch = () => {
      if (readyResolved || revealed || quitting) return
      if (rendererCrashCount <= 1) {
        void runRecoveryAction('clear-cache-reload', false)
      } else openAnyway()
    }
    onMainLoadFailDuringLaunch = () => {
      if (readyResolved || revealed || quitting) return
      if (loadFailCount <= 1) {
        void runRecoveryAction('clear-cache-reload', false)
      } else openAnyway()
    }
    onMainUnresponsiveDuringLaunch = () => {
      if (readyResolved || revealed || quitting) return
      if (health.peekState().elapsedMs >= SLOW_THRESHOLD_MS) {
        void triggerWatchdog('Main renderer became unresponsive during launch')
      }
    }

    layer.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    layer.webContents.on('will-navigate', (e) => e.preventDefault())
    layer.webContents.once('did-finish-load', () => {
      if (!layer.isDestroyed()) layer.show()
      if (app.isPackaged && !linux) {
        void routing
          .then(() => launchUpdater.runStartupCheck({ timeoutMs: 3500, stallTimeoutMs: STALL_TIMEOUT_MS }))
          .then((res) => {
            if (res?.stalled) {
              pushIncident(
                {
                  kind: 'launch_stall',
                  stage: 'update',
                  action: 'cancel-update',
                  reason: 'Startup update download stalled for 20s and was skipped',
                },
                { persist: true },
              )
            }
          })
          .catch(() => {})
      }
    })
    layer.once('closed', () => {
      clearWatchdog()
      launchUpdater.cancel()
      reveal()
    })
    layer.webContents.once('render-process-gone', (_event, details) => {
      if (!quitting && details?.reason !== 'clean-exit') {
        pushIncident(
          {
            kind: 'renderer_crash',
            stage: health.peekState().stage,
            reason: `Splash renderer terminated (${details?.reason || 'crashed'})`,
          },
          { persist: true },
        )
      }
      launchUpdater.cancel()
      finish()
    })
    layer.on('close', () => {
      clearWatchdog()
      launchUpdater.cancel()
      if (!quitting && !revealed) {
        const snap = health.peekState()
        if (!readyResolved && (watchdogTriggered || snap.elapsedMs >= 8000)) {
          health.markAbandoned(`Launcher closed while stuck at stage "${snap.stage}"`)
        }
        dismissed = true
        if (watchdogTriggered) {
          quitting = true
          app.quit()
        } else {
          win.close()
        }
      }
    })
    on('launch-ready', () => ready())
    const intro = (name, action) =>
      ipcMain.handle(name, (event, ...args) => {
        if (layer.isDestroyed() || event.senderFrame !== layer.webContents.mainFrame)
          throw Error('Unknown window')
        return action(...args)
      })
    intro('intro-ready', () => initialScreen)
    intro('intro-control', (action) => {
      if (action === 'min') layer.minimize()
      else if (action === 'close') layer.close()
    })
    intro('intro-recover', (action) => {
      if (!['retry', 'clear-cache', 'reset-session', 'open'].includes(action)) return
      return runRecoveryAction(action, true)
    })
    intro('intro-card', setCard)
    intro('intro-support', () => openLink(supportLink))
    intro('intro-expand', async () => {
      expanding = true
      clearTimeout(cardTimer)
      shape()
      clearWatchdog()
      health.setStage('expanding')
      launchUpdater.cancel()
      if (!reducedMotion() && !layer.isMinimized()) await new Promise((resolve) => setTimeout(resolve, 620))
      setTimeout(finish, 300)
      reveal()
    })
    layer.loadFile(path.join(__dirname, '../dist/index.html')).catch(finish)
  }
  let stopGames
  function stopActivity() {
    stopGames?.()
    stopGames = undefined
  }
  win.webContents.on('render-process-gone', stopActivity)
  win.webContents.on('did-start-loading', stopActivity)
  app.on('before-quit', stopActivity)
  on('game-watch', (custom) => {
    stopActivity()
    if (!custom || typeof custom !== 'object') return
    stopGames = require('./games.cjs').observe(custom, (title) => {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('game-title', title)
    })
  })
  handle('chooseGame', async () => {
    const result = await dialog.showOpenDialog(win, {
      title: 'Choose a game',
      properties: ['openFile'],
      filters: linux ? [] : [{ name: 'Windows game', extensions: ['exe'] }],
    })
    return result.canceled ? null : path.basename(result.filePaths[0]).toLowerCase()
  })
  on('tray-state', (state) => updateTray(state && typeof state === 'object' ? state : {}))
  const loginItem = (values) =>
    appSettings.loginItem(values, {
      packaged: app.isPackaged,
      appPath: app.getAppPath(),
      execPath: process.execPath,
    })
  const startup = linux?.autostart(app.getPath('appData'), process.env.APPIMAGE || process.execPath)
  const setLogin = (values) => {
    if (startup) startup.save(values)
    else app.setLoginItemSettings(loginItem(values))
  }
  // Task Manager can disable the sign-in entry. Report what Windows will actually do.
  const currentSettings = () => {
    if (startup) return { ...settings, openAtLogin: startup.enabled() }
    if (!settings.openAtLogin || process.platform !== 'win32') return { ...settings }
    const { path: file, args } = loginItem(settings)
    const login = app.getLoginItemSettings({ path: file, args })
    return { ...settings, openAtLogin: login.executableWillLaunchAtLogin ?? login.openAtLogin }
  }
  handle('probeNodes', network.probe)
  handle('mediaUrl', network.mediaUrl)
  handle('appSettings', currentSettings)
  handle('setAppSettings', (changes) => {
    const next = appSettings.merge(settings, changes)
    const updateLogin = 'openAtLogin' in changes || 'startHidden' in changes
    if (updateLogin) setLogin(next)
    try {
      appSettings.save(settingsFile, next)
      settings = next
    } catch (error) {
      if (updateLogin) setLogin(settings)
      throw error
    }
    return currentSettings()
  })
  handle('route', async (retry) => {
    await routing
    if (retry) await network.choose(true, undefined, true)
    return network.status()
  })
  handle('init', async () => {
    await Promise.race([
      routing,
      new Promise((resolve) => {
        const t = setTimeout(resolve, 8000)
        t.unref?.()
      }),
    ])
    health.setStage('init')
    const { token, locked } = await sessions.start()
    let invite = ''
    try {
      invite = fs.readFileSync(inviteFile, 'utf8').trim()
    } catch {}
    return { version: app.getVersion(), token, invite, locked }
  })
  handle('savedSession', sessions.wait)
  handle('signInCode', () => signInLink.take())
  on('launch-stage', (stage) => health.setStage(stage))
  handle('startup-incidents', () => {
    incidentsConsumed = true
    return health.consumeIncidents()
  })
  on('report-incident', (incident) => {
    if (!incident || typeof incident !== 'object') return
    pushIncident(incident, { persist: true })
  })
  handle('launch-recover', async (action) => {
    if (action === 'clear-cache') {
      await clearAppCache()
      if (!win.isDestroyed()) void win.loadFile(path.join(__dirname, '../dist/index.html')).catch(() => {})
    } else if (action === 'reset-session') {
      sessions.clear()
      await clearAppCache()
      if (!win.isDestroyed()) void win.loadFile(path.join(__dirname, '../dist/index.html')).catch(() => {})
    } else if (action === 'retry') {
      await network.choose(true, undefined, true).catch(() => {})
    }
  })
  handle('gpuInfo', async () => {
    try {
      const status = app.getGPUFeatureStatus()
      const basic = await app.getGPUInfo('basic').catch(() => null)
      const devices = Array.isArray(basic?.gpuDevice) ? basic.gpuDevice : []
      const dev =
        devices.find((d) => d && d.active && d.vendorId !== 0x1414) ??
        devices.find((d) => d && d.vendorId !== 0x1414) ??
        devices.find((d) => d && d.active) ??
        devices[0]
      const vendorMap = {
        0x1002: 'AMD',
        0x10de: 'NVIDIA',
        0x8086: 'Intel',
        0x106b: 'Apple',
        0x1414: 'Microsoft',
      }
      const model = typeof dev?.deviceString === 'string' ? dev.deviceString : ''
      const mapped = dev?.vendorId ? vendorMap[dev.vendorId] : undefined
      const vendor =
        mapped ??
        (/nvidia|geforce|rtx|gtx/i.test(model)
          ? 'NVIDIA'
          : /amd|radeon/i.test(model)
            ? 'AMD'
            : /intel|arc|uhd|iris/i.test(model)
              ? 'Intel'
              : /apple/i.test(model)
                ? 'Apple'
                : 'Unknown')
      return {
        vendor,
        model,
        driver: typeof dev?.driverVersion === 'string' ? dev.driverVersion : '',
        videoEncode: status.video_encode || 'unknown',
        videoDecode: status.video_decode || 'unknown',
        compositor: status.gpu_compositing || 'unknown',
        deviceCount: devices.length,
      }
    } catch {
      return null
    }
  })
  handle('session', async (token) => {
    signInLink.drop()
    await sessions.save(token)
    // Signing out of Lucid also ends its access to the member's Spotify on this PC.
    if (!token) spotify.disconnect()
    if (token) fs.rmSync(inviteFile, { force: true })
  })
  handle('copy', (text) => clipboard.writeText(text))
  handle('paste', () => clipboard.readText())
  function refreshTrayArt() {
    if (!trayArt || !tray || tray.isDestroyed()) return
    const { frames, muted, idle, menu } = trayArt
    if (
      !Array.isArray(frames) ||
      !frames.length ||
      frames.length > 60 ||
      typeof muted !== 'string' ||
      typeof idle !== 'string' ||
      frames.some((data) => typeof data !== 'string')
    )
      return
    const size = Math.round(16 * screen.getPrimaryDisplay().scaleFactor)
    const raster = (data, width = size) =>
      nativeImage.createFromDataURL(data).resize({ width, height: width, quality: 'best' })
    const animation = frames.map((data) => raster(data))
    const dots = raster(muted),
      rest = raster(idle)
    if (dots.isEmpty() || rest.isEmpty() || !animation.length || animation.some((frame) => frame.isEmpty()))
      return
    menuIcons = Object.fromEntries(
      Object.entries({ ...menu, idle, muted }).map(([name, data]) => [name, raster(data, 16)]),
    )
    wave.icons({ idle: rest, muted: dots, frames: animation })
    lastMenuKey = undefined
    updateTray(trayState)
  }
  screen.on('display-metrics-changed', refreshTrayArt)
  handle('icon', (png, art) => {
    const icon = png
      ? nativeImage.createFromDataURL(png)
      : nativeImage.createFromPath(path.join(__dirname, 'icon.png'))
    if (!icon.isEmpty()) {
      currentIcon = icon
      win.setIcon(icon)
      trayArt = art
      refreshTrayArt()
    }
  })
  // The secret of each account that used Lucid on this PC. It survives a sign-out on purpose: without it
  // the member would need the recovery key at every sign-in.
  const secretFiles = new Map()
  const secretFile = (userId) => {
    if (!Number.isSafeInteger(userId) || userId < 1) throw Error('Unknown account')
    if (!secretFiles.has(userId))
      secretFiles.set(
        userId,
        createSessionStore({
          file: path.join(app.getPath('userData'), 'encryption-' + userId + '.bin'),
          storage: safeStorage,
          linux,
        }),
      )
    return secretFiles.get(userId)
  }
  handle('encryption-key:load', async (userId, wait) => {
    if (wait) return { secret: await secretFile(userId).wait(), locked: false }
    const { token, locked } = await secretFile(userId).start()
    return { secret: token, locked }
  })
  handle('encryption-key:save', async (userId, secret) => {
    if (typeof secret !== 'string' || !/^[0-9A-Z]{30}$/.test(secret)) throw Error('Unknown key')
    await secretFile(userId).save(secret)
    // Read it back. A key that only seemed to be saved would close the account at the next start.
    return (await secretFile(userId).start()).token === secret
  })
  handle('encryption-key:derive', require('./passwordKey.cjs'))
  handle('encryption-key:export', async (secret, username) => {
    if (typeof secret !== 'string' || !/^[0-9A-Z]{30}$/.test(secret)) throw Error('Unknown key')
    const name = String(username).replace(/[^\w.-]/g, '_')
    const result = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('documents'), 'Lucid recovery key ' + name + '.txt'),
      filters: [{ name: 'Text', extensions: ['txt'] }],
    })
    if (result.canceled) return false
    await fs.promises.writeFile(
      result.filePath,
      [
        'Lucid recovery key for ' + name,
        '',
        secret,
        '',
        'This key opens your encrypted messages on a new PC. Keep it private.',
        'Nobody can restore it for you, not even Lucid.',
        '',
      ].join('\r\n'),
      { mode: 0o600 },
    )
    return true
  })
  handle('download', async (id, name, token, key) => {
    const base = path.basename(name).replace(/[<>:"|?*\x00-\x1f]/g, '_')
    const result = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('downloads'), base),
    })
    if (result.canceled) return
    await require('./download.cjs')(
      id,
      result.filePath,
      token,
      (n) => {
        if (!win.isDestroyed()) win.webContents.send('transfer-progress', id, n)
      },
      key,
    )
  })
  handle('open', openLink)
  handle('save', async (name, data) => {
    const base = path.basename(name).replace(/[<>:"|?*\x00-\x1f]/g, '_')
    const result = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('downloads'), base),
    })
    if (result.canceled) return false
    await fs.promises.writeFile(result.filePath, Buffer.from(data, 'base64'))
    if (process.platform === 'win32')
      await fs.promises
        .writeFile(result.filePath + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n')
        .catch(() => {})
    return true
  })
  const clearSources = () => {
    clearTimeout(availableTimer)
    availableTimer = undefined
    available = []
  }
  win.on('hide', clearSources)
  win.webContents.on('did-start-loading', clearSources)
  app.on('before-quit', clearSources)
  handle('sources', async () => {
    clearSources()
    available = await desktopCapturer.getSources({
      types: ['window', 'screen'],
      thumbnailSize: { width: 384, height: 216 },
    })
    availableTimer = setTimeout(clearSources, 120_000)
    return available.map(({ id, name, thumbnail, display_id }) => ({
      id,
      name,
      thumbnail: thumbnail.toDataURL(),
      displayId: display_id || '',
    }))
  })
  handle('select', (id, audio) => {
    const source = available.find((s) => s.id === id)
    clearSources()
    if (!source) throw Error('Choose a window or screen again.')
    lastSharedDisplayId = source.display_id || ''
    selection = { source, audio: !linux && audio }
  })
  on('stream-overlay:start', (opts) => {
    const displayId = (opts && typeof opts.displayId === 'string' && opts.displayId) || lastSharedDisplayId
    streamOverlay.start({ displayId, enabled: opts?.enabled !== false })
  })
  on('stream-overlay:annotate', (opts) => {
    const displayId = (opts && typeof opts.displayId === 'string' && opts.displayId) || lastSharedDisplayId
    streamOverlay.setAnnotate({ ...(opts && typeof opts === 'object' ? opts : {}), displayId })
  })
  on('stream-overlay:sync', (payload) => {
    streamOverlay.sync(payload)
  })
  on('stream-overlay:stop', () => {
    streamOverlay.stop()
  })
  handle('check', async () => {
    latest = await (linux || updates).check(app.getVersion())
    return latest ? { version: latest.version, size: latest.size } : null
  })
  handle('upgrade', async () => {
    if (updating || !latest) throw Error('Check for updates again.')
    updating = true
    try {
      const sendProgress = (n) => {
        if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('progress', n)
      }
      if (linux) {
        await linux.install(latest, sendProgress)
        app.quit()
        return
      }
      const file = await updates.install(latest, app.getPath('temp'), sendProgress)
      const compact = isCompactUpdater(file)
      const origin = !win.isDestroyed() ? cardOrigin(win.getBounds()) : null
      const args = compact
        ? ['--auto', '--wait-pid=' + process.pid, ...(origin ? ['--x=' + origin.x, '--y=' + origin.y] : [])]
        : ['/S', '--updated', '--force-run']
      const child = spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: !compact })
      await new Promise((resolve, reject) => {
        child.once('spawn', resolve)
        child.once('error', reject)
      })
      child.unref()
      quitting = true
      app.quit()
    } finally {
      updating = false
    }
  })
  on('chrome', (what) => {
    if (what === 'min') win.minimize()
    if (what === 'max') win.isMaximized() ? win.unmaximize() : win.maximize()
    if (what === 'close') win.close()
  })
  on('popout-chrome', (what) => {
    for (const child of popouts) {
      if (child.isDestroyed()) continue
      if (what === 'min') child.minimize()
      else if (what === 'max') child.isMaximized() ? child.unmaximize() : child.maximize()
      else if (what === 'close') child.close()
    }
  })
  on('notify', (payload, body) => {
    if (typeof payload === 'string' && typeof body === 'string') {
      notifications.show({ kind: 'message', title: payload, body })
      return
    }
    if (payload && typeof payload === 'object') notifications.show(payload)
  })
  on('notify-dismiss', (id) => {
    if (typeof id === 'string') notifications.dismiss(id)
    else notifications.clearAll()
  })
  win.loadFile(path.join(__dirname, '../dist/index.html'))
}
