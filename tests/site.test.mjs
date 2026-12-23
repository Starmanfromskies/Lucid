import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { builtinSounds, builtinSoundUrl } from '../src/soundLibrary.ts'

const site = (name) => fileURLToPath(new URL('../ops/lucidapp-site/' + name, import.meta.url))

// The website host accepts a new file only while it contains the first two texts checked here.
test('lucidapp.ir offers the desktop downloads and no web app', () => {
  const html = readFileSync(site('index.html'), 'utf8')
  const script = readFileSync(site('assets/site.js'), 'utf8')
  assert.ok(html.includes('data-i18n='), 'index.html must keep data-i18n attributes')
  assert.ok(script.includes('Starmanfromskies/Lucid'), 'site.js must keep the repository name')
  for (const text of [html, script]) assert.doesNotMatch(text, /\/app\b|\bPWA\b|web ?app|وب‌اپ/i)
  for (const id of ['dl-windows', 'dl-linux', 'hero-cta', 'platform-note'])
    assert.ok(html.includes(`id="${id}"`), id)

  // Every translated part of the page has an English text.
  const used = new Set([...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]))
  const english = script.slice(script.indexOf('const en = {'), script.indexOf('const ROTATOR'))
  const known = new Set([...english.matchAll(/^    '?([\w.]+)'?:/gm)].map((m) => m[1]))
  for (const key of used) assert.ok(known.has(key), 'No English text for ' + key)
  execFileSync(process.execPath, ['--check', site('assets/site.js')], { stdio: 'pipe' })
})

test('the website server serves the page and retires the web version', { timeout: 30000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), '.lucid-site-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  cpSync(site(''), dir, { recursive: true })
  writeFileSync(join(dir, '.hidden'), 'x')
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address()
  probe.close()
  await once(probe, 'close')
  const child = spawn(process.execPath, [join(dir, 'serve.mjs')], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', SITE_CACHE: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(async () => {
    child.kill()
    if (child.exitCode === null && child.signalCode === null) await once(child, 'exit')
  })
  await once(child.stdout, 'data')
  const get = (path, options) => fetch('http://127.0.0.1:' + port + path, options)

  const page = await get('/')
  assert.equal(page.status, 200)
  assert.match(await page.text(), /id="dl-windows"/)
  assert.equal((await get('/assets/site.js')).headers.get('cache-control'), 'public, max-age=3600')
  for (const path of ['/serve.mjs', '/api/state', '/ws', '/health', '/routes', '/..%2Fserve.mjs', '/.hidden'])
    assert.equal((await get(path)).status, 404, path)
  assert.equal((await get('/api/login', { method: 'POST', body: '{}' })).status, 405)

  for (const path of ['/app', '/app/', '/app/index.html', '/app/version.json']) {
    const gone = await get(path)
    assert.equal(gone.status, 410, path)
    assert.equal(gone.headers.get('cache-control'), 'no-store')
    assert.match(await gone.text(), /lucid\.web\.session/)
  }
  // An installed copy updates its worker from here. It must be valid script that removes itself.
  const worker = await get('/app/sw.js')
  assert.equal(worker.status, 200)
  assert.match(worker.headers.get('content-type'), /javascript/)
  const source = await worker.text()
  assert.doesNotThrow(() => new Function('self', 'caches', source))
  assert.match(source, /registration\.unregister\(\)/)
})

test('built-in sounds load relative to the page, also from the installed app', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const sample = builtinSounds[0]
  assert.ok(sample?.file)
  try {
    for (const base of ['http://127.0.0.1:5173/', 'file:///C:/Lucid/dist/']) {
      globalThis.document = { baseURI: base + 'index.html' }
      assert.equal(builtinSoundUrl(sample), base + 'sounds/' + sample.file)
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else delete globalThis.document
  }
})
