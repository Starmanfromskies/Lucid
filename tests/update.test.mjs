import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:https'
import updates from '../desktop/update.cjs'
import { Readable } from 'node:stream'
import { createHash, X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import { buildUpdate, installer } from '../ops/delta.cjs'
import { readDelta, rebuild } from '../ops/receive-release.cjs'
import { assemble } from '../ops/assemble.cjs'
import bases from '../ops/bases.cjs'

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'driftcall-blocks-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  function write(version, blocks) {
    const file = path.join(dir, 'Driftcall-Setup-' + version + '.exe')
    const sizes = blocks.map(() => 65536)
    const bytes = Buffer.concat(blocks.map((value, i) => Buffer.alloc(sizes[i], value)))
    fs.writeFileSync(file, bytes)
    fs.writeFileSync(
      file + '.blockmap',
      gzipSync(
        JSON.stringify({ version: '2', files: [{ offset: 0, sizes, checksums: blocks.map(String) }] }),
      ),
    )
    return file
  }
  return { dir, write, update: path.join(dir, 'update.exe') }
}

function certificate(dir) {
  const key = path.join(dir, 'key.pem')
  const cert = path.join(dir, 'cert.pem')
  const openssl = 'C:/Program Files/Git/usr/bin/openssl.exe'
  execFileSync(
    fs.existsSync(openssl) ? openssl : 'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-keyout',
      key,
      '-out',
      cert,
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    { stdio: 'pipe' },
  )
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) }
}

test('a fresh build or an incompatible base ships the complete installer', (t) => {
  const { dir, write, update } = fixture(t)
  const current = write('1.0.10', [1, 2, 3])
  assert.equal(buildUpdate(dir, '1.0.10', update), false)
  write('1.0.9', [4, 5, 6])
  assert.equal(buildUpdate(dir, '1.0.10', update), false)
  assert.deepEqual(fs.readFileSync(update), fs.readFileSync(current))
  fs.truncateSync(current, 14)
  assert.throws(() => installer(current), /block length/)
})

test(
  'the Windows updater reconstructs reordered blocks and rejects missing or altered bases',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const { dir, write, update } = fixture(t)
    const first = write('1.0.8', [1, 2, 3, 5])
    const second = write('1.0.9', [3, 2, 5, 1])
    const target = write('1.0.10', [5, 2, 4, 1, 3, 3])
    const tls = certificate(dir)
    const body = fs.readFileSync(target)
    let requests = 0
    const server = createServer(tls, (req, res) => {
      assert.equal(req.url, '/updates/Driftcall-Full-1.0.10.exe')
      requests++
      if (requests === 1) {
        res.writeHead(200, { 'Content-Length': body.length })
        res.write(body.subarray(0, 65536), () => res.destroy())
        return
      }
      if (requests === 2) {
        assert.equal(req.headers.range, 'bytes=65536-')
        res.writeHead(206, {
          'Content-Length': body.length - 65536,
          'Content-Range': 'bytes 65536-' + (body.length - 1) + '/' + body.length,
        })
        res.end(body.subarray(65536))
        return
      }
      res.writeHead(200, { 'Content-Length': body.length })
      res.end(body)
    })
    t.after(() => server.close())
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    assert.equal(
      buildUpdate(dir, '1.0.10', update, {
        host: '127.0.0.1:' + server.address().port,
        pin: new X509Certificate(tls.cert).fingerprint256,
      }),
      true,
    )
    assert.ok(fs.statSync(update).size < fs.statSync(target).size / 2)
    const verify = (file, full = target) =>
      spawnSync(update, ['--verify', file, full], { timeout: 10000 }).status
    assert.equal(verify(first), 0)
    assert.equal(verify(second), 0)
    fs.writeFileSync(first, 'bad')
    assert.equal(verify(first), 3)
    fs.unlinkSync(second)
    assert.equal(verify(second), 3)
    assert.equal(requests, 0)
    const fallback = () => promisify(execFile)(update, ['--verify-full'], { timeout: 10000 })
    await fallback()
    body[0] ^= 1
    await assert.rejects(fallback(), { code: 1 })
    assert.equal(requests, 3)
  },
)

