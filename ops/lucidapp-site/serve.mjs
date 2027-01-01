// Static server for lucidapp.ir, without dependencies. It runs as lucid-site.service on the website host.
//
// Production: PORT=8080 HOST=0.0.0.0 SITE_CACHE=1 node serve.mjs (behind ArvanCloud)
import { createReadStream } from 'node:fs'
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const port = Number(process.env.PORT) || 4321
const host = process.env.HOST || '127.0.0.1'
const cache = process.env.SITE_CACHE === '1'
// The update folder of the core on the same host. Every release leaves its full installer here,
// so people can download Lucid while GitHub is out of reach.
const downloads = process.env.DOWNLOADS || '/opt/driftcall/updates'
const github = 'https://github.com/Starmanfromskies/Lucid/releases/latest'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
}
const hidden = new Set(['serve.mjs', 'tools', 'README.md'])
const headers = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self' https://api.github.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
}

// The web version lived under /app until Lucid 1.0.49. Browsers that installed it still ask for these
// addresses. The worker removes itself and its cache, and the page also drops the saved session.
const retiredWorker = `self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith('lucid-web-')) await caches.delete(key)
      await self.registration.unregister()
      for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url)
    })(),
  )
})
`
const retiredPage = `<!doctype html>
<html lang="fa" dir="rtl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>Lucid</title>
    <link rel="icon" href="/assets/mark.svg" type="image/svg+xml" />
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #101114; color: #e9eaee; font: 16px/1.9 Vazirmatn, system-ui, sans-serif; }
      main { max-width: 440px; padding: 24px; }
      h1 { margin: 0 0 8px; font-size: 22px; }
      p { margin: 0 0 16px; color: #b3b6bf; }
      a { color: #b5f369; }
    </style>
  </head>
  <body>
    <main>
      <h1>نسخهٔ وب لوسید جمع شده</h1>
      <p>لوسید برنامهٔ دسکتاپ ویندوز و لینوکسه. حساب و پیام‌هات سر جاشونن و با همون حساب توی برنامه وارد می‌شی.</p>
      <p lang="en" dir="ltr">Lucid for the web has been retired. Use the Windows or Linux app with the same account.</p>
      <a href="/#download">دانلود لوسید · Download Lucid</a>
    </main>
    <script>
      try { localStorage.removeItem('lucid.web.session') } catch {}
      navigator.serviceWorker?.getRegistrations().then((all) => all.forEach((one) => one.unregister()))
      window.caches?.keys().then((all) => all.forEach((key) => key.startsWith('lucid-web-') && caches.delete(key)))
    </script>
  </body>
</html>
`

const fullInstaller = (version) => join(downloads, `Driftcall-Full-${version}.exe`)

/** The published Windows version, if its full installer is on this host. */
async function latestDownload() {
  try {
    const { version } = JSON.parse(await readFile(join(downloads, 'latest.json'), 'utf8'))
    if (!/^\d+\.\d+\.\d+$/.test(version)) return null
    const info = await stat(fullInstaller(version))
    const name = `Lucid-Setup-${version}.exe`
    return info.isFile() && info.size ? { version, name, size: info.size, url: '/download/' + name } : null
  } catch {
    return null
  }
}

const linuxFormats = { deb: 'amd64.deb', appimage: 'x86_64.AppImage' }
const linuxName = (version, format) => `Lucid-${version}-linux-${linuxFormats[format]}`

/** The published Linux packages on this host. Linux can be at another version than Windows. */
async function latestLinux() {
  try {
    const { version } = JSON.parse(await readFile(join(downloads, 'linux-latest.json'), 'utf8'))
    if (!/^\d+\.\d+\.\d+$/.test(version)) return null
    const files = {}
    for (const format of Object.keys(linuxFormats)) {
      const name = linuxName(version, format)
      const { size } = await stat(join(downloads, name))
      files[format] = { name, size, url: '/download/' + name }
    }
    return { version, files }
  } catch {
    return null
  }
}

/** The first and last byte to send, null for the whole file, or false when nothing matches. */
function rangeOf(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header || '')
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  return start <= end && start < size ? { start, end } : false
}

// A visitor that stops reading still holds a connection and its buffers, and this service may use
// only 192 MB. The CDN answers most downloads itself.
const MAX_DOWNLOADS = Number(process.env.MAX_DOWNLOADS || 300)
const STALL_MS = Number(process.env.STALL_MS || 30000)
let downloadsOpen = 0

