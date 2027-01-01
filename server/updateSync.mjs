import { createHash, randomUUID, verify, X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream, createWriteStream, readFileSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'
import { basename, join, resolve as resolvePath, sep } from 'node:path'

export const DEFAULT_RELEASE_PUBLIC_KEY =
  '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAV/2DO83JNy3XO6J7e6ckxybQtOwD5Aqs0h4UvbzecEE=\n-----END PUBLIC KEY-----\n'

export function resolveReleasePublicKey(config = {}) {
  if (config?.RELEASE_PUBLIC_KEY !== undefined) {
    const val = String(config.RELEASE_PUBLIC_KEY || '').trim()
    if (val) {
      if (val.includes('-----BEGIN')) return val
      try {
        const fromFile = readFileSync(val, 'utf8').trim()
        if (fromFile) return fromFile
      } catch {}
    }
  }
  for (const candidate of ['/opt/driftcall/publisher.pub', '/opt/lucid-media/publisher.pub']) {
    try {
      const fromFile = readFileSync(candidate, 'utf8').trim()
      if (fromFile) return fromFile
    } catch {}
  }
  try {
    const hostJson = JSON.parse(readFileSync(new URL('../desktop/host.json', import.meta.url), 'utf8'))
    if (typeof hostJson?.publicKey === 'string' && hostJson.publicKey.trim()) return hostJson.publicKey.trim()
  } catch {}
  return DEFAULT_RELEASE_PUBLIC_KEY
}

const MANIFESTS = ['latest.json', 'admin-latest.json', 'linux-latest.json']
const MAX_MANIFEST_BYTES = 65536
const MISSING_MS = 15000
const MAX_ASSET_BYTES = 2 * 1024 ** 3
const SEMVER_RE = /^\d+\.\d+\.\d+$/
const SHA256_RE = /^[a-f0-9]{64}$/
const LINUX_FILE_RE = /^[A-Za-z0-9._-]+\.(?:AppImage|deb)$/
const SAFE_NAME_RE = /^(?:(?:admin-|linux-)?latest\.json|[A-Za-z0-9][A-Za-z0-9._-]*\.(?:exe|AppImage|deb))$/

function isSafeFilename(name) {
  return typeof name === 'string' && SAFE_NAME_RE.test(name) && !name.includes('..')
}

function safeTargetPath(folder, name) {
  if (!isSafeFilename(name)) throw new Error('Invalid update filename')
  const base = resolvePath(folder)
  const target = resolvePath(base, name)
  if (basename(target) !== name || (!target.startsWith(base + sep) && target !== base)) {
    throw new Error('Invalid update path')
  }
  return target
}

function compareSemver(a, b) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i]
  }
  return 0
}

