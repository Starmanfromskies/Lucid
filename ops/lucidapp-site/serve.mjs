// Static server for lucidapp.ir, without dependencies. It runs as lucid-site.service on the website host.
//
// Production: PORT=8080 HOST=0.0.0.0 SITE_CACHE=1 node serve.mjs (behind ArvanCloud)
import { X509Certificate } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { createServer } from 'node:http'
import { request } from 'node:https'
import { BlockList, isIP } from 'node:net'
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
const hidden = new Set(['serve.mjs', 'tools', 'README.md', 'core.crt'])
// One page for all of them. It makes accounts, sets forgotten passwords and says where to sign in.
const accountPage = new Set(['/signup', '/login', '/forgot', '/email'])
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

// Accounts. Browsers cannot reach the core themselves, because its certificate is its own. So these
// requests go through here. The first mails a code to the address. The others have that code, the username,
// the email address and a proof made from the password in the browser.
// The password never arrives, and nothing of the request is written down.
const core = {
  host: process.env.CORE_HOST || '127.0.0.1',
  port: Number(process.env.CORE_PORT) || 18443,
  // A copy of desktop/server.crt.
  cert: process.env.CORE_CERT || join(root, 'core.crt'),
}
// What the page can ask, and the action of the core for it.
const requests = {
  '/api/email-code': 'emailCode',
  '/api/register': 'register',
  '/api/email': 'emailSet',
  '/api/reset-code': 'resetAccounts',
  '/api/reset': 'passwordReset',
}
const origins = new Set((process.env.ORIGINS || 'https://lucidapp.ir,https://www.lucidapp.ir').split(','))
const MAX_BODY = 1024
const HOUR = 3600000
// Mobile carriers in Iran put many people behind one address. The core adds its own limit for all of
// them together, because for the core every account from here comes from one address.
const MAX_TRIES = Number(process.env.MAX_TRIES) || 40
const MAX_ACCOUNTS = Number(process.env.MAX_ACCOUNTS) || 10
const MAX_MAILS = Number(process.env.MAX_MAILS) || 15
const MAX_WAITING = 20
let waiting = 0

// https://www.arvancloud.ir/fa/ips.txt, January 1, 2027. Anyone can send the header with the visitor
// address, so it counts only when the request comes from the CDN.
const cdn = new BlockList()
for (const range of (
  process.env.CDN_RANGES ||
  '185.143.232.0/22,188.229.116.16/30,94.101.182.0/27,2.144.3.128/28,37.32.16.0/27,37.32.17.0/27,' +
    '37.32.18.0/27,37.32.19.0/27,185.215.232.0/22,178.131.120.48/28,94.101.183.0/28,78.157.36.112/28,' +
    '95.38.61.80/28,193.24.119.0/29'
).split(',')) {
  const [net, bits] = range.split('/')
  cdn.addSubnet(net, Number(bits))
}
function visitorOf(req) {
  const peer = (req.socket.remoteAddress || '').replace(/^::ffff:/, '')
  const named = req.headers['ar-real-ip']
  const address = isIP(peer) === 4 && cdn.check(peer) && isIP(named) ? named : peer
  // One IPv6 connection owns a whole /64.
  return isIP(address) === 6 ? address.split(':').slice(0, 4).join(':') : address
}

const counts = new Map()
/** False when this visitor has used up the hour. */
function take(kind, visitor, most) {
  const now = Date.now()
  if (counts.size > 20000) for (const [key, one] of counts) if (one.until <= now) counts.delete(key)
  if (counts.size > 40000) return false
  const key = kind + ' ' + visitor
  let one = counts.get(key)
  if (!one || one.until <= now) counts.set(key, (one = { used: 0, until: now + HOUR }))
  return ++one.used <= most
}

async function bodyOf(req) {
  if (Number(req.headers['content-length']) > MAX_BODY) return null
  let text = ''
  req.setEncoding('utf8')
  for await (const part of req) if ((text += part).length > MAX_BODY) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

async function askCore(action, body) {
  const ca = await readFile(core.cert)
  const pin = new X509Certificate(ca).fingerprint256
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body)
    const req = request(
      {
        host: core.host,
        port: core.port,
        path: '/api/' + action,
        method: 'POST',
        ca,
        agent: false,
        // The address here is not the one in the certificate, so the certificate itself is compared.
        checkServerIdentity: (_host, { fingerprint256 }) =>
          fingerprint256 === pin ? undefined : Error('This is not the core.'),
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
        },
        timeout: 20000,
      },
      async (res) => {
        let text = ''
        res.setEncoding('utf8')
        try {
          for await (const part of res) if ((text += part).length > 65536) throw Error('Too long.')
          resolve({ status: res.statusCode, body: JSON.parse(text) })
        } catch (error) {
          reject(error)
        }
      },
    )
    req.on('timeout', () => req.destroy(Error('The core did not answer.')))
    req.on('error', reject)
    req.end(data)
  })
}

