const { Client } = require('ssh2')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
const { isIPv4 } = require('node:net')
function validate(host) {
  if (
    typeof host !== 'string' ||
    host.length > 253 ||
    !(isIPv4(host) || /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host))
  )
    throw Error('Use an IPv4 address or a domain name.')
  return host
}
const stages = {
  preflight: 'Checking privileges, OS, systemd and existing services',
  prerequisites: 'Checking prerequisite tools and installing only missing packages',
  packages: 'Checking package mirrors and verifying the installation plan',
  address: 'Resolving the public IPv4 address',
  downloads: 'Downloading the private Node.js runtime',
  livekit: 'Downloading LiveKit',
  verification: 'Verifying both archive checksums',
  runtime: 'Extracting into the private staging directory',
  dependencies: 'Installing locked server dependencies locally',
  ports: 'Checking local TCP and UDP port availability',
  certificate: 'Creating TLS identity and media credentials',
  units: 'Preparing isolated systemd units',
  activation: 'Enabling the gateway and media service at boot',
  health: 'Verifying local service health',
  recovery: 'Automatic recovery enabled · restart 5s · check 60s',
  rollback: 'Rolling back the new installation',
  backup: 'Backing up the core and verifying SQLite',
  upgrade: 'Installing the updated core',
  registration: 'Reading public endpoint and enrollment data',
}
const problems = {
  packages: 'Missing utilities need system package changes. Install prerequisites manually and retry.',
  mirrors: 'Cannot refresh package lists. Check access to the configured OS package mirrors.',
  mediastart: 'LiveKit failed to start. Check journalctl -u lucid-livekit for the cause.',
  gatewaystart: 'The gateway failed to start. Check journalctl -u lucid-gateway for the cause.',
  timerstart: 'The recovery timer failed to start. Check journalctl -u lucid-recover.timer.',
  privilege: 'Root privileges are required. Use a sudo account with permission to run the installer.',
  arch: 'The bundled Node.js and LiveKit runtimes require x86-64.',
  os: 'Choose an x86-64 Debian or Ubuntu server.',
  systemd: 'A running systemd version 249 or newer is required.',
  busy: 'An installation is already running on this server.',
  existing: 'The Lucid media directory already exists. Choose Register a prepared node to reconnect it.',
  conflict: 'A unit name is already in use. Existing systemd units were left unchanged.',
  dns: 'The public endpoint has no usable IPv4 address. Check the DNS A record.',
  newer:
    'This server already runs a newer version than this Lucid Admin includes. Nothing was changed. Update Lucid Admin first.',
  samehost: 'Use a media endpoint separate from the core.',
  ports: 'No free ports were available. Check the local port range 18000–29999.',
  startup: 'The local service health check failed. Check the lucid-gateway and lucid-livekit journals.',
  endpoint: 'No prepared node matched this endpoint and core. Check the address and setup mode.',
  'missing-flock': 'Install util-linux (flock) first.',
  'missing-curl': 'Install curl first.',
  'missing-tar': 'Install tar first.',
  'missing-python3': 'Install python3 first.',
  'missing-sha256sum': 'Install coreutils first.',
  'missing-xz': 'Install xz-utils first.',
  'missing-getent': 'Install libc-bin first.',
  'missing-openssl': 'Install openssl first.',
}
// Never relay arbitrary remote output. Enrollment keys and sudo prompts stay out of the renderer.
function reporter(send) {
  let pending = '',
    reason = '',
    stage = ''
  function line(s) {
    const [marker, code] = s.split(' ')
    if (marker === 'LUCID_STEP' && Object.hasOwn(stages, code)) {
      if (code !== 'rollback') stage = code
      send(stages[code])
    }
    if (marker === 'LUCID_ERROR' && Object.hasOwn(problems, code)) reason = problems[code]
    if (/^LUCID_TURN (1[89]\d{3}|2\d{4})$/.test(s))
      send('Media relay · allow TCP and UDP ' + code + ' and outbound UDP 7882 to Core')
    const match = /^LUCID_PORTS (\d{1,5}) (\d{1,5}) (\d{1,5}) (\d{1,5})$/.exec(s)
    if (match)
      send(
        'Public TCP ' +
          match[1] +
          ' and ' +
          match[3] +
          ' · UDP ' +
          match[4] +
          ' · local signaling ' +
          match[2] +
          ' (keep private)',
      )
  }
  return {
    add(chunk) {
      pending += chunk.toString()
      const lines = pending.split(/\r?\n/)
      pending = lines.pop().slice(-1024)
      for (const s of lines) line(s)
    },
    error(raw) {
      if (reason) return reason
      if (/No space left on device/i.test(raw)) return 'The target filesystem is out of free space.'
      if (/mktemp:/.test(raw))
        return 'Cannot create private staging storage. Check disk space and permissions.'
      if (/sudo:|incorrect password|LUCID_SUDO/.test(raw))
        return 'Sudo authorization failed. Use an administrator account and enter its sudo password.'
      const failed = /Failed at (\w+)/.exec(raw)?.[1] || stage
      const hints = {
        downloads: 'Check outbound access to nodejs.org.',
        livekit: 'Check outbound access to GitHub.',
        dependencies: 'Check npm registry access and free space.',
        verification: 'Archive checksum verification failed.',
        activation: 'Check systemd unit creation and permissions.',
        health: 'Check the local service journals.',
        preflight: 'Check the existing core layout, certificate and lockfile.',
      }
      return (
        'Failed during ' +
        (Object.hasOwn(stages, failed) ? stages[failed] : 'SSH setup') +
        '. ' +
        (Object.hasOwn(hints, failed) ? hints[failed] : 'Check permissions and disk space.')
      )
    },
  }
}
function script(root, host, core, mode, sshPort = 22, extra = {}) {
  validate(host)
  validate(core)
  if (!Number.isInteger(sshPort) || sshPort < 1 || sshPort > 65535) throw Error('Invalid SSH port.')
  const corePort = extra?.corePort ?? 443
  if (!Number.isInteger(corePort) || corePort < 1 || corePort > 65535) throw Error('Invalid core port.')
  const files = [
    'server/index.mjs',
    'server/fleet.mjs',
    'server/admin.mjs',
    'server/node.mjs',
    'server/relay.mjs',
    'server/addons.mts',
    'server/callGuard.mts',
    'server/limits.mts',
    'server/customization.mjs',
    'server/diagnostics.mjs',
    'server/encryption.mts',
    'server/entitlements.mts',
    'server/features.mjs',
    'server/livekit.mjs',
    'server/mail.mts',
    'server/mailPage.mts',
    'server/pictureLimits.mts',
    'server/pictures.mts',
    'server/portal.mjs',
    'server/store.mjs',
    'server/subscriptions.mts',
    'server/traffic.mjs',
    'server/updateSync.mjs',
    'server/version.mjs',
    'server/package.json',
    'server/package-lock.json',

    'ops/backup.mjs',

    'desktop/server.crt',
  ]
  const staging = files.map((file) => {
    const target = file.startsWith('ops/') ? file.slice(4) : file.startsWith('desktop/') ? 'core.crt' : file
    return "printf '%s' '" + readFileSync(join(root, file)).toString('base64') + "' | base64 -d > " + target
  })
  const commands = [
    'set -euo pipefail',
    'umask 077',
    mode === 'install' ? 'work=$(mktemp -d /opt/.lucid-stage-XXXXXXXX)' : 'work=$(mktemp -d)',
    'trap \'rm -rf -- "$work"\' EXIT',
    'cd "$work"',
    'mkdir server',
    'endpoint=' + host,
    'core=' + core,
    // Gateways dial this address. The bare host still limits what their TURN service may reach.
    'coreaddr=' + core + (corePort === 443 ? '' : ':' + corePort),
    'sshport=' + sshPort,
  ]
  if (mode === 'upgrade' && host !== core) {
    commands.push('export SKIP_PRIMARY_PIN=1')
    const fp = typeof extra?.targetCertSha256 === 'string' ? extra.targetCertSha256.trim().toUpperCase() : ''
    if (/^[0-9A-F]{2}(?::[0-9A-F]{2}){31}$/.test(fp))
      commands.push("export TARGET_CORE_CERT_SHA256='" + fp + "'")
  }
  if (mode === 'install' || mode === 'gateway') {
    const binary = readFileSync(join(__dirname, 'lucid-turn.gz'))
    const hash = createHash('sha256').update(binary).digest('hex')
    commands.push(
      "base64 -d >turn.gz <<'LUCID_BINARY'",
      binary
        .toString('base64')
        .match(/.{1,4096}/g)
        .join('\n'),
      'LUCID_BINARY',
      "echo '" + hash + "  turn.gz' | sha256sum -c -",
      'gzip -dc turn.gz >lucid-turn',
      readFileSync(join(__dirname, 'turn.sh'), 'utf8').replaceAll('\r', ''),
    )
    commands.push(
      "printf '%s' '" +
        readFileSync(join(__dirname, 'ports.py')).toString('base64') +
        "' | base64 -d > ports.py",
    )
  }
  if (mode !== 'attach') {
    const name =
      mode === 'upgrade' ? 'upgrade.sh' : mode === 'gateway' ? 'upgrade-node.sh' : 'prepare-node.sh'
    commands.push(
      ...staging,
      '(',
      readFileSync(join(__dirname, name), 'utf8').replaceAll('\r', ''),
      ') </dev/null',
    )
  }
  if (mode !== 'upgrade' && mode !== 'gateway')
    commands.push(
      'echo LUCID_STEP registration >&2',
      'base=/opt/lucid-media',
      'if [ ! -f "$base/media-endpoint" ]; then base=/etc/driftcall; fi',
      'if [ ! -f "$base/media-endpoint" ] || [ "$(cat "$base/media-endpoint")" != "$endpoint" ] || ! grep -Fxq "CORE=$coreaddr" "$base/service.env"; then echo LUCID_ERROR endpoint >&2; exit 1; fi',
      'if [ -f "$base/ports" ]; then echo "LUCID_PORTS $(cat "$base/ports")" >&2; fi',
      'echo LUCID_RESULT',
      'grep -E "^LK_(KEY|SECRET)=" "$base/service.env"',
      'cat "$base/tls.crt"',
    )
  return commands.join('\n') + '\n'
}
async function run(options, root, core, verify, onStage, release) {
  const { mode, username, password, privateKey } = options
  const host = validate(options.host.trim().toLowerCase())
  const endpoint = validate((options.endpoint || host).trim().toLowerCase())
  const port = Number(options.port)
  if (
    !['upgrade', 'install', 'attach', 'publish', 'gateway'].includes(mode) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !/^[_a-z][_a-z0-9-]{0,31}$/.test(username)
  )
    throw Error('Invalid SSH options.')
  if (['install', 'attach'].includes(mode) && (!options.name?.trim() || options.name.trim().length > 48))
    throw Error('Use 1–48 characters for the location name.')
  if (['install', 'attach'].includes(mode) && endpoint === core) throw Error('Use a separate host for media.')
  const input = release ? null : script(root, endpoint, core, mode, port, options)
  const ssh = new Client()
  let denied = false
  const report = reporter(onStage)
  onStage('Connecting to ' + host + ' on SSH port ' + port)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error('SSH timed out. Check the target service before retrying.')),
      900000,
    )
    timer.unref()
    ssh.on('error', (e) =>
      reject(
        Error(
          denied
            ? 'SSH host key rejected. Verify the fingerprint with the provider.'
            : e.level === 'client-authentication'
              ? 'SSH authentication failed. Try the SSH key guide or a sudo user.'
              : e.code === 'ECONNREFUSED'
                ? 'SSH refused the connection. Check the SSH port.'
                : e.code === 'ENOTFOUND'
                  ? 'SSH hostname not found.'
                  : 'SSH connection failed. Check the address, port and network.',
        ),
      ),
    )
    ssh.once('close', () => {
      clearTimeout(timer)
      reject(Error('SSH connection closed.'))
    })
    ssh.once('ready', () => {
      onStage('SSH authenticated as ' + username)
      if (release) {
        require('./publish.cjs').publish(ssh, release, onStage).then(resolve, reject)
        return
      }
      onStage(
        mode === 'upgrade'
          ? 'Backing up and updating the core…'
          : mode === 'attach'
            ? 'Reading node configuration…'
            : 'Installing Node.js, LiveKit and the gateway…',
      )
      const elevated = username !== 'root'
      if (elevated && /[\r\n]/.test(options.sudo ?? ''))
        return reject(Error('Use a single-line sudo password.'))
      const command = elevated
        ? "sudo -S -p 'LUCID_SUDO' bash -c 'echo LUCID_READY >&2; exec bash -s'"
        : 'bash -s'
      ssh.exec(command, (err, stream) => {
        if (err) return reject(Error('Could not start the installer.'))
        let output = '',
          errors = ''
        stream.on('data', (data) => {
          output = (output + data).slice(-8192)
        })
        let ready = !elevated,
          answered = false
        stream.stderr.on('data', (data) => {
          errors = (errors + data).slice(-4096)
          if (!ready) {
            if (errors.includes('LUCID_READY')) {
              ready = true
              errors = ''
              onStage('Sudo access verified')
              stream.end(input)
            } else if (errors.includes('LUCID_SUDO')) {
              if (answered || !options.sudo) {
                stream.end()
                reject(Error('Sudo password required or rejected. Enter the sudo password for this account.'))
                return
              }
              answered = true
              errors = ''
              stream.write(options.sudo + '\n')
            }
            return
          }
          report.add(data)
        })
        stream.on('error', () => reject(Error('Connection interrupted.')))
        stream.on('close', (code) => {
          if (code !== 0) return reject(Error(report.error(errors)))
          if (mode === 'upgrade' || mode === 'gateway') return resolve()
          const result = output.split('LUCID_RESULT\n').at(-1)
          const lk = /LK_KEY=(DC[a-f0-9]{20})/.exec(result)?.[1],
            secret = /LK_SECRET=([a-f0-9]{64})/.exec(result)?.[1]
          const cert = /-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/.exec(result)?.[0]
          if (!cert || !lk || !secret) return reject(Error('Incomplete node configuration.'))
          resolve({ op: 'nodeAdd', host: endpoint, name: options.name, lk, secret, cert })
        })
        if (!elevated) stream.end(input)
      })
    })
    ssh.connect({
      host,
      port,
      username,
      ...(privateKey ? { privateKey, passphrase: password || undefined } : { password }),
      readyTimeout: 90000,
      keepaliveInterval: 15000,
      hostVerifier: (key, cb) => {
        const fingerprint = 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '')
        onStage('Checking the SSH host fingerprint')
        verify(host, port, fingerprint).then(
          (ok) => {
            denied = !ok
            cb(!!ok)
          },
          () => {
            denied = true
            cb(false)
          },
        )
      },
    })
  }).finally(() => ssh.end())
}
module.exports = { run, script, validate, reporter }