function parseAndVerify(name, rawText, releasePublicKey, requireSignature) {
  if (typeof rawText !== 'string' || !rawText.trim() || rawText.length > MAX_MANIFEST_BYTES) {
    throw new Error('Malformed manifest: ' + name)
  }
  let manifest
  try {
    manifest = JSON.parse(rawText)
  } catch {
    throw new Error('Invalid JSON in manifest: ' + name)
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error('Invalid manifest object: ' + name)
  }
  if (requireSignature && !releasePublicKey) {
    throw new Error('Missing release public key for manifest verification')
  }

  if (name === 'latest.json' || name === 'admin-latest.json') {
    const isAdmin = name === 'admin-latest.json'
    const { version, sha256, size, signature } = manifest
    if (
      typeof version !== 'string' ||
      !SEMVER_RE.test(version) ||
      typeof sha256 !== 'string' ||
      !SHA256_RE.test(sha256) ||
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      size > MAX_ASSET_BYTES
    ) {
      throw new Error('Malformed release manifest: ' + name)
    }
    if (requireSignature) {
      if (typeof signature !== 'string' || !signature) {
        throw new Error('Missing signature in manifest: ' + name)
      }
      const payload = Buffer.from([...(isAdmin ? ['lucid-admin'] : []), version, sha256, size].join('\n'))
      if (!verify(null, payload, releasePublicKey, Buffer.from(signature, 'base64'))) {
        throw new Error('Invalid release signature in ' + name)
      }
    }
    const prefix = isAdmin ? 'LucidAdmin' : 'Driftcall'
    const primary = `${prefix}-Setup-${version}.exe`
    const full = `${prefix}-Full-${version}.exe`
    const assets = [
      { file: primary, sha256, size, optional: false },
      { file: full, sha256: null, size: null, optional: true },
    ]
    return {
      name,
      version,
      manifest,
      assets,
      files: assets.map((a) => a.file),
    }
  }

  if (name === 'linux-latest.json') {
    const { version, items } = manifest
    if (
      typeof version !== 'string' ||
      !SEMVER_RE.test(version) ||
      !Array.isArray(items) ||
      !items.length ||
      items.length > 16
    ) {
      throw new Error('Malformed Linux release manifest')
    }
    const assets = []
    for (const item of items) {
      if (
        !item ||
        typeof item !== 'object' ||
        typeof item.file !== 'string' ||
        !LINUX_FILE_RE.test(item.file) ||
        !Number.isSafeInteger(item.size) ||
        item.size <= 0 ||
        item.size > MAX_ASSET_BYTES ||
        typeof item.sha256 !== 'string' ||
        !SHA256_RE.test(item.sha256)
      ) {
        throw new Error('Malformed Linux release item')
      }
      if (requireSignature) {
        if (typeof item.signature !== 'string' || !item.signature) {
          throw new Error('Missing Linux release signature for ' + item.file)
        }
        const payload = Buffer.from(['lucid-linux-v1', item.file, item.size, item.sha256].join('\n'))
        if (!verify(null, payload, releasePublicKey, Buffer.from(item.signature, 'base64'))) {
          throw new Error('Invalid Linux release signature for ' + item.file)
        }
      }
      assets.push({ file: item.file, sha256: item.sha256, size: item.size, optional: false })
    }
    return {
      name,
      version,
      manifest,
      assets,
      files: assets.map((a) => a.file),
    }
  }

  throw new Error('Unknown update manifest: ' + name)
}

export function verifySignedManifest(name, rawText, releasePublicKey) {
  return parseAndVerify(name, rawText, releasePublicKey, true)
}

const DELTA = Buffer.from('lucid-delta-v2\n')
/**
 * The manifest signs only the small update. That file starts its delta with the hash and the size
 * of the full installer, see readDelta in ops/receive-release.cjs, so the signature covers both.
 */
async function signedFull(updateFile) {
  let tail = Buffer.alloc(0)
  for await (const chunk of createReadStream(updateFile, { highWaterMark: 1024 * 1024 })) {
    const data = Buffer.concat([tail, chunk])
    const at = data.indexOf(DELTA)
    const from = at + DELTA.length
    if (at >= 0 && data.length >= from + 36)
      return {
        sha256: data.subarray(from, from + 32).toString('hex'),
        size: data.readInt32LE(from + 32),
      }
    tail = data.subarray(at >= 0 ? at : Math.max(0, data.length - DELTA.length + 1))
  }
  return null
}

function manifestForAsset(filename) {
  if (/^Driftcall-(?:Setup|Full)-/i.test(filename)) return 'latest.json'
  if (/^LucidAdmin-(?:Setup|Full)-/i.test(filename)) return 'admin-latest.json'
  if (/\.(?:AppImage|deb)$/i.test(filename)) return 'linux-latest.json'
  return null
}

function assetFamily(filename) {
  let m
  if ((m = /^(Driftcall-(?:Setup|Full)|LucidAdmin-(?:Setup|Full))-(\d+\.\d+\.\d+)\.exe$/.exec(filename))) {
    return { family: m[1], version: m[2] }
  }
  if ((m = /^Lucid-(\d+\.\d+\.\d+)-linux-(x86_64\.AppImage|amd64\.deb)$/.exec(filename))) {
    return { family: 'Lucid-linux-' + m[2], version: m[1] }
  }
  return null
}

function originPin(origin) {
  if (origin?.pin) return origin.pin.toUpperCase()
  if (origin?.cert) {
    try {
      return new X509Certificate(origin.cert).fingerprint256.toUpperCase()
    } catch {}
  }
  return ''
}

