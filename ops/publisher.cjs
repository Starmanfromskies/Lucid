// Windows publisher. SSH and release signing use different keys.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { pipeline } = require('node:stream/promises')
const config = require('../desktop/host.json')
const { prepare } = require('../admin/publish.cjs')
const { readDelta } = require('./receive-release.cjs')
const updates = require('../desktop/update.cjs')

const HOST_RE = /^[a-z0-9][a-z0-9.-]{0,252}$/
const dir = path.join(process.env.LOCALAPPDATA || require('node:os').homedir(), 'LucidPublisher')

function profileFor(targetHost) {
  return path.join(dir, targetHost + '.json')
}

function resolveStaticHost(explicitHost) {
  if (explicitHost) {
    if (!HOST_RE.test(explicitHost)) throw Error('Invalid publisher host: ' + explicitHost)
    return explicitHost
  }
  if (process.env.DRIFTCALL_UPDATE_HOST) {
    const envHost = process.env.DRIFTCALL_UPDATE_HOST.trim()
    if (!HOST_RE.test(envHost)) throw Error('Invalid DRIFTCALL_UPDATE_HOST: ' + envHost)
    if (fs.existsSync(profileFor(envHost))) return envHost
  }
  if (typeof config.updateHost === 'string' && HOST_RE.test(config.updateHost)) {
    if (fs.existsSync(profileFor(config.updateHost))) return config.updateHost
  }
  return config.host
}

async function resolveTargetHost(explicitHost, options = {}) {
  if (explicitHost) {
    if (!HOST_RE.test(explicitHost)) throw Error('Invalid publisher host: ' + explicitHost)
    return explicitHost
  }
  if (options.forceCore) return config.host
  if (process.env.DRIFTCALL_UPDATE_HOST) {
    const envHost = process.env.DRIFTCALL_UPDATE_HOST.trim()
    if (!HOST_RE.test(envHost)) throw Error('Invalid DRIFTCALL_UPDATE_HOST: ' + envHost)
    if (fs.existsSync(profileFor(envHost))) return envHost
  }
  if (typeof config.updateHost === 'string' && HOST_RE.test(config.updateHost)) {
    if (fs.existsSync(profileFor(config.updateHost))) return config.updateHost
  }
  if (!options.skipDiscover) {
    const network = require('../desktop/network.cjs')
    for (const endpoint of network.allCores()) {
      try {
        const routes = await network.request(endpoint, '/routes', null, null, 2500)
        const discovered =
          routes?.updateOrigin?.host ||
          (Array.isArray(routes?.nodes) ? routes.nodes.find((n) => n?.updates)?.host : '')
        if (discovered && HOST_RE.test(discovered) && fs.existsSync(profileFor(discovered))) {
          return discovered
        }
        break
      } catch {}
    }
  }
  return config.host
}

function protect(data, open = false) {
  const method = open ? 'Unprotect' : 'Protect'
  const cmd =
    "Add-Type -AssemblyName System.Security; $ErrorActionPreference='Stop'; $data=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::" +
    method +
    "($data,$null,'CurrentUser'))"
  return Buffer.from(
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], {
      windowsHide: true,
      input: Buffer.from(data).toString('base64'),
      encoding: 'utf8',
    }).trim(),
    'base64',
  )
}
const fingerprint = (k) =>
  'SHA256:' + crypto.createHash('sha256').update(k).digest('base64').replace(/=+$/, '')

