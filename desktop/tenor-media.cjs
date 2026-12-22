function searchURL(query) {
  const slug = String(query ?? '')
    .trim()
    .replace(/\s+/gu, '-') || 'reactions'
  return 'https://tenor.com/search/' + encodeURIComponent(slug) + '-gifs'
}

function tenorPage(link) {
  try {
    const u = new URL(link)
    return u.origin === 'https://tenor.com' && !u.username && !u.password
  } catch {
    return false
  }
}

function gifURL(link) {
  try {
    const u = new URL(link)
    if (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      /^media\d*\.tenor\.com$/i.test(u.hostname) &&
      /\.gif$/i.test(u.pathname)
    )
      return u.href
  } catch {}
}

function previewMediaURL(link) {
  try {
    const u = new URL(link)
    if (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      /^media\d*\.tenor\.com$/i.test(u.hostname) &&
      /\.(?:gif|webp|png)$/i.test(u.pathname)
    )
      return u.href
  } catch {}
}

function detectImageMime(data) {
  if (!data || data.length < 12) return ''
  if (/^GIF8[79]a$/.test(data.toString('ascii', 0, 6))) return 'image/gif'
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47 &&
    data[4] === 0x0d &&
    data[5] === 0x0a &&
    data[6] === 0x1a &&
    data[7] === 0x0a
  )
    return 'image/png'
  return ''
}

async function selectedGif(fetcher, link, signal) {
  const url = gifURL(link)
  if (!url) throw Error('Choose a GIF from Tenor.')
  const r = await fetcher(url, {
    signal,
    credentials: 'omit',
    redirect: 'error',
    headers: { Accept: 'image/gif' },
  })
  if (!r.ok || !r.body) throw Error('Could not load this GIF. Select another result or retry.')
  const chunks = []
  let size = 0
  for await (const part of r.body) {
    size += part.length
    if (size > 8 * 1024 * 1024)
      throw Error('This result exceeds the 8 MiB inline preview size. Select another GIF.')
    chunks.push(part)
  }
  const data = Buffer.concat(chunks)
  if (!/^GIF8[79]a$/.test(data.toString('ascii', 0, 6)))
    throw Error('Tenor did not return a GIF. Select another result.')
  return data
}

async function fetchPreviewMedia(fetcher, link, signal) {
  const url = previewMediaURL(link)
  if (!url) throw Error('Invalid Tenor media URL.')
  const r = await fetcher(url, {
    signal,
    credentials: 'omit',
    redirect: 'error',
    headers: { Accept: 'image/gif,image/webp,image/png' },
  })
  if (!r.ok || !r.body) throw Error('Could not load Tenor preview.')
  const chunks = []
  let size = 0
  for await (const part of r.body) {
    size += part.length
    if (size > 8 * 1024 * 1024) throw Error('Preview media too large.')
    chunks.push(part)
  }
  const data = Buffer.concat(chunks)
  const mime = detectImageMime(data)
  if (!mime) throw Error('Tenor did not return a supported image.')
  return { bytes: data, mime }
}

function decodeHtmlEntities(str) {
  return String(str ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

function sanitizeTenorItems(rawItems) {
  if (!Array.isArray(rawItems)) return []
  const seen = new Set()
  const items = []
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue
    const link = typeof raw.link === 'string' ? raw.link.trim() : ''
    if (!tenorPage(link)) continue
    const rawGif = typeof raw.gifUrl === 'string' ? raw.gifUrl.trim() : ''
    const rawPreview = typeof raw.previewUrl === 'string' ? raw.previewUrl.trim() : rawGif
    const validGif = gifURL(rawGif) || gifURL(rawPreview)
    const validPreview = previewMediaURL(rawPreview) || validGif
    if (!validGif || !validPreview) continue
    if (seen.has(validGif)) continue
    seen.add(validGif)
    const title = String(raw.title ?? '')
      .replace(/[\x00-\x1f\x7f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120)
    const width = Number(raw.width) > 0 && Number(raw.width) < 4096 ? Math.round(Number(raw.width)) : 0
    const height = Number(raw.height) > 0 && Number(raw.height) < 4096 ? Math.round(Number(raw.height)) : 0
    items.push({
      id: new URL(validGif).pathname,
      title: title || 'Tenor GIF',
      previewUrl: validPreview,
      gifUrl: validGif,
      link,
      width,
      height,
    })
    if (items.length >= 60) break
  }
  return items
}

// Keep the GIFs already on screen in their order and add the new ones after them.
function mergeTenorItems(shown, found, limit = 60) {
  const items = shown.slice(0, limit)
  const seen = new Set(items.map((item) => item.id))
  for (const item of found) {
    if (items.length >= limit) break
    if (seen.has(item.id)) continue
    seen.add(item.id)
    items.push(item)
  }
  return items
}

function sanitizeTenorTags(rawTags) {
  if (!Array.isArray(rawTags)) return []
  const seen = new Set()
  const out = []
  for (const raw of rawTags) {
    const clean = String(raw ?? '')
      .replace(/[\x00-\x1f\x7f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40)
    const key = clean.toLowerCase()
    if (!clean || seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length >= 12) break
  }
  return out
}

function parseTenorHtml(html) {
  if (typeof html !== 'string' || !html) return { items: [], tags: [] }
  const rawItems = []
  const anchorRe = /<a\b[^>]*\bhref=["']([^"']*\/view\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  let match
  while ((match = anchorRe.exec(html)) !== null) {
    const href = decodeHtmlEntities(match[1])
    const link = href.startsWith('http') ? href : 'https://tenor.com' + (href.startsWith('/') ? href : '/' + href)
    const inner = match[2]
    const imgMatch = inner.match(/<img\b[^>]*>/i)
    if (!imgMatch) continue
    const tag = imgMatch[0]
    const srcMatch = tag.match(/\bsrc=["'](https:\/\/media\d*\.tenor\.com\/[^"']+)["']/i)
    if (!srcMatch) continue
    const src = decodeHtmlEntities(srcMatch[1])
    const altMatch = tag.match(/\balt=["']([^"']*)["']/i)
    const wMatch = tag.match(/\bwidth=["'](\d+)["']/i)
    const hMatch = tag.match(/\bheight=["'](\d+)["']/i)
    rawItems.push({
      link,
      gifUrl: src,
      previewUrl: src,
      title: altMatch ? decodeHtmlEntities(altMatch[1]) : '',
      width: wMatch ? Number(wMatch[1]) : 0,
      height: hMatch ? Number(hMatch[1]) : 0,
    })
  }
  const rawTags = []
  const tagRe = /class=["'][^"']*RelatedTag[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi
  while ((match = tagRe.exec(html)) !== null) {
    const label = decodeHtmlEntities(match[1].replace(/<[^>]+>/g, ''))
    if (label) rawTags.push(label)
  }
  return {
    items: sanitizeTenorItems(rawItems),
    tags: sanitizeTenorTags(rawTags),
  }
}

module.exports = {
  searchURL,
  tenorPage,
  gifURL,
  previewMediaURL,
  detectImageMime,
  selectedGif,
  fetchPreviewMedia,
  sanitizeTenorItems,
  mergeTenorItems,
  sanitizeTenorTags,
  parseTenorHtml,
}
