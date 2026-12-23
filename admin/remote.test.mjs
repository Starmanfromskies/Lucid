import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomBytes, createHash } from 'node:crypto'
import { once } from 'node:events'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import ssh from 'ssh2'
import remote from './remote.cjs'
import versions from './core-version.cjs'
import releases from './publish.cjs'
const root = resolve('..')
test('host validation and generated Bash syntax for every mode', () => {
  for (const bad of ['x.test;exit', '10.1.1.1:22', 'https://foo.org', '-o', 'bad test', 'x.test\nwhoami'])
    assert.throws(() => remote.validate(bad))
  const git = 'C:/Program Files/Git/bin/bash.exe'
  for (const mode of ['install', 'upgrade', 'attach', 'gateway']) {
    const input = remote.script(root, 'voice.example.org', '127.0.0.1', mode)
    execFileSync(existsSync(git) ? git : 'bash', ['-n'], { input })
    if (mode !== 'attach') {
      assert.match(input, /> server\/portal\.mjs/)
      assert.match(input, /> server\/traffic\.mjs/)
      assert.match(input, /> server\/updateSync\.mjs/)
      assert.match(input, /> server\/version\.mjs/)
      assert.match(input, /> server\/entitlements\.mts/)
      assert.match(input, /stripTypeScriptTypes/)
      assert.match(input, /> server\/package\.json/)
      assert.match(input, /> server\/node\.mjs/)
      assert.match(input, /node"? --check/)
      assert.match(input, /IPAccounting=yes/)
    }
    if (mode === 'upgrade') {
      assert.match(input, /SKIP_PRIMARY_PIN=1/)
      assert.match(input, /install -o root -g root -m 0644 server\/\*\.mjs server\/\*\.mts server\/package\.json \/opt\/driftcall\/server\//)
      assert.match(input, /drift-media\.service\.d\/traffic\.conf/)
      assert.match(input, /systemctl set-property drift-media\.service IPAccounting=yes/)
    }
    if (mode === 'gateway') {
      assert.match(input, /install -m 0644 server\/\*\.mjs server\/\*\.mts server\/package\.json "\$base\/server\/"/)
      assert.match(input, /StateDirectory=lucid-media lucid-media\/updates/)
      assert.match(input, /TRAFFIC_STATE_FILE=\/var\/lib\/lucid-media\/traffic-state\.json/)
      assert.match(input, /lucid-livekit\.service\.d\/traffic\.conf/)
      assert.match(input, /systemctl set-property lucid-livekit\.service IPAccounting=yes/)
    }
    if (mode === 'install') {
      assert.match(input, /python3 ports.py/)
      assert.doesNotMatch(input, /bash prepare.sh|ufw |killall |systemctl restart /)
      assert.match(input, /Restart=always/)
      assert.match(input, /OnUnitActiveSec=60/)
      assert.match(input, /DynamicUser=yes/)
      assert.match(input, /StateDirectory=lucid-media lucid-media\/updates/)
      assert.match(input, /CORE_FALLBACKS_FILE=\/var\/lib\/lucid-media\/core-fallbacks\.json/)
      assert.match(input, /TRAFFIC_STATE_FILE=\/var\/lib\/lucid-media\/traffic-state\.json/)
      assert.match(input, /URI:https:/)
    }
  }
  const primaryUpgrade = remote.script(root, '127.0.0.1', '127.0.0.1', 'upgrade')
  execFileSync(existsSync(git) ? git : 'bash', ['-n'], { input: primaryUpgrade })
  assert.doesNotMatch(primaryUpgrade, /export SKIP_PRIMARY_PIN=1/)
  const fp = Array(32).fill('AB').join(':')
  const secondaryUpgrade = remote.script(root, 'eu-core.example.org', '127.0.0.1', 'upgrade', 22, {
    targetCertSha256: fp.toLowerCase(),
  })
  execFileSync(existsSync(git) ? git : 'bash', ['-n'], { input: secondaryUpgrade })
  assert.match(secondaryUpgrade, /export SKIP_PRIMARY_PIN=1/)
  assert.match(secondaryUpgrade, new RegExp("export TARGET_CORE_CERT_SHA256='" + fp + "'"))
  // A core off port 443: gateways dial host:port, their relay keeps the bare address.
  const custom = remote.script(root, 'voice.example.org', '127.0.0.1', 'install', 22, { corePort: 18443 })
  assert.match(custom, /^core=127\.0\.0\.1$/m)
  assert.match(custom, /^coreaddr=127\.0\.0\.1:18443$/m)
  assert.match(custom, /^CORE=\$coreaddr$/m)
  assert.match(primaryUpgrade, /^coreaddr=127\.0\.0\.1$/m)
  assert.throws(() => remote.script(root, 'voice.example.org', '127.0.0.1', 'install', 22, { corePort: '1;id' }))
})
test('a newer core is never reported as outdated or replaced by older modules', () => {
  const bundled = { version: '1.0.47', hash: 'bundle' }
  assert.equal(versions.outdated({ coreVersion: '1.0.45', coreHash: 'old' }, bundled), true)
  assert.equal(versions.outdated({ coreVersion: '1.0.47', coreHash: 'bundle' }, bundled), false)
  assert.equal(versions.outdated({ coreVersion: '1.0.47', coreHash: 'edited' }, bundled), true)
  assert.equal(versions.outdated({ coreVersion: '1.0.48', coreHash: 'next' }, bundled), false)
  assert.equal(versions.outdated({ coreVersion: '1.0.100', coreHash: 'next' }, bundled), false)
  assert.equal(versions.outdated({ coreHash: 'unknown' }, bundled), true)
  assert.equal(versions.outdated({}, bundled), true)

  const git = 'C:/Program Files/Git/bin/bash.exe'
  const dir = mkdtempSync(join(tmpdir(), 'lucid-guard-'))
  try {
    mkdirSync(join(dir, 'server'))
    mkdirSync(join(dir, 'live'))
    const write = (folder, version) =>
      writeFileSync(join(dir, folder, 'package.json'), JSON.stringify({ name: 'x', version }, null, 2))
    write('server', '1.0.47')
    for (const mode of ['upgrade', 'gateway']) {
      const text = remote.script(root, 'voice.example.org', '127.0.0.1', mode)
      const guard = /^# Never replace newer modules[\s\S]*?^fi$/m.exec(text)[0]
      // The check has to run before the first change on the server.
      assert.ok(text.indexOf(guard) < text.indexOf('LUCID_STEP backup'))
      const input =
        'set -euo pipefail\n' + guard.replace(/\/opt\/driftcall\/server|\$base\/server/, 'live') + '\necho CONTINUE\n'
      const run = () => spawnSync(existsSync(git) ? git : 'bash', ['-s'], { input, cwd: dir, encoding: 'utf8' })
      for (const [version, allowed] of [
        ['1.0.45', true],
        ['1.0.47', true],
        ['1.0.9', true],
        ['1.0.48', false],
        ['1.0.100', false],
        ['1.1.0', false],
      ]) {
        write('live', version)
        const r = run()
        assert.equal(r.status, allowed ? 0 : 1, mode + ' over ' + version + ' ' + r.stderr)
        assert.equal(r.stdout.includes('CONTINUE'), allowed)
        if (!allowed) {
          const report = remote.reporter(() => {})
          report.add(r.stderr)
          assert.match(report.error(''), /already runs a newer version/)
        }
      }
      rmSync(join(dir, 'live/package.json'))
      assert.equal(run().status, 0)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
test('stage logs keep credentials private, decode chunk boundaries and explain failures', () => {
  const rows = [],
    report = remote.reporter((s) => rows.push(s))
  report.add('LUCID_STEP prefl')
  report.add('ight\nLUCID_PORTS 18000 18001 18002 18003\nLK_SECRET=confidential\nLUCID_ERROR existing\n')
  assert.equal(rows.length, 2)
  assert.match(rows[1], /18000.*18002.*18003.*18001/)
  assert.ok(!JSON.stringify(rows).includes('confidential'))
  assert.match(report.error(''), /already exists/)
  assert.match(remote.reporter(() => {}).error('sudo: password is required'), /Sudo/)
})
test('SSH verifies host key before authentication, registers prepared node, streams signed release', async (t) => {
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
    type: 'pkcs1',
    format: 'pem',
  })
  const password = randomBytes(16).toString('hex')
  const identity = ssh.utils.generateKeyPairSync('ed25519', { passphrase: password, cipher: 'aes256-ctr' })
  const authorized = ssh.utils.parseKey(identity.public)
  const sudo = randomBytes(10).toString('hex')
  const secret = randomBytes(32).toString('hex')
  const dir = mkdtempSync(join(tmpdir(), 'lucid-publish-'))
  const payload = randomBytes(1320300)
  const filename = 'LucidAdmin-Setup-1.0.1.exe',
    manifest = join(dir, 'admin-latest.json')
  writeFileSync(join(dir, filename), payload)
  writeFileSync(
    manifest,
    JSON.stringify({
      version: '1.0.1',
      size: payload.length,
      sha256: createHash('sha256').update(payload).digest('hex'),
    }),
  )
  const checks = { verify: (_info, _v, admin) => admin }
  const release = releases.prepare(manifest, checks)
  let authenticated = false,
    received
  const server = new ssh.Server({ hostKeys: [key] }, (client) => {
    client.on('error', () => {})
    client.on('authentication', (ctx) => {
      if (
        ctx.method === 'publickey' &&
        ctx.username === 'operator' &&
        ctx.key.data.equals(authorized.getPublicSSH()) &&
        (!ctx.signature || authorized.verify(ctx.blob, ctx.signature) === true)
      )
        return ctx.accept()
      if (ctx.method === 'password' && ctx.password === password) {
        authenticated = true
        ctx.accept()
      } else ctx.reject()
    })
    client.on('ready', () =>
      client.on('session', (accept) => {
        accept().on('exec', (ok, _no, info) => {
          const stream = ok(),
            chunks = []
          const elevated = info.command.startsWith('sudo -S')
          let prompted = elevated
          if (elevated) stream.stderr.write('LUCID_SUDO')
          stream.on('data', (chunk) => {
            if (prompted) {
              assert.equal(chunk.toString(), sudo + '\n')
              prompted = false
              stream.stderr.write('LUCID_READY\n')
            } else chunks.push(chunk)
          })
          stream.on('end', () => {
            const input = Buffer.concat(chunks)
            if (info.command === 'bash -s' || elevated) {
              assert.ok(!input.toString().includes(sudo))
              assert.ok(input.toString().includes('LUCID_RESULT'))
              assert.ok(!input.toString().includes(password))
              stream.write(
                'LUCID_RESULT\nLK_KEY=DC00000000000000000000\nLK_SECRET=' +
                  secret +
                  '\n' +
                  readFileSync('../desktop/server.crt', 'utf8'),
              )
            } else {
              received = input
              assert.match(info.command, /sha256sum -c/)
              assert.match(info.command, /mv admin-latest.json/)
            }
            stream.exit(0)
            stream.end()
          })
        })
      }),
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const options = {
    host: '127.0.0.1',
    port: server.address().port,
    username: 'root',
    password,
    mode: 'attach',
    name: 'Test',
  }
  await assert.rejects(
    remote.run(
      options,
      root,
      'core.example.org',
      async () => false,
      () => {},
    ),
  )
  assert.equal(authenticated, false)
  const verify = async (_host, _port, fingerprint) => fingerprint.startsWith('SHA256:')
  const result = await remote.run(options, root, 'core.example.org', verify, () => {})
  assert.equal(result.secret, secret)
  assert.equal(result.op, 'nodeAdd')
  await assert.rejects(
    remote.run({ ...options, password: 'incorrect' }, root, 'core.example.org', verify, () => {}),
    /SSH authentication failed/,
  )
  const progress = []
  const keyed = await remote.run(
    { ...options, username: 'operator', privateKey: identity.private, sudo },
    root,
    'core.example.org',
    verify,
    (s) => progress.push(s),
  )
  assert.equal(keyed.secret, secret)
  assert.ok(progress.includes('Sudo access verified'))
  await remote.run({ ...options, mode: 'publish' }, root, 'core.example.org', verify, () => {}, release)
  assert.deepEqual(received, payload)
  writeFileSync(join(dir, filename), 'broken')
  assert.throws(() => releases.prepare(manifest, checks))
})
