// Reads Tenor's own pages and checks everything that leaves them. No Electron here, so the tests can run it.
const PAGE = 'https://tenor.com/'
// The picker sends media into the chat, which shows animations up to this size.
const MEDIA_LIMIT = 8 * 1024 * 1024
const PAGE_LIMIT = 6 * 1024 * 1024
const MB = 1024 * 1024

/** The search page, or the front page with its trending GIFs when there is no query. */
function searchURL(query) {
  const slug = String(query ?? '')
    .trim()
    .slice(0, 100)
    .replace(/\s+/gu, '-')
  return slug ? PAGE + 'search/' + encodeURIComponent(slug) + '-gifs' : PAGE
}

function plainHttps(link) {
  try {
    const u = new URL(link)
    return u.protocol === 'https:' && !u.port && !u.username && !u.password ? u : undefined
  } catch {}
}

function tenorPage(link) {
  return plainHttps(link)?.hostname === 'tenor.com'
}

function mediaURL(link) {
  const u = plainHttps(link)
  if (u && /^media\d*\.tenor\.com$/i.test(u.hostname) && /\.(?:gif|webp|png|mp4)$/i.test(u.pathname))
    return u.href
}

function detectMime(data) {
  if (!data || data.length < 12) return ''
  if (/^GIF8[79]a$/.test(data.toString('latin1', 0, 6))) return 'image/gif'
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP')
    return 'image/webp'
  if (data.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png'
  if (data.toString('latin1', 4, 8) === 'ftyp') return 'video/mp4'
  return ''
}

// Asking again would give the same answer.
class Refused extends Error {}

async function readBody(response, limit, received) {
  const chunks = []
  let size = 0
  for await (const part of response.body) {
    size += part.length
    if (size > limit) throw new Refused('This result is too large. Select another GIF.')
    chunks.push(part)
    received()
  }
  return Buffer.concat(chunks)
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * One GET with a second try after a connection problem. The time limit counts silence rather than the
 * whole transfer, so a slow connection that keeps delivering can finish.
 */
async function request(fetcher, url, { limit, silence = 15_000, pause = 800, ...options }) {
  for (let attempt = 0; ; attempt++) {
    const abort = new AbortController()
    let timer = setTimeout(() => abort.abort(), silence)
    const received = () => {
      clearTimeout(timer)
      timer = setTimeout(() => abort.abort(), silence)
    }
    try {
      const response = await fetcher(url, { ...options, signal: abort.signal, credentials: 'omit' })
      received()
      if (!response.ok || !response.body) {
        const busy = response.status >= 500 || response.status === 429
        throw new (busy ? Error : Refused)('Tenor answered with ' + response.status + '.')
      }
      return await readBody(response, limit, received)
    } catch (e) {
      if (attempt || e instanceof Refused) throw e
    } finally {
      clearTimeout(timer)
    }
    await wait(pause)
  }
}

async function fetchMedia(fetcher, link, options) {
  const url = mediaURL(link)
  if (!url) throw Error('Choose a GIF from Tenor.')
  const bytes = await request(fetcher, url, {
    limit: MEDIA_LIMIT,
    redirect: 'error',
    headers: { Accept: 'image/gif,image/webp,image/png,video/mp4' },
    ...options,
  })
  const mime = detectMime(bytes)
  if (!mime) throw Error('Tenor did not return a GIF. Select another result.')
  return { bytes, mime }
}

async function search(fetcher, query, options) {
  const html = await request(fetcher, searchURL(query), {
    limit: PAGE_LIMIT,
    headers: { Accept: 'text/html,application/xhtml+xml' },
    ...options,
  })
  return parsePage(html.toString('utf8'), query)
}

function clean(value, length) {
  return String(value ?? '')
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, length)
}

function decodeHtmlEntities(str) {
  return String(str ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

const pixels = (value) => (Number(value) > 0 && Number(value) < 4096 ? Math.round(Number(value)) : 0)

function sanitizeItems(rawItems, limit = 60) {
  if (!Array.isArray(rawItems)) return []
  const seen = new Set()
  const items = []
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object' || !tenorPage(raw.link)) continue
    const media = mediaURL(raw.mediaUrl)
    const preview = mediaURL(raw.previewUrl) ?? media
    // Previews are images. A video element for every tile would be much heavier.
    if (!media || !preview || /\.mp4$/i.test(preview)) continue
    const link = new URL(raw.link)
    const id = link.pathname
    if (seen.has(id)) continue
    seen.add(id)
    items.push({
      id,
      title: clean(raw.title, 120).replace(/\s+(?:GIF|Meme|Sticker)$/i, '') || 'Tenor GIF',
      previewUrl: preview,
      mediaUrl: media,
      previewSize: Math.max(0, Math.round(Number(raw.previewSize)) || 0),
      link: link.href,
      width: pixels(raw.width),
      height: pixels(raw.height),
    })
    if (items.length >= limit) break
  }
  return items
}

function sanitizeTags(rawTags, limit = 14) {
  if (!Array.isArray(rawTags)) return []
  const tags = new Map()
  for (const raw of rawTags) {
    const tag = clean(raw, 40).replace(/^#/, '')
    if (tag && !tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), tag)
  }
  return [...tags.values()].slice(0, limit)
}

// The first format in the list that is small enough, or the smallest of them.
function pickFormat(formats, choices) {
  const found = choices
    .map(([name, budget]) => ({ ...formats?.[name], budget }))
    .filter((f) => mediaURL(f.url) && !(f.size > MEDIA_LIMIT))
  return (
    found.find((f) => f.size > 0 && f.size <= f.budget) ??
    found.sort((a, b) => (a.size || Infinity) - (b.size || Infinity))[0]
  )
}

function describe(raw) {
  const formats = raw?.media_formats
  const sticker = Array.isArray(raw?.flags) && raw.flags.includes('sticker')
  // An MP4 of the same GIF is about ten times smaller. Only a GIF keeps a sticker's transparency.
  const media = sticker
    ? pickFormat(formats, [
        ['gif_transparent', 3 * MB],
        ['tinygif_transparent', 3 * MB],
        ['gif', 3 * MB],
        ['tinygif', 3 * MB],
      ])
    : pickFormat(formats, [
        ['mp4', 4 * MB],
        ['tinymp4', 4 * MB],
        ['gif', 3 * MB],
        ['mediumgif', 3 * MB],
        ['tinygif', 4 * MB],
      ])
  const preview = pickFormat(formats, [
    ...(sticker
      ? [
          ['tinywebp_transparent', 0.6 * MB],
          ['tinygif_transparent', 0.6 * MB],
        ]
      : []),
    ['tinywebp', 0.6 * MB],
    ['tinygif', 0.6 * MB],
    ['webp', 0.6 * MB],
  ])
  return {
    link: raw?.itemurl,
    title: raw?.title || raw?.h1_title || raw?.content_description,
    mediaUrl: media?.url,
    previewUrl: preview?.url,
    previewSize: preview?.size,
    width: media?.dims?.[0],
    height: media?.dims?.[1],
  }
}

// Tenor renders a page from this block of JSON, with every format of each GIF and its size.
function parseStore(html, query) {
  const found = /<script\b[^>]*\bid=["']store-cache["'][^>]*>([\s\S]*?)<\/script>/i.exec(html)
  if (!found) return
  let store
  try {
    store = JSON.parse(found[1])
  } catch {
    return
  }
  const searches = Object.values(store?.universal?.search ?? {})
  const results = [...searches, store?.gifs?.featured].flatMap((list) =>
    Array.isArray(list?.results) ? list.results : [],
  )
  // Leave out still pictures, unless there is hardly anything else.
  const moving = results.filter((item) => !(Array.isArray(item?.flags) && item.flags.includes('static')))
  const items = sanitizeItems((moving.length >= 6 ? moving : results).map(describe))
  const related = Object.values(store?.searchSuggestions ?? {}).flatMap((s) =>
    Array.isArray(s?.results) ? s.results : [],
  )
  const trending = Array.isArray(store?.tags?.trending?.tags)
    ? store.tags.trending.tags.map((tag) => tag?.searchterm)
    : []
  // Searches outside English come without related terms. Use what their results have in common.
  const counts = new Map()
  for (const item of moving)
    for (const tag of Array.isArray(item?.tags) ? item.tags : [])
      if (typeof tag === 'string') counts.set(tag.toLowerCase(), (counts.get(tag.toLowerCase()) ?? 0) + 1)
  const common = [...counts]
    .filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1])
    .map(([tag]) => tag)
  const own = clean(query, 100).toLowerCase()
  const tags = (own ? [...related, ...common] : [...trending, ...related]).filter(
    (tag) => typeof tag === 'string' && tag.toLowerCase() !== own,
  )
  return { items, tags: sanitizeTags(tags) }
}

// The visible part of the same page, in case the JSON block changes.
function parseMarkup(html) {
  const rawItems = []
  for (const [, link, inner] of html.matchAll(
    /<a\b[^>]*\bhref=["']([^"']*\/view\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const image = /<img\b[^>]*>/i.exec(inner)?.[0]
    if (!image) continue
    const attribute = (name) =>
      decodeHtmlEntities(new RegExp('\\b' + name + '=["\']([^"\']*)["\']', 'i').exec(image)?.[1])
    try {
      rawItems.push({
        link: new URL(decodeHtmlEntities(link), PAGE).href,
        mediaUrl: attribute('src'),
        previewUrl: attribute('src'),
        title: attribute('alt'),
        width: attribute('width'),
        height: attribute('height'),
      })
    } catch {}
  }
  const tags = [...html.matchAll(/class=["'][^"']*RelatedTag[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)].map(
    ([, tag]) => decodeHtmlEntities(tag.replace(/<[^>]+>/g, '')),
  )
  return { items: sanitizeItems(rawItems), tags: sanitizeTags(tags) }
}

function parsePage(html, query = '') {
  if (typeof html !== 'string' || !html) return { items: [], tags: [] }
  const store = parseStore(html, query)
  return store?.items.length ? store : parseMarkup(html)
}

module.exports = { searchURL, tenorPage, mediaURL, detectMime, fetchMedia, search, parsePage }