function setup(explicitHost, options = {}) {
  const targetHost = explicitHost
    ? HOST_RE.test(explicitHost)
      ? explicitHost
      : (() => {
          throw Error('Invalid publisher host')
        })()
    : options.forceCore
      ? config.host
      : process.env.DRIFTCALL_UPDATE_HOST?.trim() || config.updateHost || config.host
  const profile = profileFor(targetHost)
  const { utils } = require('../admin/node_modules/ssh2')
  const trusted = JSON.parse(
    fs.readFileSync(path.join(process.env.APPDATA, 'Lucid Admin', 'ssh-hosts.json'), 'utf8'),
  )[targetHost + ':22']
  if (!/^SHA256:[a-zA-Z0-9+/]{43}$/.test(trusted))
    throw Error('Missing trusted SSH fingerprint for ' + targetHost)
  fs.mkdirSync(dir, { recursive: true })
  if (!fs.existsSync(profile)) {
    const pair = utils.generateKeyPairSync('ed25519')
    const sealed = protect(pair.private)
    if (!protect(sealed, true).equals(Buffer.from(pair.private)))
      throw Error('Windows key protection unavailable')
    fs.writeFileSync(
      profile,
      JSON.stringify({ trusted, public: pair.public.trim(), sealed: sealed.toString('base64') }),
      { flag: 'wx' },
    )
  }
  const saved = JSON.parse(fs.readFileSync(profile))
  if (saved.trusted !== trusted || !/^ssh-ed25519 [A-Za-z0-9+/=]+$/.test(saved.public))
    throw Error('Check publisher identity')
  const network = require('../desktop/network.cjs')
  const targetPin = targetHost === config.host ? config.pin : network.lookup(targetHost)?.pin || ''
  const vars = {
    public: saved.public,
    verifier: Buffer.from(config.publicKey).toString('base64'),
    pin: targetPin,
    receiver: fs.readFileSync(path.join(__dirname, 'receive-release.cjs')).toString('base64'),
  }
  const pre = Object.entries(vars)
    .map(([k, v]) => k + "='" + v + "'")
    .join('\n')
  const script = fs.readFileSync(path.join(__dirname, 'publisher-setup.sh'), 'utf8').replaceAll('\r', '')
  fs.writeFileSync(path.join(__dirname, '../release/register-publisher.sh'), pre + '\n' + script)
}

// With a base the update host builds the full installer from the one it already has.
function envelope(release, key, base) {
  const linux = release.filename === 'linux-latest.json'
  const admin = release.filename === 'admin-latest.json'
  const fallback = !linux ? release.files[1] : undefined
  const header = Buffer.from(
    JSON.stringify(
      linux
        ? {
            channel: 'linux',
            manifest: JSON.parse(release.manifest),
          }
        : {
            admin,
            manifest: JSON.parse(release.manifest),
            full: fallback && { size: fallback.length, sha256: fallback.hash, ...(base && { base }) },
          },
    ),
  )
  const length = Buffer.alloc(4)
  length.writeUInt32BE(header.length)
  const signature = crypto.sign(null, Buffer.concat([Buffer.from('lucid-publish-v1\n'), header]), key)
  return Buffer.concat([length, signature, header])
}

async function publish(target, explicitHost, options = {}) {
  const mode = target === true ? 'admin' : target === false ? 'client' : target
  const admin = mode === 'admin'
  const linux = mode === 'linux'
  const targetHost = await resolveTargetHost(explicitHost, options)
  const saved = JSON.parse(fs.readFileSync(profileFor(targetHost)))
  const file = path.join(
    __dirname,
    '../release',
    admin ? 'admin/updates/admin-latest.json' : linux ? 'updates/linux-latest.json' : 'updates/latest.json',
  )
  const release = prepare(file, updates)
  if (
    JSON.parse(release.manifest).version !==
    (admin ? require('../admin/package.json') : require('../package.json')).version
  )
    throw Error('Rebuild before publishing')
  const key = fs.readFileSync(
    process.env.DRIFTCALL_RELEASE_KEY ||
      path.join(require('node:os').homedir(), '.ssh', 'driftcall_release_ed25519.pem'),
  )
  const base = baseOf(release)
  if (base)
    try {
      await send(release, targetHost, saved, key, base)
      return
    } catch (e) {
      // An update host with an older receiver, or without the previous release, needs every byte.
      if (!/Missing base|Rebuilt installer differs|Incomplete upload/.test(e.message)) throw e
      console.log('The update host cannot rebuild from ' + base + '. Sending the full installer...')
    }
  await send(release, targetHost, saved, key)
}

