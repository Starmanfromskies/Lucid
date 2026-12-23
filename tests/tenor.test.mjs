import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Module, { createRequire } from 'node:module'
import tenor from '../desktop/tenor-media.cjs'

const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64')
const quick = { pause: 0 }

test('Tenor searches handle spaces, Persian and punctuation without changing the route', () => {
  assert.equal(tenor.searchURL('  dancing    cat '), 'https://tenor.com/search/dancing-cat-gifs')
  assert.equal(decodeURIComponent(tenor.searchURL('خنده')), 'https://tenor.com/search/خنده-gifs')
  assert.equal(tenor.searchURL('a/b?c#d'), 'https://tenor.com/search/a%2Fb%3Fc%23d-gifs')
  assert.equal(tenor.searchURL('../../x'), 'https://tenor.com/search/..%2F..%2Fx-gifs')
  assert.equal(tenor.searchURL('  '), 'https://tenor.com/', 'No query shows the trending GIFs')
  assert.equal(tenor.searchURL(undefined), 'https://tenor.com/')
})

test('Tenor pages and media stay on their own origins', () => {
  assert.ok(tenor.tenorPage('https://tenor.com/view/reaction-123'))
  for (const link of ['https://tenor.com.invalid/search', 'http://tenor.com/', 'https://a@tenor.com/', 'x'])
    assert.ok(!tenor.tenorPage(link), link)
  for (const link of [
    'http://media.tenor.com/a.gif',
    'https://tenor.com/a.gif',
    'https://media.tenor.com.invalid/a.gif',
    'file:///a.gif',
    'https://media.tenor.com/h.html',
    'https://media.tenor.com:8443/h.gif',
    'https://media.tenor.com@invalid.com/x.gif',
    undefined,
  ])
    assert.equal(tenor.mediaURL(link), undefined, link)
  for (const name of ['b.gif', 'b.webp', 'b.mp4'])
    assert.ok(tenor.mediaURL('https://media1.tenor.com/m/a/' + name))
})

test('media keeps its original bytes and anything else is refused', async () => {
  const url = 'https://media.tenor.com/path/ok.gif'
  const media = await tenor.fetchMedia(async (link, options) => {
    assert.equal(link, url)
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    return new Response(gif)
  }, url)
  assert.deepEqual(media, { bytes: gif, mime: 'image/gif' })
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(40)])
  assert.equal((await tenor.fetchMedia(async () => new Response(mp4), url)).mime, 'video/mp4')
  await assert.rejects(
    tenor.fetchMedia(async () => new Response('<html>error</html>'), url),
    /did not return a GIF/,
  )
  await assert.rejects(
    tenor.fetchMedia(async () => assert.fail('not requested'), 'https://example.com/a.gif'),
    /Choose a GIF/,
  )
  let calls = 0
  await assert.rejects(
    tenor.fetchMedia(async () => (calls++, new Response(new Uint8Array(8 * 1024 * 1024 + 1))), url, quick),
    /too large/,
  )
  await assert.rejects(
    tenor.fetchMedia(async () => (calls++, new Response('', { status: 404 })), url, quick),
    /404/,
  )
  assert.equal(calls, 2, 'A final answer is not requested again')
})