// Members can be many versions behind. The update holds what the last version lacks, and the updater
// fetches from the update host only what an older one lacks on top of that.
test(
  'an older version downloads only its missing parts, resumes them and changes the host after a failure',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const { dir, write, update } = fixture(t)
    const oldest = write('1.0.2', [1, 2, 3, 9, 9, 9])
    write('1.0.3', [1, 2, 3, 4, 5, 6])
    const target = write('1.0.4', [1, 4, 2, 8, 3, 5, 6])
    const tls = certificate(dir)
    const body = fs.readFileSync(target)
    const asked = []
    let broken = false
    const server = createServer(tls, (req, res) => {
      const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range).map(Number)
      asked.push([from / 65536, (to + 1) / 65536])
      const part = body.subarray(from, to + 1)
      res.writeHead(206, {
        'Content-Length': part.length,
        'Content-Range': 'bytes ' + from + '-' + to + '/' + body.length,
      })
      if (asked.length === 1) return res.write(part.subarray(0, 32768), () => res.destroy())
      res.end(broken ? Buffer.alloc(part.length) : part)
    })
    t.after(() => server.close())
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const pin = new X509Certificate(tls.cert).fingerprint256
    assert.equal(buildUpdate(dir, '1.0.4', update, { host: '127.0.0.1:' + server.address().port, pin }), true)
    const run = (file) => promisify(execFile)(update, ['--verify', file], { timeout: 20000 })

    // The first address does not answer, and the second one breaks off once.
    fs.writeFileSync(
      update + '.origins.json',
      JSON.stringify([
        { host: '127.0.0.1', port: 9, pin },
        { host: '127.0.0.1', port: server.address().port, pin },
      ]),
    )
    await run(oldest)
    // Block 8 at place 3 comes with the update. Only 4, 5 and 6 are fetched.
    assert.deepEqual(asked, [
      [1, 2],
      [1.5, 2],
      [5, 7],
    ])
    asked.length = 0
    await run(path.join(dir, 'Driftcall-Setup-1.0.3.exe'))
    assert.deepEqual(asked, [])
    broken = true
    asked.push('no interruption')
    await assert.rejects(run(oldest), { code: 1 })
  },
)

test(
  'the update host and GitHub rebuild the full installer from the previous one',
  { skip: process.platform !== 'win32' },
  (t) => {
    const { dir, write, update } = fixture(t)
    const old = write('1.0.3', [1, 2, 3, 4, 5, 6])
    const target = write('1.0.4', [1, 4, 2, 8, 3, 5, 6, 7])
    assert.equal(buildUpdate(dir, '1.0.4', update, { host: 'h', pin: 'p' }), true)
    const bytes = fs.readFileSync(update)
    const out = path.join(dir, 'out.exe')
    const delta = readDelta(bytes)
    assert.deepEqual([delta.version, delta.base], ['1.0.4', '1.0.3'])
    rebuild(bytes, old, out)
    assert.deepEqual(fs.readFileSync(out), fs.readFileSync(target))
    fs.rmSync(out)
    const wrong = path.join(dir, 'wrong.exe')
    fs.writeFileSync(wrong, Buffer.alloc(6 * 65536))
    assert.throws(() => rebuild(bytes, wrong, out), /differs/)
    fs.writeFileSync(wrong, 'short')
    assert.throws(() => rebuild(bytes, wrong, out), /Invalid delta/)
    assert.ok(!fs.existsSync(out))

    const calls = []
    const releases = { 'v1.0.4/Lucid-Update-1.0.4.exe': update, 'v1.0.3/Lucid-Setup-1.0.3.exe': old }
    const work = path.join(dir, 'work')
    fs.mkdirSync(work)
    const gh = (...args) => {
      calls.push(args.slice(0, 3).join(' '))
      if (args[1] === 'download') fs.copyFileSync(releases[args[2] + '/' + args[4]], path.join(work, args[4]))
    }
    assemble('v1.0.4', work, gh)
    assert.deepEqual(fs.readFileSync(path.join(work, 'Lucid-Setup-1.0.4.exe')), fs.readFileSync(target))
    assert.deepEqual(calls.slice(2), ['release upload v1.0.4', 'release edit v1.0.4'])
    // Nothing becomes public when the previous installer is not the expected one.
    releases['v1.0.3/Lucid-Setup-1.0.3.exe'] = wrong
    calls.length = 0
    assert.throws(() => assemble('v1.0.4', work, gh), /not the one/)
    assert.equal(calls.length, 2)
    assert.throws(() => assemble('v1.0.4; rm', work, gh), /Expected a tag/)
  },
)