async function serveDownload(req, res, name) {
  const head = req.method === 'HEAD'
  if (name === 'latest.json' || name === 'windows') {
    const latest = await latestDownload()
    if (name === 'windows') {
      res.writeHead(302, { Location: latest?.url ?? github, 'Cache-Control': 'no-store', ...headers })
      return res.end()
    }
    const linux = await latestLinux()
    const found = latest || linux
    const body = JSON.stringify(found ? { ...latest, ...(linux && { linux }) } : { error: 'Not available' })
    res.writeHead(found ? 200 : 404, {
      'Content-Type': types['.json'],
      'Cache-Control': 'no-cache',
      ...headers,
    })
    return res.end(head ? undefined : body)
  }
  const windows = /^Lucid-Setup-(\d+\.\d+\.\d+)\.exe$/.exec(name)?.[1]
  const linux = /^Lucid-(\d+\.\d+\.\d+)-linux-(?:amd64\.deb|x86_64\.AppImage)$/.exec(name)?.[1]
  const version = windows ?? linux
  if (!version) throw Object.assign(new Error(), { code: 'ENOENT' })
  const file = windows ? fullInstaller(version) : join(downloads, name)
  const info = await stat(file)
  const etag = `"${version}-${info.size}"`
  // A resumed download continues only the same file.
  const same = !req.headers['if-range'] || req.headers['if-range'] === etag
  const range = head || !same ? null : rangeOf(req.headers.range, info.size)
  const common = {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${name}"`,
    'Accept-Ranges': 'bytes',
    ETag: etag,
    // A version never changes its bytes, so the CDN may keep it.
    'Cache-Control': cache ? 'public, max-age=31536000, immutable' : 'no-store',
    ...headers,
  }
  if (range === false) {
    res.writeHead(416, { ...headers, 'Content-Range': `bytes */${info.size}` })
    return res.end()
  }
  if (res.destroyed) return
  if (!head) {
    if (downloadsOpen >= MAX_DOWNLOADS) {
      res.writeHead(503, { ...headers, 'Retry-After': '30', 'Cache-Control': 'no-store' })
      return res.end('Too many downloads right now. Try again in a minute.')
    }
    downloadsOpen++
    res.once('close', () => downloadsOpen--)
    res.setTimeout(STALL_MS, () => res.destroy())
  }
  const { start, end } = range ?? { start: 0, end: info.size - 1 }
  res.writeHead(range ? 206 : 200, {
    ...common,
    'Content-Length': end - start + 1,
    ...(range ? { 'Content-Range': `bytes ${start}-${end}/${info.size}` } : {}),
  })
  if (head) return res.end()
  // The visitor may stop at any time. Nothing else can be sent then.
  await pipeline(createReadStream(file, { start, end }), res).catch(() => res.destroy())
}

function cacheFor(ext) {
  if (!cache) return 'no-store'
  return ext === '.html' || ext === '.json' ? 'no-cache' : 'public, max-age=3600'
}

/** The English title, description and share texts for ?lang=en. Apps that show a shared link run no script. */
function englishHead(html) {
  const end = html.indexOf('</head>')
  const head = html
    .slice(0, end)
    .replace(/<title data-en="([^"]*)">([^<]*)<\/title>/, '<title data-fa="$2" data-en="$1">$1</title>')
    .replace(/(content|href)="([^"]*)" data-en="([^"]*)"/g, '$1="$3" data-fa="$2" data-en="$3"')
  return head + html.slice(end)
}

const server = createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD', ...headers })
      return res.end()
    }
    const address = new URL(req.url, 'http://x')
    let path = decodeURIComponent(address.pathname)
    if (path === '/app' || path.startsWith('/app/')) {
      const worker = path === '/app/sw.js'
      res.writeHead(worker ? 200 : 410, {
        'Content-Type': types[worker ? '.js' : '.html'],
        'Cache-Control': 'no-store',
        ...headers,
      })
      return res.end(req.method === 'HEAD' ? undefined : worker ? retiredWorker : retiredPage)
    }
    // The CDN keeps one copy for every different query, and each would fetch the whole file here.
    if (path.startsWith('/download/') && req.url.includes('?')) {
      res.writeHead(301, { Location: encodeURI(path), 'Cache-Control': cacheFor('.html'), ...headers })
      return res.end()
    }
    if (path.startsWith('/download/')) return await serveDownload(req, res, path.slice(10))
    if (path.endsWith('/')) path += 'index.html'
    const file = normalize(join(root, path))
    const first = file.slice(root.length).split(sep).filter(Boolean)[0]
    if (!file.startsWith(root) || file.slice(root.length - 1).includes(sep + '.') || hidden.has(first))
      throw Object.assign(new Error(), { code: 'ENOENT' })
    const info = await stat(file)
    if (!info.isFile()) throw Object.assign(new Error(), { code: 'ENOENT' })
    const ext = extname(file).toLowerCase()
    const english = path === '/index.html' && address.searchParams.get('lang') === 'en'
    const body = english ? Buffer.from(englishHead(await readFile(file, 'utf8'))) : null
    res.writeHead(200, {
      'Content-Type': types[ext] || 'application/octet-stream',
      'Content-Length': body ? body.length : info.size,
      'Cache-Control': cacheFor(ext),
      'Last-Modified': info.mtime.toUTCString(),
      ...headers,
    })
    res.end(req.method === 'HEAD' ? undefined : (body ?? (await readFile(file))))
  } catch (error) {
    if (res.headersSent) return res.destroy()
    const missing = error.code === 'ENOENT' || error instanceof URIError
    res.writeHead(missing ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8', ...headers })
    res.end(missing ? 'Not found' : 'Server error')
  }
})

server.maxConnections = 2000
server.on('clientError', (_error, socket) => socket.destroy())
server.listen(port, host, () => {
  console.log(`Lucid site on http://${host}:${port}${cache ? ' (cache headers on)' : ''}`)
})
