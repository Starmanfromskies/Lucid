// Forced SSH command, installed root-owned outside the writable update directory.
// Only an envelope signed by the release key may choose bytes for a fixed feed.
const fs = require('node:fs')
const crypto = require('node:crypto')
const { join } = require('node:path')
const { inflateRawSync } = require('node:zlib')
const linuxFormats = ['x86_64.AppImage', 'amd64.deb']
const MAGIC = Buffer.from('lucid-delta-v2\n')

// Reads the delta inside a compact update, as written by delta.cjs. The first base is the version it
// follows, and copies from that base together with the literal bytes are the complete installer.
function readDelta(update) {
  const start = update.indexOf(MAGIC)
  if (start < 0) throw Error('Missing delta')
  let at = start + MAGIC.length
  const bytes = (n) => {
    if (n < 0 || n > update.length - at) throw Error('Invalid delta')
    return update.subarray(at, (at += n))
  }
  const int = () => bytes(4).readInt32LE()
  const text = () => bytes(bytes(1)[0]).toString()
  const list = (fields) => {
    const count = int()
    if (count < 0 || count > 1e6) throw Error('Invalid delta')
    return Array.from({ length: count }, () => fields.map(int))
  }
  const sha256 = bytes(32).toString('hex')
  const size = int()
  const [version, , , base] = [text(), text(), text(), text()]
  const count = int()
  if (count < 1) throw Error('Invalid delta')
  const bases = Array.from({ length: Math.min(count, 10000) }, () => ({
    sha256: bytes(32).toString('hex'),
    copies: list([0, 0, 0]),
  }))
  const literals = list([0, 0])
  return {
    sha256,
    size,
    version,
    base,
    baseSha256: bases[0].sha256,
    copies: bases[0].copies,
    literals,
    data: update.subarray(at),
  }
}

// Writes the full installer from the previous one and a compact update, so nobody has to send it.
function rebuild(update, baseFile, target) {
  const { sha256, size, copies, literals, data } = readDelta(update)
  const input = fs.openSync(baseFile, 'r')
  const out = fs.openSync(target, 'wx+')
  let complete = false
  try {
    const { size: available } = fs.fstatSync(input)
    const fits = (at, n, limit) => at >= 0 && n > 0 && at + n <= limit
    const total = literals.reduce((n, [, length]) => n + length, 0)
    if (size <= 0 || total > size || !literals.every(([at, n]) => fits(at, n, size)))
      throw Error('Invalid delta')
    const buffer = Buffer.alloc(1024 * 1024)
    for (const [at, from, length] of copies) {
      if (!fits(at, length, size) || !fits(from, length, available)) throw Error('Invalid delta')
      for (let done = 0; done < length;) {
        const n = fs.readSync(input, buffer, 0, Math.min(buffer.length, length - done), from + done)
        if (!n) throw Error('Incomplete base')
        fs.writeSync(out, buffer, 0, n, at + done)
        done += n
      }
    }
    // The resource can be followed by other parts of the program, which end the stream early.
    const text = total ? inflateRawSync(data, { maxOutputLength: total }) : Buffer.alloc(0)
    if (text.length !== total) throw Error('Invalid delta')
    let offset = 0
    for (const [at, length] of literals) {
      fs.writeSync(out, text, offset, length, at)
      offset += length
    }
    const hash = crypto.createHash('sha256')
    let read = 0
    for (let n; (n = fs.readSync(out, buffer, 0, buffer.length, read)); read += n)
      hash.update(buffer.subarray(0, n))
    if (read !== size || hash.digest('hex') !== sha256) throw Error('Rebuilt installer differs')
    complete = true
    return { sha256, size }
  } finally {
    fs.closeSync(input)
    fs.closeSync(out)
    if (!complete) fs.rmSync(target, { force: true })
  }
}