function baseOf(release) {
  const [update, full] = release.files
  if (!full || release.filename === 'linux-latest.json') return
  const delta = readDelta(fs.readFileSync(update.file))
  if (delta.sha256 !== full.hash || delta.size !== full.length) throw Error('Rebuild before publishing')
  return delta.base
}

async function send(release, targetHost, saved, key, base) {
  const { Client } = require('../admin/node_modules/ssh2')
  const header = envelope(release, key, base)
  const files = base ? release.files.slice(0, 1) : release.files
  console.log('Publishing ' + release.filename + ' via restricted publisher to ' + targetHost + '...')
  const ssh = new Client()
  let sent = 0,
    last = 0
  async function* upload() {
    yield header
    for (const f of files) {
      for await (const chunk of fs.createReadStream(f.file)) {
        sent += chunk.length
        if (sent - last > 10000000) {
          last = sent
          console.log(Math.floor(sent / 1e6) + ' MB sent')
        }
        yield chunk
      }
    }
  }
  try {
    await new Promise((ok, no) => {
      ssh.on('error', no)
      ssh.once('close', () => no(Error('Publisher disconnected')))
      ssh.once('ready', () => {
        ssh.exec('lucid-publish-v1', (err, stream) => {
          if (err) return no(err)
          let reply = '',
            problem = ''
          stream.on('data', (d) => {
            reply = (reply + d).slice(-200)
          })
          stream.stderr.on('data', (d) => {
            problem = (problem + d).slice(-2000)
          })
          stream.on('close', (code) =>
            code === 0 && reply.trim() === 'Published'
              ? ok()
              : no(
                  Error(
                    'Release rejected. ' + (/Error: (.{1,80})/.exec(problem)?.[1] ?? 'Incomplete upload'),
                  ),
                ),
          )
          // The receiver explains a refusal in its answer, which arrives after the broken upload.
          pipeline(upload(), stream).catch(() => setTimeout(no, 5000, Error('Incomplete upload')))
        })
      })
      ssh.connect({
        host: targetHost,
        port: 22,
        username: 'driftcall-deploy',
        privateKey: protect(Buffer.from(saved.sealed, 'base64'), true),
        hostVerifier: (k) => fingerprint(k) === saved.trusted,
        keepaliveInterval: 15000,
        readyTimeout: 20000,
      })
    })
    console.log('Verified upload', release.filename, sent, 'to', targetHost)
  } finally {
    ssh.end()
  }
}

function configured(targetHost) {
  const host = targetHost ? targetHost : resolveStaticHost()
  return fs.existsSync(profileFor(host))
}

function parseArgs(argv) {
  let mode = ''
  let explicitHost = ''
  let forceCore = false
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--core') {
      forceCore = true
    } else if (argv[i] === '--host') {
      explicitHost = argv[++i] || ''
      if (!explicitHost) throw Error('Missing value for --host')
    } else if (argv[i].startsWith('--host=')) {
      explicitHost = argv[i].slice('--host='.length)
    } else if (!mode) {
      mode = argv[i]
    }
  }
  return { mode, explicitHost, forceCore }
}

module.exports = { envelope, baseOf, publish, configured, setup, resolveTargetHost, parseArgs }
if (require.main === module) {
  const { mode, explicitHost, forceCore } = parseArgs(process.argv.slice(2))
  if (mode === 'setup') setup(explicitHost, { forceCore })
  else if (['client', 'admin', 'linux'].includes(mode))
    publish(mode, explicitHost, { forceCore }).catch((e) => {
      console.error(e.message)
      process.exitCode = 1
    })
  else throw Error('Use setup, client, admin or linux [--host <host> | --core]')
}
