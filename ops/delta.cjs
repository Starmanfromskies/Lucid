const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { gunzipSync } = require('node:zlib')
const { execFileSync } = require('node:child_process')

function digest(bytes) {
  return crypto.createHash('sha256').update(bytes).digest()
}

function installer(file) {
  const bytes = fs.readFileSync(file)
  const map = JSON.parse(gunzipSync(fs.readFileSync(file + '.blockmap')))
  if (map.version !== '2' || map.files.length !== 1 || map.files[0].offset !== 0)
    throw Error('Unsupported NSIS block map')
  let offset = 0
  const blocks = new Map()
  for (const size of map.files[0].sizes) {
    if (!Number.isSafeInteger(size) || size <= 0 || size > bytes.length - offset)
      throw Error('Invalid block length')
    // Hash the actual bytes so a stale map cannot cause an incorrect copy.
    blocks.set(offset, { size, hash: digest(bytes.subarray(offset, offset + size)).toString('hex') })
    offset += size
  }
  if (offset !== bytes.length) throw Error('Block map does not cover ' + file)
  return { bytes, blocks, hash: digest(bytes) }
}

function int(n) {
  const data = Buffer.alloc(4)
  data.writeInt32LE(n)
  return data
}

// Each block is either present in every supported installer (one offset per base)
// or included once as literal bytes. The client never needs to fetch block maps.
function makeDelta(target, bases, version, { host, pin }) {
  const indexes = bases.map(({ blocks }) => new Map(Array.from(blocks, ([at, b]) => [b.hash, at])))
  const parts = [target.hash, int(target.bytes.length)]
  for (const field of [version, host, pin]) {
    const bytes = Buffer.from(field)
    if (!bytes.length || bytes.length >= 128) throw Error('Invalid update metadata')
    parts.push(Buffer.from([bytes.length]), bytes)
  }
  parts.push(int(bases.length), ...bases.map((b) => b.hash))
  for (const [at, { size, hash }] of target.blocks) {
    const offsets = indexes.map((index) => index.get(hash))
    if (offsets.every((n) => n !== undefined)) parts.push(int(-size), ...offsets.map(int))
    else parts.push(int(size), target.bytes.subarray(at, at + size))
  }
  return Buffer.concat(parts)
}

function buildUpdate(dir, version, destination, server = require('../desktop/host.json'), admin = false) {
  const prefix = admin ? 'LucidAdmin-Setup-' : 'Driftcall-Setup-'
  const source = path.join(dir, prefix + version + '.exe')
  const target = installer(source)
  const earlier = fs
    .readdirSync(dir)
    .filter((name) => name.startsWith(prefix) && /^\d+\.\d+\.\d+\.exe$/.test(name.slice(prefix.length)))
    .filter((name) => name.localeCompare(path.basename(source), 'en', { numeric: true }) < 0)
    .filter((name) => fs.existsSync(path.join(dir, name + '.blockmap')))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    .slice(0, 3)
  // The updater downloads its full fallback from this authority.
  const origin = { host: server.host + (server.port && server.port !== 443 ? ':' + server.port : ''), pin: server.pin }
  const bases = []
  let patch
  for (const name of earlier) {
    const base = installer(path.join(dir, name))
    const next = makeDelta(target, [...bases, base], version, origin)
    // An older Electron runtime can share very little with the current one.
    if (next.length >= target.bytes.length * 0.75 || (patch && next.length > patch.length * 1.6)) break
    bases.push({ hash: base.hash, blocks: base.blocks, name })
    patch = next
  }
  if (!patch) {
    fs.copyFileSync(source, destination)
    return false
  }
  const resource = destination + '.bin'
  fs.writeFileSync(resource, patch)
  try {
    const compiler = path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
    execFileSync(
      compiler,
      [
        '/nologo',
        '/target:winexe',
        '/optimize+',
        '/platform:x64',
        ...(admin ? ['/define:LUCID_ADMIN'] : []),
        '/win32icon:' + path.resolve(__dirname, '../build/icon.ico'),
        '/out:' + destination,
        '/resource:' + resource + ',delta',
        path.join(__dirname, 'Update.cs'),
      ],
      { stdio: 'inherit' },
    )
    for (const base of bases) {
      execFileSync(destination, ['--verify', path.join(dir, base.name)], { timeout: 60000 })
      console.log('Reconstruction verified from', base.name)
    }
    return true
  } finally {
    fs.unlinkSync(resource)
  }
}

module.exports = { installer, makeDelta, buildUpdate }