test('a connection problem gets one more try, and only silence ends a transfer', async () => {
  const url = 'https://media.tenor.com/path/ok.gif'
  let calls = 0
  const flaky = async () => {
    if (++calls === 1) throw Error('ENOTFOUND')
    return new Response(gif)
  }
  assert.equal((await tenor.fetchMedia(flaky, url, quick)).mime, 'image/gif')
  assert.equal(calls, 2)
  calls = 0
  await assert.rejects(
    tenor.fetchMedia(async () => (calls++, new Response('', { status: 503 })), url, quick),
    /503/,
  )
  assert.equal(calls, 2)
  // 30 bytes every 40 ms take longer than the limit in total, but never stay silent for that long.
  const slowly =
    (delay) =>
    async (_url, { signal }) =>
      new Response(
        new ReadableStream({
          async start(controller) {
            signal.addEventListener('abort', () => controller.error(Error('aborted')))
            for (let i = 0; i < 6; i++) {
              await new Promise((resolve) => setTimeout(resolve, delay))
              if (signal.aborted) return
              controller.enqueue(i ? new Uint8Array(30) : gif)
            }
            controller.close()
          },
        }),
      )
  assert.ok(await tenor.fetchMedia(slowly(40), url, { ...quick, silence: 150 }))
  await assert.rejects(tenor.fetchMedia(slowly(150), url, { ...quick, silence: 40 }), /abort/i)
})

const media = (name, size, dims = [498, 280]) => ({ url: 'https://media.tenor.com/' + name, size, dims })
const result = (n, extra = {}, formats = {}) => ({
  itemurl: `https://tenor.com/view/cat-${n}`,
  title: '',
  h1_title: `Cat ${n} GIF`,
  flags: [],
  tags: ['cat', 'funny cat'],
  media_formats: {
    mp4: media(n + '/cat.mp4', 90_000),
    gif: media(n + '/cat.gif', 2_400_000),
    tinywebp: media(n + '/cat.webp', 60_000, [200, 112]),
    ...formats,
  },
  ...extra,
})
const page = (store) =>
  `<html><script id="store-cache" type="text/x-cache" nonce="x">${JSON.stringify(store)}</script></html>`

test('results come from the data in the page, with the smallest suitable formats', () => {
  const parsed = tenor.parsePage(
    page({
      universal: {
        search: {
          'happy cat-low-all': {
            results: [
              result(1),
              result(2, { flags: ['static'] }),
              result(3, {}, { mp4: media('3/cat.mp4', 6_000_000), mediumgif: media('3/m.gif', 1_900_000) }),
              result(
                4,
                { flags: ['sticker'] },
                {
                  gif_transparent: media('4/t.gif', 300_000),
                  tinywebp_transparent: media('4/t.webp', 30_000),
                },
              ),
              result(5, { itemurl: 'https://evil.example/view/5' }),
              result(6, {}, { mp4: { url: 'https://evil.example/6.mp4', size: 10 } }),
              result(1),
              null,
              ...[7, 8, 9].map((n) => result(n)),
            ],
          },
        },
      },
      searchSuggestions: { 'q:happy cat': { results: ['Happy Cat', 'happy', 'cat meme', 7] } },
    }),
    'happy cat',
  )
  assert.deepEqual(
    parsed.items.map((item) => item.id),
    [1, 3, 4, 6, 7, 8, 9].map((n) => '/view/cat-' + n),
    'Still pictures, repeats and other sites are left out',
  )
  assert.deepEqual(parsed.items[0], {
    id: '/view/cat-1',
    title: 'Cat 1',
    previewUrl: 'https://media.tenor.com/1/cat.webp',
    mediaUrl: 'https://media.tenor.com/1/cat.mp4',
    previewSize: 60_000,
    link: 'https://tenor.com/view/cat-1',
    width: 498,
    height: 280,
  })
  const url = (n) => parsed.items.find((item) => item.id === '/view/cat-' + n)
  assert.match(url(3).mediaUrl, /3\/cat\.gif$/, 'A GIF replaces an MP4 that is too large')
  assert.match(url(4).mediaUrl, /4\/t\.gif$/, 'A sticker stays transparent')
  assert.match(url(4).previewUrl, /4\/t\.webp$/)
  assert.match(url(6).mediaUrl, /6\/cat\.gif$/, 'Media from another site is never used')
  assert.deepEqual(parsed.tags, ['happy', 'cat meme', 'cat', 'funny cat'])
})

