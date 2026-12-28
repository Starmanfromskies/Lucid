const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { gunzipSync, deflateRawSync } = require('node:zlib')
const { execFileSync } = require('node:child_process')
const { MAGIC } = require('./receive-release.cjs')

// The block map of an NSIS setup, as offset, size and checksum of each block. A stale map can only
// lead to a wrong file, never to a wrong installation: everybody checks the hash of the whole result.
function blocks(map) {
  const { version, files } = JSON.parse(gunzipSync(map))
  if (version !== '2' || files.length !== 1 || files[0].offset !== 0)
    throw Error('Unsupported NSIS block map')
  const { sizes, checksums } = files[0]
  if (checksums?.length !== sizes.length) throw Error('Unsupported NSIS block map')
  let at = 0
  return sizes.map((size, i) => {
    if (!Number.isSafeInteger(size) || size <= 0) throw Error('Invalid block length')
    const block = { at, size, sum: checksums[i] }
    at += size
    return block
  })
}

function installer(file) {
  const bytes = fs.readFileSync(file)
  const list = blocks(fs.readFileSync(file + '.blockmap'))
  const last = list.at(-1)
  if (!last || last.at + last.size !== bytes.length) throw Error('Invalid block length in ' + file)
  return { bytes, blocks: list, hash: crypto.createHash('sha256').update(bytes).digest() }
}

function int(...values) {
  const data = Buffer.alloc(4 * values.length)
  values.forEach((n, i) => data.writeInt32LE(n, 4 * i))
  return data
}
function text(value) {
  const bytes = Buffer.from(value)
  if (!bytes.length || bytes.length >= 128) throw Error('Invalid update metadata')
  return Buffer.concat([Buffer.from([bytes.length]), bytes])
}

// Neighboring blocks that also follow each other in the base become one copy.
function copies(target, base) {
  const known = new Map(base.blocks.map((b) => [b.sum, b]))
  const runs = []
  for (const { at, size, sum } of target.blocks) {
    const from = known.get(sum)
    if (from?.size !== size) continue
    const last = runs.at(-1)
    if (last && last.at + last.size === at && last.from + last.size === from.at) last.size += size
    else runs.push({ at, from: from.at, size })
  }
  return runs
}

// bases[0] is the version members have now. Everything it lacks travels inside the update. The other
// bases have their own list of copies, and the updater fetches just the rest from the full installer
// on the update host. A base costs some hundred bytes, so every earlier version can take part.
function makeDelta(target, bases, version, { host, pin }) {
  const have = new Set(bases[0].blocks.map((b) => b.sum + b.size))
  const literals = []
  for (const { at, size, sum } of target.blocks) {
    if (have.has(sum + size)) continue
    const last = literals.at(-1)
    if (last && last.at + last.size === at) last.size += size
    else literals.push({ at, size })
  }
  return Buffer.concat([
    MAGIC,
    target.hash,
    int(target.bytes.length),
    ...[version, host, pin, bases[0].version].map(text),
    int(bases.length),
    ...bases.flatMap((base) => {
      const runs = copies(target, base)
      return [base.hash, int(runs.length), ...runs.map((r) => int(r.at, r.from, r.size))]
    }),
    int(literals.length),
    ...literals.map((l) => int(l.at, l.size)),
    deflateRawSync(Buffer.concat(literals.map((l) => target.bytes.subarray(l.at, l.at + l.size))), {
      level: 9,
    }),
  ])
}

const newestFirst = (a, b) => b.version.localeCompare(a.version, 'en', { numeric: true })

// published lists { version, hash, map } of earlier releases whose installers need not be on this PC.
// Without it only the installers in the folder take part.
function buildUpdate(
  dir,
  version,
  destination,
  server = require('../desktop/host.json'),
  admin = false,
  published = [],
  // The release scripts pass `refused`.
  scan = () => false,
) {
  const prefix = admin ? 'LucidAdmin-Setup-' : 'Driftcall-Setup-'
  const source = path.join(dir, prefix + version + '.exe')
  const target = installer(source)
  // The updater downloads from this authority what an older version lacks.
  const origin = {
    host: server.host + (server.port && server.port !== 443 ? ':' + server.port : ''),
    pin: server.pin,
  }

  const bases = new Map()
  for (const item of published)
    bases.set(item.version, { version: item.version, hash: item.hash, blocks: blocks(item.map) })
  for (const name of fs.readdirSync(dir)) {
    const found = name.startsWith(prefix) && /^(\d+\.\d+\.\d+)\.exe$/.exec(name.slice(prefix.length))
    if (!found || !fs.existsSync(path.join(dir, name + '.blockmap'))) continue
    const file = path.join(dir, name)
    // A local build that differs from the published release of the same number is not what members have.
    const known = bases.get(found[1])
    if (known) {
      if (crypto.createHash('sha256').update(fs.readFileSync(file)).digest().equals(known.hash))
        known.file = file
    } else if (!published.length && found[1] !== version) {
      const { blocks: list, hash } = installer(file)
      bases.set(found[1], { version: found[1], hash, blocks: list, file })
    }
  }
  const earlier = [...bases.values()]
    .filter((b) => newestFirst(b, { version }) > 0)
    .sort(newestFirst)
    // Another Electron version can share too little to be worth the detour.
    .filter((b) => copies(target, b).reduce((n, r) => n + r.size, 0) > target.bytes.length / 4)
  if (!earlier.length) {
    fs.copyFileSync(source, destination)
    return false
  }

  const resource = destination + '.bin'
  fs.writeFileSync(resource, makeDelta(target, earlier, version, origin))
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
    // Defender sometimes takes the small updater for malware. Members then get the complete installer.
    let blocked = false
    try {
      blocked = scan(destination)
    } catch (e) {
      console.warn('Not scanned by Microsoft Defender:', e.message.split('\n')[0])
    }
    if (blocked) {
      console.warn('Microsoft Defender refuses the small update. Publishing the complete installer.')
      fs.rmSync(destination, { force: true })
      fs.copyFileSync(source, destination)
      return false
    }
    for (const { file } of earlier.filter((b) => b.file)) {
      execFileSync(destination, ['--verify', file, source], { timeout: 60000 })
      console.log('Reconstruction verified from', path.basename(file))
    }
    console.log('Small update from', earlier.length, 'versions, back to', earlier.at(-1).version)
    return true
  } finally {
    fs.unlinkSync(resource)
  }
}

/** Whether Microsoft Defender refuses this file. It only looks and removes nothing. */
function refused(file) {
  const folder = path.join(process.env.ProgramData || '', 'Microsoft/Windows Defender/Platform')
  const scanner = fs
    .readdirSync(folder)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((name) => path.join(folder, name, 'MpCmdRun.exe'))
    .filter((name) => fs.existsSync(name))
    .at(-1)
  if (!scanner) throw Error('Microsoft Defender was not found')
  try {
    execFileSync(scanner, ['-Scan', '-ScanType', '3', '-File', path.resolve(file), '-DisableRemediation'], {
      timeout: 120000,
    })
    return false
  } catch (e) {
    // The live protection may have taken the file away already.
    if (/found \d+ threats/.test(String(e.stdout)) || !fs.existsSync(file)) return true
    throw e
  }
}

module.exports = { installer, makeDelta, buildUpdate, refused }
