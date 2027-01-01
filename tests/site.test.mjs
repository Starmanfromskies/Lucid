import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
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

  // Search engines read the same questions and answers that visitors see.
  const data = JSON.parse(/id="structured-data">([\s\S]*?)<\/script>/.exec(html)[1])
  const plain = (key) =>
    new RegExp(`<p[^>]*data-i18n="${key}">([\\s\\S]*?)</p>`)
      .exec(html)[1]
      .replace(/<[^>]+>/g, '')
      .replaceAll('&amp;', '&')
      .replace(/\s+/g, ' ')
      .trim()
  for (const [i, entry] of data['@graph'].find((part) => part['@type'] === 'FAQPage').mainEntity.entries()) {
    assert.equal(entry.name, plain('q' + (i + 1)))
    assert.equal(entry.acceptedAnswer.text, plain('a' + (i + 1)))
  }
  for (const name of ['og.png', 'icon-180.png'])
    assert.equal(readFileSync(site('assets/' + name)).toString('latin1', 1, 4), 'PNG', name)
})

test('the website server serves the page and retires the web version', { timeout: 30000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), '.lucid-site-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  cpSync(site(''), dir, { recursive: true })
  writeFileSync(join(dir, '.hidden'), 'x')
  const updates = mkdtempSync(join(tmpdir(), '.lucid-updates-'))
  t.after(() => rmSync(updates, { recursive: true, force: true }))
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address()
  probe.close()
  await once(probe, 'close')
  const child = spawn(process.execPath, [join(dir, 'serve.mjs')], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      SITE_CACHE: '1',
      DOWNLOADS: updates,
      MAX_DOWNLOADS: '2',
      STALL_MS: '700',
    },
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
  const persian = await page.text()
  assert.match(persian, /id="dl-windows"/)
  assert.match(persian, /<link rel="canonical" href="https:\/\/lucidapp\.ir\/" /)
  const englishPage = await get('/?lang=en')
  const english = await englishPage.text()
  assert.equal(Number(englishPage.headers.get('content-length')), Buffer.byteLength(english))
  assert.match(english, /<title [^>]*>Lucid \| /)
  assert.match(english, /<link rel="canonical" href="https:\/\/lucidapp\.ir\/\?lang=en" /)
  assert.match((await get('/sitemap.xml')).headers.get('content-type'), /^application\/xml/)
  assert.match(await (await get('/robots.txt')).text(), /^Sitemap: https:\/\/lucidapp\.ir\/sitemap\.xml$/m)
  assert.equal((await get('/assets/site.js')).headers.get('cache-control'), 'public, max-age=3600')
  for (const path of [
    '/serve.mjs',
    '/api/state',
    '/ws',
    '/health',
    '/routes',
    '/..%2Fserve.mjs',
    '/assets/..%2fserve.mjs',
    '/.hidden',
  ])
    assert.equal((await get(path)).status, 404, path)
  assert.equal((await get('/api/login', { method: 'POST', body: '{}' })).status, 405)

  for (const path of ['/app', '/app/', '/app/index.html', '/app/version.json']) {
    const gone = await get(path)
    assert.equal(gone.status, 410, path)
    assert.equal(gone.headers.get('cache-control'), 'no-store')
    assert.match(await gone.text(), /lucid\.web\.session/)
  }
  // Without an installer on this host the button leads to GitHub.
  const manual = { redirect: 'manual' }
  assert.match((await get('/download/windows', manual)).headers.get('location'), /^https:\/\/github\.com\//)
  assert.equal((await get('/download/latest.json')).status, 404)
  writeFileSync(join(updates, 'Driftcall-Full-1.2.3.exe'), '0123456789')
  writeFileSync(join(updates, 'secret.exe'), 'x')
  writeFileSync(join(updates, 'latest.json'), '{"version":"1.2.3"}')
  const url = '/download/Lucid-Setup-1.2.3.exe'
  assert.deepEqual(await (await get('/download/latest.json')).json(), {
    version: '1.2.3',
    name: 'Lucid-Setup-1.2.3.exe',
    size: 10,
    url,
  })
  assert.equal((await get('/download/windows', manual)).headers.get('location'), url)
  const whole = await get(url)
  assert.equal(whole.status, 200)
  assert.equal(whole.headers.get('content-length'), '10')
  assert.match(whole.headers.get('content-disposition'), /Lucid-Setup-1\.2\.3\.exe/)
  assert.equal(await whole.text(), '0123456789')
  const varied = await get(url + '?copy=1', manual)
  assert.equal(varied.status, 301)
  assert.equal(varied.headers.get('location'), url)
  assert.equal((await get('/download//evil.example/x?a=1', manual)).headers.get('location')[1], 'd')
  const part = (range, extra) => get(url, { headers: { range, ...extra } })
  const middle = await part('bytes=2-4')
  assert.equal(middle.status, 206)
  assert.equal(middle.headers.get('content-range'), 'bytes 2-4/10')
  assert.equal(await middle.text(), '234')
  assert.equal(await (await part('bytes=7-')).text(), '789')
  assert.equal(await (await part('bytes=-2')).text(), '89')
  assert.equal((await part('bytes=10-')).status, 416)
  assert.equal((await part('bytes=5-', { 'if-range': '"other"' })).status, 200)
  assert.equal((await get(url, { method: 'HEAD' })).headers.get('accept-ranges'), 'bytes')
  for (const path of [
    'secret.exe',
    'latest',
    'Lucid-Setup-9.9.9.exe',
    '..%2Flatest.json',
    'Driftcall-Full-1.2.3.exe',
  ])
    assert.equal((await get('/download/' + path)).status, 404, path)

  // Linux has its own version and both packages.
  writeFileSync(join(updates, 'linux-latest.json'), '{"version":"1.2.0"}')
  assert.equal((await (await get('/download/latest.json')).json()).linux, undefined)
  for (const name of ['Lucid-1.2.0-linux-amd64.deb', 'Lucid-1.2.0-linux-x86_64.AppImage'])
    writeFileSync(join(updates, name), name)
  const both = await (await get('/download/latest.json')).json()
  assert.equal(both.version, '1.2.3')
  assert.equal(both.linux.version, '1.2.0')
  for (const { name, size, url: address } of Object.values(both.linux.files)) {
    const body = await (await get(address)).text()
    assert.equal(body, name)
    assert.equal(size, name.length)
  }
  assert.equal((await get('/download/linux-latest.json')).status, 404)

  // Visitors who stop reading take the free places for a moment only.
  writeFileSync(join(updates, 'Driftcall-Full-2.0.0.exe'), Buffer.alloc(40e6))
  const idle = [1, 2].map(() => {
    const visitor = connect(port, '127.0.0.1', () => {
      visitor.write('GET /download/Lucid-Setup-2.0.0.exe HTTP/1.1\r\nHost: x\r\n\r\n')
      visitor.pause()
    })
    visitor.on('error', () => {})
    return visitor
  })
  await new Promise((resolve) => setTimeout(resolve, 300))
  const full = await get(url)
  assert.equal(full.status, 503)
  assert.equal(full.headers.get('retry-after'), '30')
  assert.equal((await get('/')).status, 200)
  await new Promise((resolve) => setTimeout(resolve, 1500))
  assert.equal(await (await get(url)).text(), '0123456789')
  for (const visitor of idle) visitor.destroy()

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
