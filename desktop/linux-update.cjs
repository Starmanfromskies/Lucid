const fs = require('node:fs/promises')
const { createWriteStream, readFileSync } = require('node:fs')
const { pipeline } = require('node:stream/promises')
const https = require('node:https')
const tls = require('node:tls')
const path = require('node:path')
const { createHash, verify } = require('node:crypto')
const { spawn, execFile } = require('node:child_process')
// Only tests and development choose other servers. The installed app lives in app.asar.
const hostDir = (!__dirname.includes('app.asar') && process.env.LUCID_HOST_DIR) || __dirname
const { publicKey } = JSON.parse(readFileSync(path.join(hostDir, 'host.json'), 'utf8'))
const { promisify } = require('node:util')

const formats = ['x86_64.AppImage', 'amd64.deb']
const name = (version, format) => 'Lucid-' + version + '-linux-' + format
const payload = ({ file, size, sha256 }) => Buffer.from(['lucid-linux-v1', file, size, sha256].join('\n'))

function newerVersion(candidate, current) {
  if (!/^\d+\.\d+\.\d+$/.test(candidate)) return false
  if (!current) return true
  const before = current.split('.').map(Number)
  const diff = candidate
    .split('.')
    .map((n, i) => +n - before[i])
    .find((n) => n !== 0)
  return (diff ?? 0) > 0
}

function validate(item, file, key = publicKey) {
  if (
    !item ||
    typeof item.signature !== 'string' ||
    item.file !== file ||
    !Number.isSafeInteger(item.size) ||
    item.size <= 0 ||
    item.size > 1024 ** 3 ||
    !/^[a-f0-9]{64}$/.test(item.sha256) ||
    !verify(null, payload(item), key, Buffer.from(item.signature, 'base64'))
  )
    throw Error('Invalid Linux update signature')
  return item
}

function validateManifest(manifest, current, format, key = publicKey) {
  if (!manifest || typeof manifest !== 'object' || !/^\d+\.\d+\.\d+$/.test(manifest.version))
    throw Error('Invalid Linux update manifest')
  if (!Array.isArray(manifest.items) || !manifest.items.length) throw Error('Invalid Linux update manifest')
  const file = name(manifest.version, format)
  const item = validate(
    manifest.items.find((x) => x && x.file === file),
    file,
    key,
  )
  if (current && !newerVersion(manifest.version, current)) return null
  return {
    version: manifest.version,
    size: item.size,
    sha256: item.sha256,
    file: item.file,
    signature: item.signature,
    source: 'host',
  }
}

const network = () => require('./network.cjs')

function fetchHostFile({ host, ca, port = 443, agent, pin }, asset, offset = 0, timeout = 30000) {
  const headers = offset ? { Range: 'bytes=' + offset + '-' } : {}
  return new Promise((resolve, reject) => {
    const opts = {
      hostname: host,
      port,
      agent: agent ?? false,
      path: '/updates/' + asset,
      ca,
      headers,
      timeout,
    }
    if (pin && !agent) {
      opts.checkServerIdentity = (servername, cert) => {
        const err = tls.checkServerIdentity(servername, cert)
        if (err) return err
        return cert.fingerprint256 === pin ? undefined : Error('Certificate pin mismatch')
      }
    }
    const req = https.get(opts, (res) => {
      if (pin && res.socket?.getPeerCertificate) {
        const peer = res.socket.getPeerCertificate()
        if (peer?.fingerprint256 && peer.fingerprint256 !== pin) {
          res.destroy()
          return reject(Error('Certificate pin mismatch'))
        }
      }
      if (res.statusCode === 200 || (offset && res.statusCode === 206)) return resolve(res)
      res.resume()
      reject(Error('Update service returned ' + res.statusCode))
    })
    req.on('timeout', () => req.destroy(Error('Update timed out')))
    req.on('error', reject)
  })
}

async function fetchFromHost(asset, offset = 0, timeout, from = network().origins()) {
  const effectiveTimeout = timeout ?? (asset.endsWith('.json') ? 10000 : 30000)
  let problem
  for (const endpoint of from) {
    try {
      return await fetchHostFile(endpoint, asset, offset, effectiveTimeout)
    } catch (e) {
      problem = e
    }
  }
  throw problem || Error('Update service unavailable')
}

