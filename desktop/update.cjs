const crypto = require('node:crypto')
const https = require('node:https')
const tls = require('node:tls')
const fs = require('node:fs')
const path = require('node:path')
const { pipeline } = require('node:stream/promises')
const network = require('./network.cjs')

const hostDir = process.env.LUCID_HOST_DIR || __dirname
const { publicKey } = JSON.parse(fs.readFileSync(path.join(hostDir, 'host.json'), 'utf8'))

async function download(name, offset = 0, timeout) {
  const effectiveTimeout = timeout ?? (name.endsWith('.json') ? 10000 : 30000)
  let problem
  for (const endpoint of network.origins())
    try {
      return await fetchFile(endpoint, name, offset, effectiveTimeout)
    } catch (e) {
      problem = e
    }
  throw problem || Error('Update service unavailable')
}

function fetchFile({ host, ca, port = 443, agent, pin }, name, offset, timeout = 30000) {
  const headers = offset ? { Range: 'bytes=' + offset + '-' } : {}
  return new Promise((resolve, reject) => {
    const opts = {
      hostname: host,
      port,
      agent: agent ?? false,
      path: '/updates/' + name,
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

function verify(info, current, admin = false, key = publicKey) {
  const { version, sha256, size, signature } = info
  if (
    typeof signature !== 'string' ||
    !/^\d+\.\d+\.\d+$/.test(version) ||
    !/^[a-f0-9]{64}$/.test(sha256) ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    !crypto.verify(
      null,
      Buffer.from([...(admin ? ['lucid-admin'] : []), version, sha256, size].join('\n')),
      key,
      Buffer.from(signature, 'base64'),
    )
  )
    throw Error('Invalid release signature')
  const before = current.split('.').map(Number)
  return (
    version
      .split('.')
      .map((n, i) => +n - before[i])
      .find((n) => n !== 0) > 0
  )
}

async function check(current, admin = false, key = publicKey) {
  await network.refresh(true)
  const manifestName = admin ? 'admin-latest.json' : 'latest.json'
  let problem
  for (const endpoint of network.origins()) {
    try {
      const res = await fetchFile(endpoint, manifestName, 0, 10000)
      let text = ''
      for await (const part of res) {
        text += part
        if (text.length > 16384) {
          res.destroy()
          throw Error('Invalid release information')
        }
      }
      const info = JSON.parse(text)
      return verify(info, current, admin, key) ? info : null
    } catch (e) {
      problem = e
    }
  }
  throw problem || Error('Update service unavailable')
}

// A partial download is only useful for this signed digest. Verify all bytes,
// including the cached prefix, before giving the file an executable extension.
async function install(info, dir, ...rest) {
  try {
    return await fetchUpdate(info, dir, ...rest)
  } catch (e) {
    // Windows reports a file that the virus protection holds back as UNKNOWN, or it is already gone.
    if (['UNKNOWN', 'ENOENT'].includes(e.code) && String(e.path).endsWith('.part'))
      throw Error(
        'Windows Security blocked the downloaded update, so nothing was installed. Install version ' +
          info.version +
          ' with the complete installer instead.',
        { cause: e },
      )
    throw e
  }
}

async function fetchUpdate(info, dir, onProgress, get = download, admin = false) {
  const { size, version, sha256 } = info
  if (
    !/^[a-f0-9]{64}$/.test(sha256) ||
    !/^\d+\.\d+\.\d+$/.test(version) ||
    !Number.isSafeInteger(size) ||
    size <= 0
  )
    throw Error('Invalid release information')
  const name = (admin ? 'LucidAdmin-Setup-' : 'Driftcall-Setup-') + version
  const partial = path.join(dir, 'Driftcall-' + sha256 + '.part')
  const target = path.join(dir, name + '-' + crypto.randomUUID() + '.exe')
  const cached = await fs.promises.lstat(partial).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  let offset = cached?.size ?? 0
  if (cached && (!cached.isFile() || !offset || offset > size)) {
    await fs.promises.rm(partial, { recursive: true, force: true })
    offset = 0
  }
  if (offset < size) {
    const res = await get(name + '.exe', offset)
    if (res.statusCode === 200) {
      if (offset) await fs.promises.unlink(partial)
      offset = 0
    } else if (
      res.statusCode !== 206 ||
      !offset ||
      res.headers['content-range'] !== 'bytes ' + offset + '-' + (size - 1) + '/' + size
    ) {
      res.destroy()
      await fs.promises.rm(partial, { force: true })
      throw Error('Invalid download range')
    }
    let n = offset,
      last = -1
    res.on('data', (chunk) => {
      n += chunk.length
      if (n > size) return res.destroy(Error('Unexpected download size'))
      const progress = Math.floor((n * 100) / size)
      if (progress !== last) onProgress((last = progress))
    })
    // Keep an incomplete transfer for the next explicit retry.
    await pipeline(res, fs.createWriteStream(partial, { flags: offset ? 'a' : 'wx', mode: 0o600 }))
    if (n < size) throw Error('Download interrupted')
  }
  const hash = crypto.createHash('sha256')
  const input = fs.createReadStream(partial)
  for await (const chunk of input) hash.update(chunk)
  if (input.bytesRead !== size || hash.digest('hex') !== sha256) {
    await fs.promises.rm(partial, { force: true })
    throw Error('Incorrect download checksum')
  }
  await fs.promises.rename(partial, target)
  try {
    const fallbackOrigins = network
      .origins()
      .filter((o) => !o.agent && o.host && o.pin)
      .map((o) => ({ host: o.host, port: o.port || 443, pin: o.pin }))
    if (fallbackOrigins.length) {
      await fs.promises.writeFile(target + '.origins.json', JSON.stringify(fallbackOrigins), { mode: 0o600 })
    }
  } catch {}
  return target
}

module.exports = { check, install, verify, download, fetchFile }