function receive(dir, key, fd = 0) {
  function read(n) {
    const data = Buffer.alloc(n)
    let offset = 0
    while (offset < n) {
      const size = fs.readSync(fd, data, offset, n - offset, null)
      if (!size) throw Error('Incomplete upload')
      offset += size
    }
    return data
  }
  const length = read(4).readUInt32BE()
  if (length > 16384) throw Error('Invalid header')
  const signature = read(64)
  const header = read(length)
  if (!crypto.verify(null, Buffer.concat([Buffer.from('lucid-publish-v1\n'), header]), key, signature))
    throw Error('Invalid signature')
  const parsed = JSON.parse(header)
  const linux = parsed.channel === 'linux'
  const { admin, manifest, full } = parsed
  const { version } = manifest || {}
  if (!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version || '')) throw Error('Invalid release')

  let name
  let expectedFiles = []
  let fingerprint
  if (linux) {
    if (!Array.isArray(manifest.items) || manifest.items.length !== linuxFormats.length)
      throw Error('Invalid release')
    name = 'linux-latest.json'
    expectedFiles = linuxFormats.map((format) => {
      const file = 'Lucid-' + version + '-linux-' + format
      const item = manifest.items.find((x) => x && x.file === file)
      if (
        !item ||
        typeof item.signature !== 'string' ||
        !Number.isSafeInteger(item.size) ||
        item.size <= 0 ||
        item.size > 1024 ** 3 ||
        !/^[a-f0-9]{64}$/.test(item.sha256) ||
        !crypto.verify(
          null,
          Buffer.from(['lucid-linux-v1', item.file, item.size, item.sha256].join('\n')),
          key,
          Buffer.from(item.signature, 'base64'),
        )
      )
        throw Error('Invalid release')
      return { asset: file, size: item.size, sha256: item.sha256 }
    })
    fingerprint = expectedFiles.map((x) => x.sha256).join(':')
  } else {
    const { sha256, size } = manifest
    if (
      typeof admin !== 'boolean' ||
      !crypto.verify(
        null,
        Buffer.from([...(admin ? ['lucid-admin'] : []), version, sha256, size].join('\n')),
        key,
        Buffer.from(manifest.signature, 'base64'),
      )
    )
      throw Error('Invalid release')
    name = admin ? 'admin-latest.json' : 'latest.json'
    const prefix = admin ? 'LucidAdmin' : 'Driftcall'
    expectedFiles = [
      { asset: prefix + '-Setup-' + version + '.exe', size, sha256 },
      ...(full
        ? [
            {
              asset: prefix + '-Full-' + version + '.exe',
              size: full.size,
              sha256: full.sha256,
              base: full.base,
            },
          ]
        : []),
    ]
    fingerprint = sha256
  }

  const dest = join(dir, name)
  const stage = fs.mkdtempSync(join(dir, '.publish-'))
  try {
    const files = []
    for (const file of expectedFiles) {
      if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > 1024 * 1024 * 1024)
        throw Error('Invalid size')
      const target = join(stage, file.asset)
      if (file.base !== undefined) {
        if (!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(file.base)) throw Error('Invalid release')
        const base = join(dir, file.asset.replace(version, file.base))
        if (!fs.existsSync(base)) throw Error('Missing base')
        const made = rebuild(fs.readFileSync(join(stage, files[0])), base, target)
        if (made.size !== file.size || made.sha256 !== file.sha256) throw Error('Incorrect checksum')
        fs.chmodSync(target, 0o644)
        files.push(file.asset)
        continue
      }
      const out = fs.openSync(target, 'wx')
      const hash = crypto.createHash('sha256')
      try {
        for (let left = file.size; left > 0;) {
          const data = read(Math.min(left, 256 * 1024))
          hash.update(data)
          fs.writeFileSync(out, data)
          left -= data.length
        }
      } finally {
        fs.closeSync(out)
      }
      if (hash.digest('hex') !== file.sha256) throw Error('Incorrect checksum')
      fs.chmodSync(target, 0o644)
      files.push(file.asset)
    }
    fs.writeFileSync(join(stage, name), JSON.stringify(manifest, null, 2))
    fs.chmodSync(join(stage, name), 0o644)
    if (fs.existsSync(dest)) {
      const previous = JSON.parse(fs.readFileSync(dest, 'utf8'))
      const old = previous.version.split('.').map(Number)
      const diff = version
        .split('.')
        .map((n, i) => +n - old[i])
        .find(Boolean)
      const prevFingerprint = linux ? (previous.items || []).map((x) => x.sha256).join(':') : previous.sha256
      if (diff < 0 || (!diff && prevFingerprint !== fingerprint))
        throw Error('Refusing to overwrite newer release')
      if (diff > 0) {
        const backup = 'previous-' + (linux ? 'linux-' : admin ? 'admin-' : '') + version + '.json'
        fs.copyFileSync(dest, join(stage, backup))
        fs.renameSync(join(stage, backup), join(dir, backup))
      }
    }
    for (const asset of [...files, name]) fs.renameSync(join(stage, asset), join(dir, asset))
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
}
module.exports = { receive, readDelta, rebuild, MAGIC }
if (require.main === module) {
  if (process.env.SSH_ORIGINAL_COMMAND !== 'lucid-publish-v1') process.exit(2)
  const base =
    fs.existsSync('/opt/lucid-media/media-endpoint') && fs.existsSync('/opt/lucid-media/publisher.pub')
      ? '/opt/lucid-media'
      : '/opt/driftcall'
  receive(join(base, 'updates'), fs.readFileSync(join(base, 'publisher.pub')))
  console.log('Published')
}
