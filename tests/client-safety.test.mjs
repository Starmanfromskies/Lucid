import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, globalAgent } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { shownLink } from '../src/links.ts'

const require = createRequire(import.meta.url)
const { ownFile } = require('../desktop/own-files.cjs')
const updates = require('../desktop/update.cjs')

test('a link shows the site that really opens', () => {
  assert.deepEqual(shownLink('https://lucidapp.ir/a?b=1#c'), { text: 'https://lucidapp.ir/a?b=1#c' })
  assert.deepEqual(shownLink('https://bank.com@evil.com/x'), { text: 'https://evil.com/x' })
  assert.deepEqual(shownLink('https://bank.com:login@evil.com'), { text: 'https://evil.com/' })
  assert.match(shownLink('https://b\u0430nk.com/').title, /^Opens xn--/)
  // An address with an @ in its path is an ordinary one.
  assert.equal(shownLink('https://medium.com/@name').text, 'https://medium.com/@name')
  assert.equal(shownLink('https://'), null)
})

test('only files of Lucid open inside Lucid', () => {
  const url = (...parts) => pathToFileURL(path.resolve(...parts)).href
  assert.equal(ownFile(url('dist/index.html')), true)
  assert.equal(ownFile(url('dist/index.html') + '?a=1#b'), true)
  assert.equal(ownFile(url('desktop/notify.html')), true)
  assert.equal(ownFile(url('package.json')), false)
  assert.equal(ownFile(url('dist/../package.json')), false)
  assert.equal(ownFile(url('dist').replace(/dist$/, 'dist/..%2fpackage.json')), false)
  assert.equal(ownFile('file://evil.example/share/picture.png'), false)
  assert.equal(ownFile(url('distribution/x')), false)
})

test('an update continues on another server after wrong or missing bytes', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lucid-origins-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const data = Buffer.from('local test installer')
  const info = {
    version: '1.0.7',
    size: data.length,
    sha256: createHash('sha256').update(data).digest('hex'),
  }
  const wrong = Buffer.alloc(data.length, 120)
  const run = async (servers) => {
    const asked = []
    const get = async (_name, offset, _timeout, bad) => {
      const endpoint = Object.keys(servers).find((name) => !bad.has(name))
      if (!endpoint) throw Error('Update service unavailable')
      asked.push(endpoint + offset)
      const bytes = servers[endpoint].subarray(offset)
      return Object.assign(Readable.from([bytes]), {
        endpoint,
        statusCode: offset ? 206 : 200,
        headers: { 'content-range': `bytes ${offset}-${data.length - 1}/${data.length}` },
      })
    }
    const file = await updates.install(info, dir, () => {}, get)
    return { asked, bytes: readFileSync(file) }
  }
  let result = await run({ a: wrong, b: data })
  assert.deepEqual(result.bytes, data)
  assert.deepEqual(result.asked, ['a0', 'b0'])
  result = await run({ a: data.subarray(0, 5), b: data })
  assert.deepEqual(result.asked, ['a0', 'b5'])
  // The good server is not blamed for the wrong beginning of another one.
  result = await run({ a: wrong.subarray(0, 5), b: data })
  assert.deepEqual(result.bytes, data)
  assert.deepEqual(result.asked, ['a0', 'b5', 'b0'])
  await assert.rejects(run({ a: wrong, b: wrong }), /checksum/)
})

test('a server that hides an update does not stop it', async (t) => {
  const https = require('node:https')
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const manifest = (version) => {
    const sha256 = 'a'.repeat(64)
    const signature = sign(null, Buffer.from([version, sha256, 5].join('\n')), privateKey).toString('base64')
    return JSON.stringify({ version, sha256, size: 5, signature })
  }
  const serve = async (body) => {
    const server = createServer((_req, res) => body && res.end(body)).listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => {
      server.closeAllConnections()
      server.close()
    })
    return { host: '127.0.0.1', port: server.address().port }
  }
  // The same request without TLS.
  const http = require('node:http')
  t.mock.method(https, 'get', (opts, done) => http.get({ ...opts, agent: globalAgent }, done))
  const [old, fresh, silent, forged] = await Promise.all([
    serve(manifest('1.0.5')),
    serve(manifest('1.0.9')),
    serve(''),
    serve(manifest('1.0.9').replace('1.0.9', '9.0.0')),
  ])
  const newest = (...list) => updates.newest(list, '1.0.5', false, publicKey, 400)
  assert.equal((await newest(old, forged, fresh)).version, '1.0.9')
  assert.equal((await newest(fresh, silent)).version, '1.0.9')
  assert.equal((await newest(forged, fresh)).version, '1.0.9')
  const before = Date.now()
  assert.equal(await newest(old, silent), null)
  assert.ok(Date.now() - before < 2000)
  await assert.rejects(newest(forged))
})
