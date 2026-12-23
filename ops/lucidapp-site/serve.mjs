// Static server for lucidapp.ir, without dependencies. It runs as lucid-site.service on the website host.
//
// Production: PORT=8080 HOST=0.0.0.0 SITE_CACHE=1 node serve.mjs (behind ArvanCloud)
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const port = Number(process.env.PORT) || 4321
const host = process.env.HOST || '127.0.0.1'
const cache = process.env.SITE_CACHE === '1'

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

function cacheFor(ext) {
  if (!cache) return 'no-store'
  return ext === '.html' || ext === '.json' ? 'no-cache' : 'public, max-age=3600'
}

const server = createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD', ...headers })
      return res.end()
    }
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (path === '/app' || path.startsWith('/app/')) {
      const worker = path === '/app/sw.js'
      res.writeHead(worker ? 200 : 410, {
        'Content-Type': types[worker ? '.js' : '.html'],
        'Cache-Control': 'no-store',
        ...headers,
      })
      return res.end(req.method === 'HEAD' ? undefined : worker ? retiredWorker : retiredPage)
    }
    if (path.endsWith('/')) path += 'index.html'
    const file = normalize(join(root, path))
    const first = path.split('/').filter(Boolean)[0]
    if (!file.startsWith(root) || file.slice(root.length - 1).includes(sep + '.') || hidden.has(first))
      throw Object.assign(new Error(), { code: 'ENOENT' })
    const info = await stat(file)
    if (!info.isFile()) throw Object.assign(new Error(), { code: 'ENOENT' })
    const ext = extname(file).toLowerCase()
    res.writeHead(200, {
      'Content-Type': types[ext] || 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': cacheFor(ext),
      'Last-Modified': info.mtime.toUTCString(),
      ...headers,
    })
    res.end(req.method === 'HEAD' ? undefined : await readFile(file))
  } catch (error) {
    const missing = error.code === 'ENOENT' || error instanceof URIError
    res.writeHead(missing ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8', ...headers })
    res.end(missing ? 'Not found' : 'Server error')
  }
})

server.on('clientError', (_error, socket) => socket.destroy())
server.listen(port, host, () => {
  console.log(`Lucid site on http://${host}:${port}${cache ? ' (cache headers on)' : ''}`)
})
