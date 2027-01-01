const { app, BrowserWindow, ipcMain, dialog } = require('electron')
const { join } = require('node:path')
const { spawn } = require('node:child_process')
const { createHash, X509Certificate } = require('node:crypto')
const { pathToFileURL } = require('node:url')
const { isIP } = require('node:net')
const tls = require('node:tls')
const https = require('node:https')
const fs = require('node:fs')
const { createAuthStore } = require('./auth-store.cjs')
const hello = require('./hello.cjs')
const smoke = process.argv.includes('--smoke-test')
app.setName('Lucid Admin')
app.setAppUserModelId('app.lucid.admin')
process.on('uncaughtException', (error) => {
  const detail = error instanceof Error ? error.stack || error.message : String(error)
  console.error('Lucid Admin startup failed:', detail)
  if (!smoke && app.isReady()) dialog.showErrorBox('Lucid Admin failed to start', detail)
  app.exit(1)
})
const root = app.isPackaged ? __dirname : join(__dirname, '..')
const net = require(join(root, 'desktop/network.cjs'))
const updates = require(join(root, 'desktop/update.cjs'))
const passwordKey = require(join(root, 'desktop/passwordKey.cjs'))
let remote
const coreVersion = require('./core-version.cjs')
const loadRemote = () => (remote ??= require('./remote.cjs'))
let authStore
const getAuthStore = () => (authStore ??= createAuthStore(app.getPath('userData')))
let generatedKey
let win,
  token = '',
  legacy = false,
  busy = false,
  latest,
  currentCore = null,
  bundledCorePromise = null,
  discoveredCores = []

function activeAdminCore() {
  if (currentCore) return currentCore
  if (typeof net.routed === 'function') return net.routed()
  return net.core
}

function coreCandidates() {
  const list = []
  const seen = new Set()
  const add = (ep) => {
    if (!ep || !ep.host) return
    const key = `${ep.host}:${ep.port ?? 443}|${ep.agent ? 'routed' : 'direct'}`
    if (seen.has(key)) return
    seen.add(key)
    list.push(ep)
  }
  if (currentCore) add(currentCore)
  if (typeof net.routed === 'function') add(net.routed())
  add(net.core)
  if (typeof net.allCores === 'function') {
    for (const c of net.allCores()) add(c)
  }
  for (const c of discoveredCores) add(c)
  return list
}

function isTransportError(err) {
  if (!err) return false
  const code = String(err.code || '')
  const msg = String(err.message || '')
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return true
  if (/^(E|ERR_TLS|ERR_SOCKET|HPE_|UND_ERR_)/.test(code)) return true
  return /Server unavailable|socket hang up|ECONN|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|network|aborted|timed out/i.test(
    msg,
  )
}

async function api(name, body, session = token) {
  const tried = new Set()
  let lastError
  let refreshedRoutes = false
  for (let pass = 0; pass < 2; pass++) {
    const candidates = coreCandidates()
    for (const ep of candidates) {
      const key = `${ep.host}:${ep.port ?? 443}|${ep.agent ? 'routed' : 'direct'}`
      if (tried.has(key)) continue
      tried.add(key)
      try {
        const res = await net.request(ep, '/api/' + name, body, session, 30000)
        currentCore = ep
        return res
      } catch (err) {
        lastError = err
        if (!isTransportError(err)) throw err
      }
    }
    if (!refreshedRoutes && typeof net.choose === 'function') {
      refreshedRoutes = true
      await net.choose(true).catch(() => {})
    } else {
      break
    }
  }
  throw lastError || Error('No Lucid Core servers are reachable.')
}

const admin = (body) => api('admin', body)

function rememberCoresFromDashboard(dash) {
  if (!dash || !Array.isArray(dash.cores)) return
  const next = []
  for (const c of dash.cores) {
    if (!c || c.primary || c.id === 0 || c.enabled === 0 || !c.host || !c.cert) continue
    try {
      const ca = new X509Certificate(c.cert)
      next.push({
        host: c.host,
        port: Number(c.port) || 443,
        ca: ca.toString(),
        pin: ca.fingerprint256,
      })
    } catch {}
  }
  if (next.length) discoveredCores = next
}