export function createUpdateSync({
  folder,
  releasePublicKey = DEFAULT_RELEASE_PUBLIC_KEY,
  getOrigin,
  serveDisk,
  intervalMs = 300000,
  manifestTtlMs = 60000,
  log = () => {},
  onTraffic = null,
}) {
  let publicKey =
    typeof releasePublicKey === 'string' && releasePublicKey.trim()
      ? releasePublicKey.trim()
      : DEFAULT_RELEASE_PUBLIC_KEY
  let overrideOrigin
  let stopped = false
  let intervalTimer = null
  let bootTimer = null
  let activeSync = null
  const activeRequests = new Set()
  const inFlight = new Map()
  const manifestCheckedAt = new Map()
  // Files the origin does not have. Without this every request for one goes on to the origin.
  const missing = new Map()
  const isMissing = (name) => (missing.get(name) ?? 0) > Date.now()
  function setMissing(name) {
    if (missing.size >= 1000) missing.clear()
    missing.set(name, Date.now() + MISSING_MS)
  }
  let fullOf = null

  // Null when nothing signed tells what the full installer must be.
  async function expectedFull(asset) {
    const file = join(folder, asset.file.replace('-Full-', '-Setup-'))
    const info = await stat(file).catch(() => null)
    if (!info?.isFile()) return null
    const key = [file, info.size, info.mtimeMs].join(':')
    if (fullOf?.key !== key) fullOf = { key, found: signedFull(file).catch(() => null) }
    const found = await fullOf.found
    return found && found.size > 0 ? { ...asset, ...found } : null
  }

  const state = {
    syncing: false,
    lastSyncAt: 0,
    syncedVersion: '',
    adminVersion: '',
    linuxVersion: '',
    originHost: '',
    error: '',
  }

  function currentOrigin() {
    if (overrideOrigin !== undefined) return overrideOrigin
    return typeof getOrigin === 'function' ? getOrigin() : null
  }

  function recordVersion(name, version) {
    if (!version) return
    if (name === 'latest.json') state.syncedVersion = version
    else if (name === 'admin-latest.json') state.adminVersion = version
    else if (name === 'linux-latest.json') state.linuxVersion = version
  }

  async function inspectLocalManifests() {
    if (!folder) return
    for (const name of MANIFESTS) {
      try {
        const raw = await readFile(join(folder, name), 'utf8')
        const parsed = parseAndVerify(name, raw, publicKey, false)
        recordVersion(name, parsed.version)
      } catch {}
    }
  }

  function requestUpstream(origin, path, timeoutMs) {
    return new Promise((resolve, reject) => {
      if (stopped) return reject(new Error('Update sync stopped'))
      const dialHost = origin.syncHost || origin.host
      const dialPort = Number(origin.syncPort) || Number(origin.port) || 443
      const expectedPin = originPin(origin)
      const servername = origin.host && !isIP(origin.host) ? origin.host : undefined
      const options = {
        hostname: dialHost,
        port: dialPort,
        path,
        method: 'GET',
        agent: false,
        ca: origin.cert,
        rejectUnauthorized: true,
        timeout: timeoutMs,
        ...(servername ? { servername } : {}),
        checkServerIdentity(hostname, cert) {
          if (!expectedPin) {
            return new Error('Missing upstream certificate pin')
          }
          const actual = (cert?.fingerprint256 || '').toUpperCase()
          if (actual === expectedPin) return undefined
          return new Error('Upstream certificate pin mismatch')
        },
      }
      const req = httpsRequest(options, (res) => {
        res.once('close', () => activeRequests.delete(req))
        resolve({ req, res })
      })
      activeRequests.add(req)
      req.once('close', () => activeRequests.delete(req))
      req.on('timeout', () => req.destroy(new Error('Upstream update request timed out')))
      req.on('error', reject)
      req.end()
    })
  }

  async function fetchManifestText(origin, name, timeoutMs = 10000) {
    const { res } = await requestUpstream(origin, '/updates/' + name, timeoutMs)
    if (res.statusCode === 404) {
      res.resume()
      return { status: 404, text: '' }
    }
    if (res.statusCode !== 200) {
      res.resume()
      throw new Error(`Upstream returned ${res.statusCode} for ${name}`)
    }
    const chunks = []
    let total = 0
    try {
      for await (const chunk of res) {
        total += chunk.length
        if (total > MAX_MANIFEST_BYTES) {
          res.destroy()
          throw new Error('Upstream manifest exceeds size limit: ' + name)
        }
        chunks.push(chunk)
      }
    } finally {
      if (total > 0) onTraffic?.(total, 0)
    }
    return { status: 200, text: Buffer.concat(chunks).toString('utf8') }
  }

  async function writeAtomic(targetPath, content) {
    await mkdir(folder, { recursive: true })
    const part = join(folder, '.sync-' + randomUUID() + '.part')
    try {
      await writeFile(part, content)
      await rename(part, targetPath)
    } catch (err) {
      await unlink(part).catch(() => {})
      throw err
    }
  }

  function downloadAsset(origin, filename, expectedAsset, timeoutMs = 120000) {
    if (!isSafeFilename(filename)) {
      return Promise.reject(new Error('Invalid asset filename: ' + filename))
    }
    const targetPath = safeTargetPath(folder, filename)
    const key = 'asset:' + filename
    if (inFlight.has(key)) return inFlight.get(key)
    const work = (async () => {
      await mkdir(folder, { recursive: true })
      const part = join(folder, '.sync-' + randomUUID() + '.part')
      try {
        const { res } = await requestUpstream(origin, '/updates/' + filename, timeoutMs)
        if (res.statusCode === 404) {
          res.resume()
          return { status: 404 }
        }
        if (res.statusCode !== 200) {
          res.resume()
          throw new Error(`Upstream returned ${res.statusCode} for ${filename}`)
        }
        const hash = createHash('sha256')
        let bytes = 0
        const maxBytes = expectedAsset?.size ?? MAX_ASSET_BYTES
        const out = createWriteStream(part, { flags: 'wx', mode: 0o644 })
        try {
          for await (const chunk of res) {
            bytes += chunk.length
            if (bytes > maxBytes) {
              res.destroy()
              throw new Error(`Asset ${filename} exceeded expected size`)
            }
            hash.update(chunk)
            // once() also takes its error listener away again.
            if (!out.write(chunk)) await once(out, 'drain')
          }
          await new Promise((resolve, reject) => {
            out.end((err) => (err ? reject(err) : resolve()))
          })
        } catch (err) {
          out.destroy()
          if (!out.closed) {
            await new Promise((resolve) => out.once('close', resolve))
          }
          throw err
        } finally {
          if (bytes > 0) onTraffic?.(bytes, 0)
        }

        const digest = hash.digest('hex')
        if (expectedAsset?.size != null && bytes !== expectedAsset.size) {
          throw new Error(`Size mismatch for ${filename}: expected ${expectedAsset.size}, got ${bytes}`)
        }
        if (expectedAsset?.sha256 && digest !== expectedAsset.sha256) {
          throw new Error(`SHA-256 mismatch for ${filename}`)
        }
        if (bytes <= 0) {
          throw new Error(`Empty asset downloaded for ${filename}`)
        }
        await rename(part, targetPath)
        return { status: 200, bytes, sha256: digest }
      } catch (err) {
        await unlink(part).catch(() => {})
        throw err
      }
    })().finally(() => {
      inFlight.delete(key)
    })
    inFlight.set(key, work)
    return work
  }

  async function refreshManifest(origin, name, timeoutMs = 3500) {
    const targetPath = safeTargetPath(folder, name)
    const key = 'manifest:' + name
    if (inFlight.has(key)) return inFlight.get(key)
    const work = (async () => {
      const { status, text } = await fetchManifestText(origin, name, timeoutMs)
      if (status === 404) {
        manifestCheckedAt.set(name, Date.now())
        return null
      }
      const parsed = verifySignedManifest(name, text, publicKey)
      await writeAtomic(targetPath, text)
      manifestCheckedAt.set(name, Date.now())
      recordVersion(name, parsed.version)
      return { parsed, text }
    })().finally(() => {
      inFlight.delete(key)
    })
    inFlight.set(key, work)
    return work
  }

  async function pruneOldAssets(keepFiles) {
    if (!folder) return
    let entries
    try {
      entries = await readdir(folder)
    } catch {
      return
    }
    const families = new Map()
    for (const file of entries) {
      if (keepFiles.has(file)) continue
      const info = assetFamily(file)
      if (!info) continue
      if (!families.has(info.family)) families.set(info.family, [])
      families.get(info.family).push({ file, version: info.version })
    }
    for (const list of families.values()) {
      list.sort((a, b) => compareSemver(b.version, a.version))
      // Keep up to 1 superseded prior version per family.
      for (const stale of list.slice(1)) {
        await unlink(join(folder, stale.file)).catch(() => {})
      }
    }
  }

  async function syncNow(force = false) {
    if (stopped) return { ok: false, ...state }
    const origin = currentOrigin()
    if (!origin || origin.self || !folder) {
      state.originHost = origin?.host || ''
      state.error = ''
      await inspectLocalManifests()
      return { ok: true, self: true, ...state }
    }
    if (activeSync) return activeSync
    state.syncing = true
    state.originHost = origin.host || ''

    activeSync = (async () => {
      await mkdir(folder, { recursive: true })
      const keepFiles = new Set()
      const errors = []

      for (const name of MANIFESTS) {
        if (stopped) break
        try {
          const { status, text } = await fetchManifestText(origin, name, 15000)
          if (status === 404) {
            try {
              const localRaw = await readFile(join(folder, name), 'utf8')
              const localParsed = parseAndVerify(name, localRaw, publicKey, false)
              for (const a of localParsed.assets) keepFiles.add(a.file)
              recordVersion(name, localParsed.version)
            } catch {}
            continue
          }
          const parsed = verifySignedManifest(name, text, publicKey)
          for (const a of parsed.assets) keepFiles.add(a.file)

          let localRaw = ''
          try {
            localRaw = await readFile(join(folder, name), 'utf8')
          } catch {}

          let allPrimaryPresent = true
          for (const asset of parsed.assets) {
            if (asset.optional) continue
            const info = await stat(join(folder, asset.file)).catch(() => null)
            if (!info?.isFile() || info.size !== asset.size) {
              allPrimaryPresent = false
              break
            }
          }

          if (!force && localRaw === text && allPrimaryPresent) {
            manifestCheckedAt.set(name, Date.now())
            recordVersion(name, parsed.version)
            continue
          }

          for (const listed of parsed.assets) {
            const asset = listed.optional ? await expectedFull(listed) : listed
            if (!asset) continue
            const existing = await stat(join(folder, asset.file)).catch(() => null)
            if (!force && existing?.isFile()) {
              if (existing.size === asset.size) continue
            }
            const res = await downloadAsset(origin, asset.file, asset)
            if (res.status === 404) {
              if (asset.optional) continue
              throw new Error(`Missing primary update asset on origin: ${asset.file}`)
            }
          }

          await writeAtomic(join(folder, name), text)
          manifestCheckedAt.set(name, Date.now())
          recordVersion(name, parsed.version)
        } catch (err) {
          try {
            const localRaw = await readFile(join(folder, name), 'utf8')
            const localParsed = parseAndVerify(name, localRaw, publicKey, false)
            for (const a of localParsed.assets) keepFiles.add(a.file)
            recordVersion(name, localParsed.version)
          } catch {}
          errors.push(`${name}: ${err.message}`)
          log('Update sync failed for ' + name + ': ' + err.message)
        }
      }

      if (!stopped && keepFiles.size > 0) {
        await pruneOldAssets(keepFiles)
      }
      state.lastSyncAt = Date.now()
      state.error = errors.join('; ')
      return { ok: errors.length === 0, ...state }
    })().finally(() => {
      state.syncing = false
      activeSync = null
    })

    return activeSync
  }

  async function findExpectedAsset(origin, filename) {
    const manifestName = manifestForAsset(filename)
    if (!manifestName) return { found: false, asset: null }
    const checkLocal = async () => {
      try {
        const raw = await readFile(join(folder, manifestName), 'utf8')
        const parsed = verifySignedManifest(manifestName, raw, publicKey)
        const match = parsed.assets.find((a) => a.file === filename)
        if (match) return { found: true, asset: match, update: parsed.assets[0] }
      } catch {}
      return { found: false, asset: null }
    }
    const first = await checkLocal()
    if (first.found) return first
    try {
      const refreshed = await refreshManifest(origin, manifestName, 3500)
      if (refreshed) {
        const match = refreshed.parsed.assets.find((a) => a.file === filename)
        if (match) return { found: true, asset: match, update: refreshed.parsed.assets[0] }
      }
    } catch (err) {
      state.error = err.message
      log('Manifest refresh failed before asset pull: ' + err.message)
    }
    return { found: false, asset: null }
  }

  async function serve(req, res, name) {
    const onTx = onTraffic ? (tx) => onTraffic(0, tx) : undefined
    if (!isSafeFilename(name)) {
      const payload = JSON.stringify({ error: 'Invalid update filename.' })
      if (req.method !== 'HEAD') onTraffic?.(0, Buffer.byteLength(payload))
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(payload)
      return
    }
    const targetPath = safeTargetPath(folder, name)
    const origin = currentOrigin()
    if (!origin || origin.self) {
      return await serveDisk(req, res, folder, name, onTx)
    }

    if (MANIFESTS.includes(name)) {
      const localFile = await stat(targetPath).catch(() => null)
      const lastChecked = manifestCheckedAt.get(name) || 0
      if (!localFile?.isFile() || Date.now() - lastChecked > manifestTtlMs) {
        try {
          await refreshManifest(origin, name, 3500)
          state.error = ''
        } catch (err) {
          state.error = err.message
          log('Manifest upstream refresh failed, falling back to cache: ' + err.message)
        }
      }
      return await serveDisk(req, res, folder, name, onTx)
    }

    // Binary asset: serve immediately from local disk if already cached
    const cached = await stat(targetPath).catch(() => null)
    if (cached?.isFile()) {
      return await serveDisk(req, res, folder, name, onTx)
    }

    // Pull on-demand from Preferred Origin (deduplicated via inFlight)
    if (isMissing(name)) return await serveDisk(req, res, folder, name, onTx)
    const { found, asset: listed, update } = await findExpectedAsset(origin, name)
    if (!found) {
      setMissing(name)
      return await serveDisk(req, res, folder, name, onTx)
    }
    try {
      let asset = listed
      if (listed.optional) {
        const local = await stat(join(folder, update.file)).catch(() => null)
        if (!local?.isFile()) await downloadAsset(origin, update.file, update)
        asset = await expectedFull(listed)
      }
      const result = asset && (await downloadAsset(origin, name, asset))
      if (result?.status !== 200) setMissing(name)
      state.error = ''
    } catch (err) {
      setMissing(name)
      state.error = err.message
      log('On-demand asset pull failed for ' + name + ': ' + err.message)
    }
    return await serveDisk(req, res, folder, name, onTx)
  }

  function setOrigin(origin) {
    overrideOrigin = origin
    state.originHost = origin?.host || ''
    manifestCheckedAt.clear()
    missing.clear()
  }

  function setReleasePublicKey(key) {
    if (typeof key === 'string' && key.trim()) {
      publicKey = key.trim()
    }
  }

  function start() {
    stopped = false
    if (intervalTimer) return
    intervalTimer = setInterval(() => {
      syncNow().catch(() => {})
    }, intervalMs)
    intervalTimer.unref()
    bootTimer = setTimeout(() => {
      bootTimer = null
      const origin = currentOrigin()
      if (origin && !origin.self) syncNow().catch(() => {})
      else inspectLocalManifests().catch(() => {})
    }, 50)
    bootTimer.unref()
  }

  function stop() {
    stopped = true
    if (intervalTimer) {
      clearInterval(intervalTimer)
      intervalTimer = null
    }
    if (bootTimer) {
      clearTimeout(bootTimer)
      bootTimer = null
    }
    for (const req of activeRequests) {
      try {
        req.destroy()
      } catch {}
    }
    activeRequests.clear()
  }

  function status() {
    return { ...state }
  }

  return {
    syncNow,
    serve,
    setOrigin,
    setReleasePublicKey,
    start,
    stop,
    status,
  }
}