async function checkHost(current, format = formats[process.env.APPIMAGE ? 0 : 1], key = publicKey) {
  await network().refresh(true)
  let problem
  for (const endpoint of network().origins()) {
    try {
      const res = await fetchHostFile(endpoint, 'linux-latest.json', 0, 10000)
      let text = ''
      for await (const part of res) {
        text += part
        if (text.length > 16384) {
          res.destroy()
          throw Error('Invalid Linux update manifest')
        }
      }
      return validateManifest(JSON.parse(text), current, format, key)
    } catch (e) {
      problem = e
    }
  }
  throw problem || Error('Update service unavailable')
}

async function download(response, item, dest, progress) {
  let size = 0,
    last = -1
  const hash = createHash('sha256')
  const stream = response?.body ?? response
  await pipeline(
    stream,
    async function* (chunks) {
      for await (const chunk of chunks) {
        size += chunk.length
        if (size > item.size) throw Error('Unexpected package length')
        hash.update(chunk)
        const n = Math.floor((99 * size) / item.size)
        if (n !== last) progress((last = n))
        yield chunk
      }
    },
    createWriteStream(dest, { flags: 'wx', mode: 0o700 }),
  )
  if (size !== item.size || hash.digest('hex') !== item.sha256) throw Error('Corrupt package')
}

async function restart(target) {
  const env = { ...process.env }
  for (const k of ['APPIMAGE', 'APPDIR', 'ARGV0', 'OWD', 'LD_LIBRARY_PATH', 'LD_PRELOAD']) delete env[k]
  const child = spawn(
    '/bin/sh',
    [
      '-c',
      'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; exec "$2"',
      'lucid',
      String(process.pid),
      target,
    ],
    { env, cwd: '/', detached: true, stdio: 'ignore' },
  )
  await new Promise((ok, no) => {
    child.once('spawn', ok)
    child.once('error', no)
  })
  child.unref()
}

async function replaceImage(file, target, relaunch = restart) {
  const backup = file + '.old'
  await fs.link(target, backup)
  await fs.rename(file, target)
  try {
    await relaunch(target)
  } catch (e) {
    await fs.rename(backup, target)
    throw e
  }
}

async function install(info, progress) {
  const { version, source } = info || {}
  if (!/^\d+\.\d+\.\d+$/.test(version) || process.arch !== 'x64') throw Error('Unsupported release')
  const image = process.env.APPIMAGE
  const target = await fs.realpath(image || process.execPath)
  if (!image && !/^\/opt\/(Lucid|lucid)\/lucid$/.test(target)) throw Error('Use an installed Linux package.')
  const format = formats[image ? 0 : 1]
  const file = name(version, format)
  const getGitHub = async (asset, ms) => {
    const res = await fetch(
      'https://github.com/Starmanfromskies/Lucid/releases/download/v' + version + '/' + asset,
      { signal: AbortSignal.timeout(ms) },
    )
    if (!res.ok) throw Error('Linux download unavailable')
    return res
  }

  let item
  let useHost = source === 'host'
  if (useHost) {
    try {
      const checked = await checkHost('0.0.0', format)
      if (!checked || checked.version !== version) throw Error('Linux host release mismatch')
      item = validate(checked, file)
    } catch {
      useHost = false
    }
  }
  if (!item) {
    const list = await (await getGitHub(name(version, 'update.json'), 15000)).json()
    item = validate(
      list.find((x) => x.file === file),
      file,
    )
  }

  const dir = await fs.mkdtemp(
    path.join(image ? path.dirname(target) : require('node:os').tmpdir(), '.lucid-update-'),
  )
  const dest = path.join(dir, file)
  try {
    // Another server takes over when one breaks off or sends wrong bytes. GitHub is the last.
    let done = false
    for (const endpoint of useHost ? network().origins() : []) {
      try {
        await download(await fetchFromHost(file, 0, undefined, [endpoint]), item, dest, progress)
        done = true
        break
      } catch {
        await fs.rm(dest, { force: true })
      }
    }
    if (!done) await download(await getGitHub(file, 600000), item, dest, progress)
    if (image) await replaceImage(dest, target)
    else {
      await promisify(execFile)('/usr/bin/pkexec', ['/usr/bin/dpkg', '--install', dest])
      await restart(target)
    }
    progress(100)
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

module.exports = {
  install,
  name,
  payload,
  formats,
  validate,
  validateManifest,
  newerVersion,
  checkHost,
  fetchFromHost,
  download,
  replaceImage,
}