const BUNDLED_CORE_FILES = [
  'addons.mts',
  'admin.mjs',
  'callGuard.mts',
  'customization.mjs',
  'diagnostics.mjs',
  'encryption.mts',
  'entitlements.mts',
  'features.mjs',
  'fleet.mjs',
  'index.mjs',
  'limits.mts',
  'livekit.mjs',
  'node.mjs',
  'mail.mts',
  'mailPage.mts',
  'pictureLimits.mts',
  'pictures.mts',
  'portal.mjs',
  'relay.mjs',
  'store.mjs',
  'subscriptions.mts',
  'traffic.mjs',
  'updateSync.mjs',
  'version.mjs',
]

function computeCoreHashFallback(serverDir) {
  let version = '0.0.0'
  try {
    const pkg = JSON.parse(fs.readFileSync(join(serverDir, 'package.json'), 'utf8'))
    if (typeof pkg?.version === 'string' && pkg.version.trim()) version = pkg.version.trim()
  } catch {}
  const h = createHash('sha256')
  const sorted = [...BUNDLED_CORE_FILES].sort()
  for (const file of sorted) {
    let raw
    try {
      raw = fs.readFileSync(join(serverDir, file), 'utf8')
    } catch {
      continue
    }
    h.update(file + '\n' + raw.replace(/\r\n/g, '\n') + '\n')
  }
  return { version, hash: h.digest('hex') }
}

async function getBundledCoreInfo() {
  if (bundledCorePromise) return bundledCorePromise
  bundledCorePromise = (async () => {
    const serverDir = join(root, 'server')
    try {
      const modPath = join(serverDir, 'version.mjs')
      if (fs.existsSync(modPath)) {
        const mod = await import(pathToFileURL(modPath).href)
        const version = typeof mod.coreVersion === 'function' ? mod.coreVersion(serverDir) : ''
        const hash = typeof mod.coreBundleHash === 'function' ? mod.coreBundleHash(serverDir) : ''
        if (version || hash) return { version: String(version || '0.0.0'), hash: String(hash || '') }
      }
    } catch {}
    return computeCoreHashFallback(serverDir)
  })()
  return bundledCorePromise
}

async function withUpgradeAlert(payload) {
  if (!payload || typeof payload !== 'object') return payload
  rememberCoresFromDashboard(payload)
  const { version: bundledVersion, hash: bundledHash } = await getBundledCoreInfo()
  const outdated = []
  if (payload.legacy) {
    outdated.push({
      id: 0,
      name: payload.coreName || 'Primary Core',
      host: net.core.host,
      currentVersion: 'legacy',
      targetVersion: bundledVersion,
      primary: true,
    })
  } else {
    const cores =
      Array.isArray(payload.cores) && payload.cores.length > 0
        ? payload.cores
        : [
            {
              id: 0,
              name: payload.coreName || payload.nodes?.find((n) => n.id === 0)?.name || 'Core',
              host: net.core.host,
              coreVersion: payload.coreVersion,
              coreHash: payload.coreHash,
              primary: true,
              enabled: 1,
              online: true,
            },
          ]
    for (const c of cores) {
      if (!c || c.enabled === 0 || c.enabled === false) continue
      const isPrimary = Boolean(c.primary || c.id === 0)
      if (!isPrimary && !c.online) continue
      if (coreVersion.outdated(c, { version: bundledVersion, hash: bundledHash })) {
        outdated.push({
          id: c.id ?? 0,
          name: c.name || (isPrimary ? 'Primary Core' : c.host || 'Core'),
          host: c.host || net.core.host,
          currentVersion: c.coreVersion || 'outdated',
          targetVersion: bundledVersion,
          primary: isPrimary,
        })
      }
    }
  }
  return {
    ...payload,
    upgradeAlert: {
      needed: outdated.length > 0,
      bundledVersion,
      bundledHash,
      outdated,
    },
  }
}