test('the front page gives trending GIFs and terms', () => {
  const parsed = tenor.parsePage(
    page({
      gifs: { featured: { results: [result(1), result(2)] } },
      tags: { trending: { tags: [{ searchterm: 'festivus' }, { searchterm: '#yes' }, {}] } },
    }),
  )
  assert.equal(parsed.items.length, 2)
  assert.deepEqual(parsed.tags, ['festivus', 'yes'])
})

test('the visible markup is the fallback, and untrusted origins are rejected there too', () => {
  const html = `
    <a class="RelatedTag" href="/search/happy-gifs">Happy</a>
    <a class="RelatedTag" href="/search/rock-gifs">Rock &amp; roll</a>
    <a href="/view/cat-dance-123">
      <img src="https://media1.tenor.com/m/abc/cat-dance.gif" alt="Cat &#39;Dance&#39;" width="240" height="180" />
    </a>
    <a href="https://evil.example/view/bad-1">
      <img src="https://media1.tenor.com/m/evil/bad.gif" alt="Evil" />
    </a>
    <a href="/view/not-tenor-img-2">
      <img src="https://evil.example/a.gif" alt="Bad Img" />
    </a>
  `
  for (const broken of [html, page({}) + html, '<script id="store-cache">{oops</script>' + html]) {
    const parsed = tenor.parsePage(broken)
    assert.equal(parsed.items.length, 1)
    assert.equal(parsed.items[0].title, "Cat 'Dance'")
    assert.equal(parsed.items[0].mediaUrl, 'https://media1.tenor.com/m/abc/cat-dance.gif')
    assert.equal(parsed.items[0].link, 'https://tenor.com/view/cat-dance-123')
    assert.deepEqual(parsed.tags, ['Happy', 'Rock & roll'])
  }
  assert.deepEqual(tenor.parsePage(''), { items: [], tags: [] })
})

test('Tenor never opens a page, and its session reaches only Tenor', async () => {
  const handlers = {}
  const requests = []
  let filter
  const noop = () => {}
  const electron = {
    ipcMain: { handle: (name, work) => (handlers[name] = work) },
    session: {
      fromPartition: () => ({
        setPermissionCheckHandler: noop,
        setPermissionRequestHandler: noop,
        on: noop,
        preconnect: noop,
        webRequest: { onBeforeRequest: (listener) => (filter = listener) },
        fetch: async (url) => {
          requests.push(url)
          return new Response(
            url.endsWith('.gif') ? gif : page({ gifs: { featured: { results: [result(1)] } } }),
          )
        },
      }),
    },
  }
  const load = Module._load
  Module._load = function (name, ...rest) {
    return name === 'electron' ? electron : load.call(this, name, ...rest)
  }
  const frame = {}
  try {
    createRequire(import.meta.url)('../desktop/tenor.cjs')({
      isDestroyed: () => false,
      webContents: { mainFrame: frame },
    })
  } finally {
    Module._load = load
  }
  const source = readFileSync(new URL('../desktop/tenor.cjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /BrowserWindow|WebContentsView|loadURL|openExternal/)
  const allowed = (url) => {
    let answer
    filter({ url }, (value) => (answer = value))
    return !answer.cancel
  }
  assert.ok(allowed('https://tenor.com/search/cat-gifs'))
  assert.ok(allowed('https://media1.tenor.com/m/a/b.gif'))
  assert.ok(!allowed('https://tenor.googleapis.com/v2/search'))
  assert.ok(!allowed('https://example.com/a.gif'))

  const event = { senderFrame: frame }
  assert.equal((await handlers['tenor:search'](event, '')).items.length, 1)
  assert.equal((await handlers['tenor:media'](event, 'https://media.tenor.com/a.gif')).mime, 'image/gif')
  assert.deepEqual(requests, ['https://tenor.com/', 'https://media.tenor.com/a.gif'])
  assert.throws(() => handlers['tenor:search']({ senderFrame: {} }, 'cat'), /Unknown window/)
})
