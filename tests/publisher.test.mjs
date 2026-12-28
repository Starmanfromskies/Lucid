import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign, createHash } from 'node:crypto'
import { mkdtempSync, openSync, closeSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { envelope } from '../ops/publisher.cjs'
import { receive } from '../ops/receive-release.cjs'
import { makeDelta } from '../ops/delta.cjs'

test('restricted publisher verifies both signatures, preserves previous files on failure and refuses downgrade', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-pub-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const hash = (b) => createHash('sha256').update(b).digest('hex')
  const update = Buffer.alloc(500001, 14),
    full = Buffer.alloc(800030, 11)
  function upload(admin, version, bad = '') {
    const filename = admin ? 'admin-latest.json' : 'latest.json'
    const size = update.length,
      sha256 = hash(update)
    const signature = sign(
      null,
      Buffer.from([...(admin ? ['lucid-admin'] : []), version, sha256, size].join('\n')),
      privateKey,
    ).toString('base64')
    const manifest = JSON.stringify({
      version,
      sha256,
      size,
      signature: bad === 'manifest' ? 'bad' : signature,
    })
    const header = envelope(
      { filename, manifest, files: [{}, { length: full.length, hash: hash(full) }] },
      privateKey,
    )
    if (bad === 'header') header[20] ^= 1
    const path = join(dir, 'input')
    writeFileSync(
      path,
      Buffer.concat([
        header,
        update,
        bad === 'partial' ? full.subarray(5) : bad === 'hash' ? Buffer.alloc(full.length) : full,
      ]),
    )
    const fd = openSync(path, 'r')
    try {
      receive(dir, publicKey, fd)
    } finally {
      closeSync(fd)
    }
  }
  for (const admin of [false, true]) {
    upload(admin, '1.0.0')
    for (const fail of ['partial', 'hash', 'manifest', 'header'])
      assert.throws(() => upload(admin, '1.0.1', fail))
    const filename = join(dir, admin ? 'admin-latest.json' : 'latest.json')
    assert.equal(JSON.parse(readFileSync(filename)).version, '1.0.0')
    assert.equal(
      readdirSync(dir).some((n) => n.includes('1.0.1') || n.startsWith('.publish-')),
      false,
    )
    upload(admin, '1.0.1')
    assert.throws(() => upload(admin, '1.0.0'), /newer release/)
    assert.deepEqual(readFileSync(join(dir, (admin ? 'LucidAdmin' : 'Driftcall') + '-Full-1.0.1.exe')), full)
    assert.equal(JSON.parse(readFileSync(filename)).version, '1.0.1')
    for (const file of readdirSync(dir)) rmSync(join(dir, file))
  }

  // With a base only the update travels, and the host builds the full installer from the last one.
  const list = (parts) => parts.map((sum, i) => ({ at: i * 1000, size: 1000, sum: String(sum) }))
  const make = (parts) => Buffer.concat(parts.map((n) => Buffer.alloc(1000, n)))
  const small = (version, base, parts, old, bad) => {
    const target = {
      bytes: make(parts),
      hash: createHash('sha256').update(make(parts)).digest(),
      blocks: list(parts),
    }
    const delta = makeDelta(
      target,
      [{ version: base, hash: createHash('sha256').update(make(old)).digest(), blocks: list(old) }],
      version,
      { host: 'h', pin: 'p' },
    )
    const payload = Buffer.concat([Buffer.from('program'), delta, Buffer.from('rest')])
    const sha256 = hash(payload)
    const signature = sign(null, Buffer.from([version, sha256, payload.length].join('\n')), privateKey)
    const manifest = JSON.stringify({
      version,
      sha256,
      size: payload.length,
      signature: signature.toString('base64'),
    })
    const files = [{}, { length: target.bytes.length, hash: bad ? hash(update) : hash(target.bytes) }]
    const path = join(dir, 'input')
    writeFileSync(
      path,
      Buffer.concat([envelope({ filename: 'latest.json', manifest, files }, privateKey, base), payload]),
    )
    const fd = openSync(path, 'r')
    try {
      receive(dir, publicKey, fd)
    } finally {
      closeSync(fd)
    }
    return target.bytes
  }
  writeFileSync(join(dir, 'Driftcall-Full-2.0.0.exe'), make([1, 2, 3]))
  const built = small('2.0.1', '2.0.0', [3, 1, 4], [1, 2, 3])
  assert.deepEqual(readFileSync(join(dir, 'Driftcall-Full-2.0.1.exe')), built)
  assert.throws(() => small('2.0.2', '1.9.9', [3], [1, 2, 3]), /Missing base/)
  assert.throws(() => small('2.0.2', '../2.0.0', [3], [1, 2, 3]), /Invalid release/)
  assert.throws(() => small('2.0.2', '2.0.1', [3, 5], [9, 3, 1]), /differs/)
  assert.throws(() => small('2.0.2', '2.0.1', [3, 5], [3, 1, 4], true), /checksum/)
  assert.equal(JSON.parse(readFileSync(join(dir, 'latest.json'))).version, '2.0.1')
  assert.equal(
    readdirSync(dir).some((n) => n.includes('2.0.2') || n.startsWith('.publish-')),
    false,
  )
  for (const file of readdirSync(dir)) rmSync(join(dir, file))

  // Verify signed Linux channel publishing (AppImage + deb + linux-latest.json)
  const appImage = Buffer.alloc(300011, 21)
  const deb = Buffer.alloc(250007, 33)
  function uploadLinux(version, bad = '') {
    const items = [
      { file: 'Lucid-' + version + '-linux-x86_64.AppImage', data: appImage },
      { file: 'Lucid-' + version + '-linux-amd64.deb', data: deb },
    ].map(({ file, data }) => {
      const sha256 = hash(data)
      const size = data.length
      const signature = sign(
        null,
        Buffer.from(['lucid-linux-v1', file, size, sha256].join('\n')),
        privateKey,
      ).toString('base64')
      return { file, size, sha256, signature: bad === 'manifest' ? 'bad' : signature }
    })
    const manifest = JSON.stringify({ version, items })
    const header = envelope({ filename: 'linux-latest.json', manifest, files: [] }, privateKey)
    if (bad === 'header') header[20] ^= 1
    const path = join(dir, 'input-linux')
    writeFileSync(
      path,
      Buffer.concat([
        header,
        appImage,
        bad === 'hash' ? Buffer.alloc(deb.length) : bad === 'partial' ? deb.subarray(5) : deb,
      ]),
    )
    const fd = openSync(path, 'r')
    try {
      receive(dir, publicKey, fd)
    } finally {
      closeSync(fd)
    }
  }
  uploadLinux('1.0.28')
  for (const fail of ['partial', 'hash', 'manifest', 'header'])
    assert.throws(() => uploadLinux('1.0.29', fail))
  assert.equal(JSON.parse(readFileSync(join(dir, 'linux-latest.json'))).version, '1.0.28')
  uploadLinux('1.0.29')
  assert.throws(() => uploadLinux('1.0.28'), /newer release/)
  assert.deepEqual(readFileSync(join(dir, 'Lucid-1.0.29-linux-x86_64.AppImage')), appImage)
  assert.deepEqual(readFileSync(join(dir, 'Lucid-1.0.29-linux-amd64.deb')), deb)
})