async function probeCore(hostInput, portInput = 443) {
  const host = loadRemote().validate(
    String(hostInput ?? '')
      .trim()
      .toLowerCase(),
  )
  const port = Number(portInput || 443)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid HTTPS port.')
  const { cert, fingerprint } = await new Promise((resolve, reject) => {
    const socket = tls.connect(
      {
        host,
        port,
        servername: isIP(host) ? undefined : host,
        rejectUnauthorized: false,
      },
      () => {
        try {
          const peer = socket.getPeerCertificate(true)
          if (!peer || !peer.raw) {
            socket.destroy()
            reject(Error('Server did not present a TLS certificate.'))
            return
          }
          const x509 = new X509Certificate(peer.raw)
          const pem = x509.toString()
          const fp = x509.fingerprint256
          socket.end()
          resolve({ cert: pem, fingerprint: fp })
        } catch (err) {
          socket.destroy()
          reject(err)
        }
      },
    )
    socket.setTimeout(8000, () => {
      socket.destroy()
      reject(Error('Timed out connecting to ' + host + ':' + port + '.'))
    })
    socket.on('error', (err) => reject(Error('TLS probe failed: ' + err.message)))
  })
  let health = null
  let healthError = ''
  try {
    health = await new Promise((resolve, reject) => {
      const req = https.request(
        {
          hostname: host,
          port,
          ca: cert,
          agent: false,
          path: '/health',
          method: 'GET',
          signal: AbortSignal.timeout(6000),
        },
        (res) => {
          let raw = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => {
            raw += chunk
            if (raw.length > 1024 * 1024) res.destroy(Error('Health response too large'))
          })
          res.on('error', reject)
          res.on('end', () => {
            try {
              const parsed = JSON.parse(raw)
              if (res.statusCode !== 200) reject(Error(parsed.error || 'HTTP ' + res.statusCode))
              else resolve(parsed)
            } catch (e) {
              reject(e)
            }
          })
        },
      )
      req.on('error', reject)
      req.end()
    })
  } catch (err) {
    healthError = err instanceof Error ? err.message : String(err)
  }
  return { host, port, cert, fingerprint, health, healthError }
}

async function getAuthInfo() {
  const store = getAuthStore()
  const meta = store.getLoginMeta()
  const h = await hello.isAvailable()
  return {
    ...meta,
    helloAvailable: h.available,
    helloStatus: h.status,
    encryptionAvailable: store.available(),
  }
}