const isUsername = (value) => typeof value === 'string' && /^[a-zA-Z0-9._-]{2,32}$/.test(value)
const isAddress = (value) =>
  typeof value === 'string' &&
  value.length <= 254 &&
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.)+[A-Za-z0-9-]{2,63}$/.test(value)

async function account(req, res, action) {
  const mail = action === 'emailCode'
  const register = action === 'register'
  const find = action === 'resetAccounts'
  const answer = (status, error, more) => {
    res.writeHead(status, {
      'Content-Type': types['.json'],
      'Cache-Control': 'no-store',
      // The rest of a body that was too long is not read.
      ...(req.complete ? {} : { Connection: 'close' }),
      ...headers,
    })
    res.end(JSON.stringify(error ? { error } : { ok: true, ...more }))
  }
  if (!origins.has(req.headers.origin)) return answer(403, 'origin')
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return answer(415, 'invalid')
  const visitor = visitorOf(req)
  if (!take(mail ? 'mail' : 'try', visitor, mail ? MAX_MAILS : MAX_TRIES)) return answer(429, 'limit')
  if (waiting >= MAX_WAITING) return answer(503, 'down')
  waiting++
  // A visitor that sends nothing would keep the place.
  const late = setTimeout(() => req.destroy(), 10000)
  try {
    const { username, email, lang, emailCode, proof, purpose } = (await bodyOf(req)) ?? {}
    clearTimeout(late)
    if (
      // For a forgotten password the code comes first, and then the core knows the username.
      (!find && !(mail && purpose === 'reset') && !isUsername(username)) ||
      !isAddress(email) ||
      (mail && ![undefined, 'reset', 'email'].includes(purpose)) ||
      ((mail ? purpose === 'email' : !find) &&
        (typeof proof !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(proof))) ||
      (!mail && (typeof emailCode !== 'string' || !/^\d{6}$/.test(emailCode)))
    )
      return answer(400, 'invalid')
    const made = counts.get('made ' + visitor)
    if (register && made && made.until > Date.now() && made.used >= MAX_ACCOUNTS) return answer(429, 'limit')
    const { status, body } = await askCore(action, {
      ...(isUsername(username) && { username }),
      email,
      lang: lang === 'en' ? 'en' : 'fa',
      ...(mail ? { purpose, ...(purpose === 'email' && { proof }) } : { emailCode, ...(!find && { proof }) }),
      ...(register && { handoff: true }),
    })
    if (status !== 200) {
      const problem = {
        400: 'invalid',
        401: 'password',
        403: 'code',
        409: 'taken',
        428: 'old',
        429: mail ? 'wait' : 'limit',
      }[status]
      return answer(problem ? status : 502, problem ?? (mail ? 'mail' : 'down'))
    }
    if (find) return answer(200, '', { usernames: body.usernames.filter(isUsername) })
    if (!register) return answer(200)
    take('made', visitor, MAX_ACCOUNTS)
    // The page opens the app with this code. It works once and for 15 minutes.
    answer(200, '', /^[\w-]{20,100}$/.test(body.code) ? { code: body.code } : {})
  } catch (error) {
    if (res.headersSent) return
    console.error('Account: ' + (error.code || error.message))
    if (!res.destroyed) answer(502, 'down')
  } finally {
    clearTimeout(late)
    waiting--
  }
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
    if (req.method === 'POST' && Object.hasOwn(requests, req.url))
      return await account(req, res, requests[req.url])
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
    if (accountPage.has(path)) path = '/signup.html'
    else if (path.endsWith('/')) path += 'index.html'
    const file = normalize(join(root, path))
    const first = file.slice(root.length).split(sep).filter(Boolean)[0]
    if (!file.startsWith(root) || file.slice(root.length - 1).includes(sep + '.') || hidden.has(first))
      throw Object.assign(new Error(), { code: 'ENOENT' })
    const info = await stat(file)
    if (!info.isFile()) throw Object.assign(new Error(), { code: 'ENOENT' })
    const ext = extname(file).toLowerCase()
    const page = path === '/index.html' || path === '/signup.html'
    const english = page && address.searchParams.get('lang') === 'en'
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