test('block maps of all published versions are loaded once and checked', async (t) => {
  const { dir } = fixture(t)
  const hash = (b) => createHash('sha256').update(b).digest('hex')
  const map = Buffer.from('map')
  const asset = (name, bytes) => ({
    name,
    digest: 'sha256:' + hash(bytes),
    browser_download_url: 'https://example.test/' + name,
  })
  const release = (version, setup = 'Lucid-Setup-' + version + '.exe') => ({
    tag_name: 'v' + version,
    assets: [asset(setup, Buffer.from(version)), asset(setup + '.blockmap', map)],
  })
  const list = [
    release('1.0.3'),
    { ...release('1.0.4'), draft: true },
    release('1.0.1', 'Driftcall-Setup-1.0.1.exe'),
  ]
  list.push({ tag_name: 'v1.0.0', assets: [asset('Lucid-Setup-1.0.0.exe', Buffer.from('x'))] })
  let maps = 0,
    answer = map
  const get = async (url) => {
    if (url.startsWith('https://api.')) return new Response(JSON.stringify(list))
    maps++
    return new Response(answer)
  }
  const found = await bases.lucid(get, dir)
  assert.deepEqual(found.map((b) => b.version).sort(), ['1.0.1', '1.0.3'])
  assert.equal(found.find((b) => b.version === '1.0.3').hash.toString('hex'), hash(Buffer.from('1.0.3')))
  await bases.lucid(get, dir)
  assert.equal(maps, 2)
  list.unshift(release('1.0.5'))
  answer = Buffer.from('changed')
  await assert.rejects(bases.lucid(get, dir), /block map of 1.0.5/)
})

test('an update that Windows Security holds back says so', async (t) => {
  const { dir } = fixture(t)
  const info = { version: '1.0.8', size: 5, sha256: 'a'.repeat(64) }
  const held = Object.assign(Error('UNKNOWN: unknown error, open'), {
    code: 'UNKNOWN',
    path: path.join(dir, 'Driftcall-' + info.sha256 + '.part'),
  })
  const run = (e) =>
    updates.install(
      info,
      dir,
      () => {},
      () => Promise.reject(e),
    )
  await assert.rejects(run(held), /Windows Security blocked.*version 1\.0\.8 with the complete installer/)
  await assert.rejects(run(Error('Update timed out')), /^Error: Update timed out$/)
})

test(
  'a small update that Defender refuses is replaced by the complete installer',
  { skip: process.platform !== 'win32' },
  (t) => {
    const { dir, write, update } = fixture(t)
    write('1.0.8', [1, 2, 3, 5])
    const target = write('1.0.9', [3, 2, 5, 1])
    const server = { host: '127.0.0.1:1', pin: 'AA:BB' }
    const seen = []
    const build = (scan) => buildUpdate(dir, '1.0.9', update, server, false, [], scan)
    assert.equal(
      build((file) => seen.push(fs.statSync(file).size) > 0),
      false,
    )
    assert.equal(seen.length, 1)
    assert.deepEqual(fs.readFileSync(update), fs.readFileSync(target))
    // Without a scanner the release goes on as before.
    assert.equal(
      build(() => {
        throw Error('Microsoft Defender was not found')
      }),
      true,
    )
  },
)

test('interrupted updates resume by digest, handle old hosts and verify cached bytes', async (t) => {
  const { dir } = fixture(t)
  const data = Buffer.from('local test installer')
  const info = {
    version: '1.0.7',
    size: data.length,
    sha256: createHash('sha256').update(data).digest('hex'),
  }
  const partial = path.join(dir, 'Driftcall-' + info.sha256 + '.part')
  const progress = []
  function run(offset, bytes, range) {
    return updates.install(
      info,
      dir,
      (n) => progress.push(n),
      async (name, start) => {
        assert.equal(start, offset)
        assert.equal(name, 'Driftcall-Setup-1.0.7.exe')
        return Object.assign(Readable.from([bytes]), {
          statusCode: range ? 206 : 200,
          headers: { 'content-range': range },
        })
      },
    )
  }
  await assert.rejects(run(0, data.subarray(0, 5)), /interrupted/)
  assert.deepEqual(fs.readFileSync(partial), data.subarray(0, 5))
  const range = 'bytes 5-19/20'
  assert.deepEqual(fs.readFileSync(await run(5, data.subarray(5), range)), data)
  assert.deepEqual(progress, [25, 100])
  assert.ok(!fs.existsSync(partial))
  fs.writeFileSync(partial, 'wrong')
  await assert.rejects(run(5, data.subarray(5), range), /checksum/)
  assert.ok(!fs.existsSync(partial))
  fs.writeFileSync(partial, 'wrong')
  await assert.rejects(run(5, data.subarray(5), 'bytes 4-19/20'), /range/)
  assert.ok(!fs.existsSync(partial))
  fs.writeFileSync(partial, 'wrong')
  assert.deepEqual(fs.readFileSync(await run(5, data)), data)
})