async function logout() {
  generatedKey = undefined
  const previous = token
  token = ''
  legacy = false
  if (previous) await api('logout', {}, previous).catch(() => {})
}
async function login(credentials) {
  await logout()
  try {
    // The password itself goes only to an account or a core from before 1.0.56.
    const { proof } = await passwordKey(credentials.username, credentials.password)
    const { username } = credentials
    token = (
      await api('adminLogin', { username, proof }).catch((e) => {
        if (!/needs its password once|Use 8–256 password characters/.test(e.message)) throw e
        return api('adminLogin', credentials)
      })
    ).token
  } catch (e) {
    if (!/Please sign in again|Unknown action|Unknown route/.test(e.message)) throw e
    token = (await api('login', credentials)).token
    const state = await api('state', {})
    if (state.me !== state.ownerId) {
      await logout()
      throw Error('Only the Lucid owner can sign in.')
    }
    legacy = true
    return withUpgradeAlert({ legacy: true })
  }
  if (typeof net.refresh === 'function') void net.refresh(true).catch(() => {})
  return withUpgradeAlert(await admin({ op: 'dashboard' }))
}
async function verify(host, port, fingerprint) {
  const key = host + ':' + port
  const path = join(app.getPath('userData'), 'ssh-hosts.json')
  let hosts = {}
  if (fs.existsSync(path)) hosts = JSON.parse(fs.readFileSync(path, 'utf8'))
  if (hosts[key]) return hosts[key] === fingerprint
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    title: 'SSH host verification',
    message: key,
    detail:
      'Compare this fingerprint with the one from your hosting provider before continuing.\n\n' + fingerprint,
    buttons: ['Cancel', 'Trust this key'],
    defaultId: 0,
    cancelId: 0,
  })
  if (response !== 1) return false
  hosts[key] = fingerprint
  fs.writeFileSync(path, JSON.stringify(hosts))
  return true
}
function progress(value) {
  if (win && !win.isDestroyed()) win.webContents.send('status', value)
}
async function action(name, b = {}) {
  if (name === 'info')
    return { version: app.getVersion(), core: net.core.host, activeCore: activeAdminCore().host }
  if (name === 'authInfo') return getAuthInfo()
  if (name === 'forgetLogin') {
    getAuthStore().clearLogin()
    return getAuthInfo()
  }
  if (name === 'check') {
    latest = await updates.check(app.getVersion(), true)
    return latest ? { version: latest.version, size: latest.size } : null
  }
  if (name === 'install' && latest) {
    const file = await updates.install(
      latest,
      app.getPath('temp'),
      (n) => progress('Downloading ' + n + '%'),
      undefined,
      true,
    )
    await logout()
    const child = spawn(file, [], { detached: true, stdio: 'ignore', windowsHide: false })
    await new Promise((ok, no) => child.once('spawn', ok).once('error', no))
    child.unref()
    app.quit()
    return
  }
  if (name === 'login') {
    const res = await login({ username: b.username, password: b.password })
    const store = getAuthStore()
    if (b.remember && store.available()) {
      try {
        store.saveLogin({
          username: b.username,
          password: b.password,
          helloEnabled: Boolean(b.enableHello),
        })
      } catch {}
    }
    return res
  }
  if (name === 'helloLogin') {
    const saved = getAuthStore().loadLogin()
    if (!saved) throw Error('No saved credentials found on this PC.')
    if (saved.helloEnabled) {
      const res = await hello.verify('Sign in to Lucid Admin')
      if (!res.verified) {
        if (res.status === 'Canceled') throw Error('Windows Hello verification was cancelled.')
        throw Error('Windows Hello verification failed (' + res.status + ').')
      }
    }
    return login({ username: saved.username, password: saved.password })
  }
  if (name === 'savedLogin') {
    const saved = getAuthStore().loadLogin()
    if (!saved) throw Error('No saved credentials found on this PC.')
    if (saved.helloEnabled) throw Error('Windows Hello verification is required for this saved account.')
    return login({ username: saved.username, password: saved.password })
  }
  if (name === 'logout') return logout()
  if (!token) throw Error('Sign in first.')
  if (name === 'sshSaved') {
    const store = getAuthStore()
    return {
      entry: b?.host ? store.getSshMeta(b.host, b.port) : null,
      all: store.listSshMeta(),
    }
  }
  if (name === 'sshForget') {
    const store = getAuthStore()
    if (b?.host) store.clearSsh(b.host, b.port)
    return { entry: null, all: store.listSshMeta() }
  }
  if (name === 'probeCore') return probeCore(b.host, b.port)
  if (name === 'createKey') {
    if (typeof b.passphrase !== 'string' || b.passphrase.length < 12)
      throw Error('Use at least 12 characters for the new key passphrase.')
    const result = await dialog.showSaveDialog(win, {
      title: 'Save encrypted SSH private key on this PC',
      defaultPath: join(app.getPath('home'), '.ssh', 'lucid-media-ed25519'),
    })
    if (result.canceled) throw Error('Cancelled')
    if (fs.existsSync(result.filePath) || fs.existsSync(result.filePath + '.pub'))
      throw Error('Choose a new file name. Existing keys will be preserved.')
    const pair = require('ssh2').utils.generateKeyPairSync('ed25519', {
      passphrase: b.passphrase,
      cipher: 'aes256-ctr',
    })
    fs.writeFileSync(result.filePath, pair.private, { flag: 'wx', mode: 0o600 })
    fs.writeFileSync(result.filePath + '.pub', pair.public + '\n', { flag: 'wx', mode: 0o644 })
    generatedKey = result.filePath
    return { publicKey: pair.public.trim(), filename: require('node:path').basename(result.filePath) }
  }
  if (name === 'remote') {
    progress('Checking owner access')
    let dashSnapshot = null
    if (legacy) {
      const state = await api('state', {})
      if (state.me !== state.ownerId || b.mode !== 'upgrade') throw Error('Owner access required.')
    } else {
      dashSnapshot = await admin({ op: 'dashboard' })
      if (b.mode === 'gateway' && !b.endpoint) throw Error('Select a registered server.')
    }
    let release
    if (b.mode === 'publish') {
      const choice = await dialog.showOpenDialog(win, {
        title: 'Choose a signed update manifest',
        properties: ['openFile'],
        filters: [{ name: 'Signed manifest', extensions: ['json'] }],
      })
      if (choice.canceled) throw Error('Cancelled')
      release = require('./publish.cjs').prepare(choice.filePaths[0], updates)
    }
    const store = getAuthStore()
    const savedSsh = b.host ? store.loadSsh(b.host, b.port) : null
    const methodMatchesSaved = Boolean(
      savedSsh &&
      ((b.method === 'password' && savedSsh.method === 'password') ||
        (b.method === 'file' && savedSsh.method === 'file')),
    )
    const useSavedPassword = Boolean(
      (b.useSavedPassword && methodMatchesSaved) ||
      (!b.password && b.method === 'password' && savedSsh?.method === 'password' && savedSsh?.password),
    )
    const effectivePassword = b.password || (useSavedPassword && savedSsh ? savedSsh.password : '')
    const effectiveSudo = b.sudo || (savedSsh?.sudo ? savedSsh.sudo : '')
    let privateKey
    let chosenKeyPath = ''
    if (b.method === 'paste') {
      privateKey =
        String(b.pasted || '')
          .trim()
          .replace(/\r/g, '') + '\n'
      if (privateKey.length > 65536 || !privateKey.startsWith('-----BEGIN '))
        throw Error('Paste a private key including its BEGIN and END lines.')
    } else if (b.method === 'generated') {
      if (!generatedKey) throw Error('Create a key or choose the saved file.')
      chosenKeyPath = generatedKey
      privateKey = fs.readFileSync(generatedKey)
    } else if (b.method === 'file') {
      if (b.useSavedKey && savedSsh?.keyPath && fs.existsSync(savedSsh.keyPath)) {
        chosenKeyPath = savedSsh.keyPath
        privateKey = fs.readFileSync(savedSsh.keyPath)
      } else {
        const choice = await dialog.showOpenDialog(win, {
          title: 'Choose SSH private key',
          properties: ['openFile'],
        })
        if (choice.canceled) throw Error('Cancelled')
        chosenKeyPath = choice.filePaths[0]
        privateKey = fs.readFileSync(chosenKeyPath)
      }
    }
    if (
      privateKey &&
      require('ssh2').utils.parseKey(privateKey, effectivePassword || undefined) instanceof Error
    )
      throw Error('Check the SSH private key and its passphrase.')
    const targetHost = String(b.host || '')
      .trim()
      .toLowerCase()
    let targetCertSha256 = ''
    if (b.mode === 'upgrade' && targetHost !== net.core.host) {
      const findKnownCore = () =>
        (typeof net.allCores === 'function'
          ? net.allCores().find((c) => c.host?.toLowerCase() === targetHost)
          : null) || discoveredCores.find((c) => c.host?.toLowerCase() === targetHost)
      let knownCore = findKnownCore()
      if (!knownCore?.pin && typeof net.refresh === 'function') {
        await net.refresh(true).catch(() => {})
        knownCore = findKnownCore()
      }
      if (knownCore?.pin) {
        targetCertSha256 = knownCore.pin
      } else if (dashSnapshot?.cores) {
        const targetCore = dashSnapshot.cores.find((c) => c.host?.toLowerCase() === targetHost)
        if (targetCore?.cert) {
          try {
            targetCertSha256 = new X509Certificate(targetCore.cert).fingerprint256
          } catch {}
        }
      }
    }
    const result = await loadRemote().run(
      {
        ...b,
        password: effectivePassword,
        sudo: effectiveSudo,
        privateKey,
        targetCertSha256,
        corePort: net.core.port ?? 443,
      },
      root,
      net.core.host,
      verify,
      progress,
      release,
    )
    if (b.saveSsh !== false && store.available()) {
      try {
        store.saveSsh({
          host: b.host,
          port: b.port,
          username: b.username,
          method: b.method === 'generated' ? 'file' : b.method,
          password: effectivePassword,
          sudo: effectiveSudo,
          keyPath: chosenKeyPath || savedSsh?.keyPath || '',
        })
      } catch {}
    }
    if (
      legacy ||
      (b.mode === 'upgrade' && (targetHost === net.core.host || targetHost === activeAdminCore().host))
    ) {
      await logout()
      return { upgraded: true }
    }
    if (b.mode === 'upgrade') {
      progress('Secondary core upgraded and verified.')
      if (typeof net.refresh === 'function') void net.refresh(true).catch(() => {})
      return withUpgradeAlert(await admin({ op: 'dashboard' }))
    }
    if (result) {
      progress('Registering the media endpoint on the core')
      try {
        await admin(result)
      } catch (e) {
        throw Error(
          'Registration failed. ' + e.message + ' If already installed, retry with Register a prepared node.',
        )
      }
      progress('Checking the node heartbeat and public HTTPS port')
      const [registered] = net.parse([{ host: result.host, cert: result.cert }])
      let online = false
      for (let i = 0; i < 8; i++) {
        const d = await admin({ op: 'dashboard' })
        if (d.nodes.find((n) => n.host === result.host)?.online) {
          online = true
          break
        }
        await new Promise((resolve) => setTimeout(resolve, 1500))
      }
      if (!online) progress('Registered. Waiting for the gateway to reach the core. Check outbound HTTPS.')
      else {
        const reachable = await net.request(registered, '/health', null, null, 4500).catch(() => null)
        progress(
          reachable?.ok
            ? 'Node online. HTTPS verified from this PC.'
            : 'Registered. Public HTTPS is unreachable. Check DNS and inbound TCP ' + registered.port + '.',
        )
      }
    } else
      progress(
        b.mode === 'gateway' ? 'Media relay upgraded and verified.' : 'Signed update uploaded and verified',
      )
  } else if (name === 'diagReport') {
    return admin({ op: 'diagnosticsGet', reportId: b?.reportId })
  } else if (name === 'manage' && ['traffic', 'trafficReset', 'codesCreate', 'codesList'].includes(b?.op)) {
    return admin(b)
  } else if (name === 'manage' && typeof b?.op === 'string' && b.op.startsWith('portal')) {
    return admin(b)
  } else if (name === 'manage' && b.op !== 'nodeAdd') {
    await admin(b)
    if (
      typeof net.refresh === 'function' &&
      [
        'coreAdd',
        'coreRename',
        'coreUpdate',
        'coreToggle',
        'coreRemove',
        'setUpdateOrigin',
        'setServerMeta',
        'nodeToggle',
        'nodeRemove',
        'nodeRename',
        'updates',
      ].includes(b.op)
    ) {
      void net.refresh(true).catch(() => {})
    }
    if (b.op === 'logout' && b.userId === b.self) {
      token = ''
      return null
    }
  } else if (name !== 'refresh') throw Error('Invalid operation.')
  return withUpgradeAlert(await admin({ op: 'dashboard' }))
}
const concurrentActions = new Set(['info', 'authInfo', 'sshSaved', 'check'])
if (!smoke && !app.requestSingleInstanceLock()) app.quit()
else
  app.whenReady().then(() => {
    net.init(app.getPath('userData'))
    getAuthStore()
    win = new BrowserWindow({
      width: 1280,
      height: 840,
      minWidth: 1060,
      minHeight: 690,
      show: !smoke,
      autoHideMenuBar: true,
      backgroundColor: '#121417',
      icon: join(root, 'desktop/icon.png'),
      webPreferences: {
        preload: join(__dirname, 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.webContents.session.setPermissionRequestHandler((_w, _p, cb) => cb(false))
    ipcMain.handle('action', async (event, name, b) => {
      if (event.senderFrame !== win.webContents.mainFrame) throw Error('Unknown window.')
      if (
        concurrentActions.has(name) ||
        (name === 'manage' && (b?.op === 'traffic' || b?.op === 'portalGet' || b?.op === 'codesList'))
      )
        return action(name, b)
      if (busy) throw Error('Wait for the current operation to finish.')
      busy = true
      try {
        return await action(name, b)
      } finally {
        busy = false
      }
    })
    if (smoke) {
      loadRemote()
      require('./publish.cjs')
      require('./hello.cjs')
      require('./auth-store.cjs')
      win.webContents.once('did-finish-load', () => app.exit(0))
      win.webContents.once('did-fail-load', (_e, code, desc) => {
        console.error('Lucid Admin failed to load UI:', code, desc)
        app.exit(1)
      })
    }
    win.loadFile(join(__dirname, 'dist/index.html'))
    app.on('second-instance', () => {
      if (!win || win.isDestroyed()) return
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    })
  })
app.on('window-all-closed', () => {
  void logout()
  app.quit()
})
