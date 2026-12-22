import test from 'node:test'
import assert from 'node:assert/strict'
import Module, { createRequire } from 'node:module'
import picker from '../desktop/tenor-media.cjs'

test('Tenor website search handles spaces, Persian and punctuation without changing the route', () => {
  assert.equal(picker.searchURL('  dancing    cat '), 'https://tenor.com/search/dancing-cat-gifs')
  assert.equal(decodeURIComponent(picker.searchURL('خنده')), 'https://tenor.com/search/خنده-gifs')
  assert.equal(picker.searchURL('a/b?c#d'), 'https://tenor.com/search/a%2Fb%3Fc%23d-gifs')
  assert.equal(picker.searchURL('  '), 'https://tenor.com/search/reactions-gifs')
})

test('Tenor links and GIF downloads stay on their respective origins', () => {
  assert.ok(picker.tenorPage('https://tenor.com/view/reaction-123'))
  assert.ok(!picker.tenorPage('https://tenor.com.invalid/search'))
  for (const link of [
    'http://media.tenor.com/a.gif',
    'https://tenor.com/a.gif',
    'https://media.tenor.com.invalid/a.gif',
    'file:///a.gif',
    'https://media.tenor.com/h.mp4',
    'https://media.tenor.com@invalid.com/x.gif',
  ]) {
    assert.equal(picker.gifURL(link), undefined)
  }
  assert.ok(picker.gifURL('https://media1.tenor.com/m/a/b.gif'))
})

test('the selected GIF keeps its original bytes and rejected formats never become attachments', async () => {
  const url = 'https://media.tenor.com/path/ok.gif'
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64')
  const response = await picker.selectedGif(async (link, opts) => {
    assert.equal(link, url)
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.redirect, 'error')
    return new Response(gif)
  }, url)
  assert.deepEqual(response, gif)
  await assert.rejects(
    picker.selectedGif(async () => new Response('<html>error</html>'), url),
    /did not return a GIF/,
  )
  await assert.rejects(
    picker.selectedGif(async () => new Response('', { status: 404 }), url),
    /Could not load/,
  )
  await assert.rejects(
    picker.selectedGif(async () => new Response(new Uint8Array(8 * 1024 * 1024 + 1)), url),
    /8 MiB/,
  )
})

test('native Tenor HTML parsing and preview media extraction reject untrusted origins', async () => {
  const html = `
    <a class="RelatedTag" href="/search/happy-gifs">Happy</a>
    <a class="RelatedTag" href="/search/gaming-gifs">Gaming</a>
    <a href="/view/cat-dance-123">
      <img src="https://media1.tenor.com/m/abc/cat-dance.gif" alt="Cat Dance" width="240" height="180" />
    </a>
    <a href="https://evil.example/view/bad-1">
      <img src="https://media1.tenor.com/m/evil/bad.gif" alt="Evil" />
    </a>
    <a href="/view/not-tenor-img-2">
      <img src="https://evil.example/a.gif" alt="Bad Img" />
    </a>
  `
  const parsed = picker.parseTenorHtml(html)
  assert.equal(parsed.items.length, 1)
  assert.equal(parsed.items[0].title, 'Cat Dance')
  assert.equal(parsed.items[0].gifUrl, 'https://media1.tenor.com/m/abc/cat-dance.gif')
  assert.equal(parsed.items[0].link, 'https://tenor.com/view/cat-dance-123')
  assert.deepEqual(parsed.tags, ['Happy', 'Gaming'])

  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64')
  const preview = await picker.fetchPreviewMedia(
    async () => new Response(gif),
    'https://media1.tenor.com/m/abc/cat-dance.gif',
  )
  assert.equal(preview.mime, 'image/gif')
  assert.deepEqual(preview.bytes, gif)
  assert.equal(picker.previewMediaURL('https://evil.example/x.webp'), undefined)
  assert.ok(picker.previewMediaURL('https://media.tenor.com/m/abc/cat.webp'))
})

test('loading more after a fast search adds GIFs instead of replacing the visible ones', async () => {
  const item = (n) => ({
    link: 'https://tenor.com/view/gif-' + n,
    gifUrl: 'https://media1.tenor.com/m/' + n + '/cat.gif',
    title: 'Cat ' + n,
    width: 200,
    height: 150,
  })
  const range = (from, to) => Array.from({ length: to - from }, (_, i) => item(from + i))
  const html = range(0, 20)
    .map((i) => `<a href="${new URL(i.link).pathname}"><img src="${i.gifUrl}" alt="${i.title}" /></a>`)
    .join('')
  let scrolls = 0
  let loads = 0
  const handlers = {}
  const noop = () => {}
  class Worker {
    webContents = {
      setAudioMuted: noop,
      setWindowOpenHandler: noop,
      on: noop,
      isDestroyed: () => false,
      loadURL: async () => {
        loads++
        scrolls = 0
      },
      // The page opens with the same first results and drops rows that scrolled away.
      executeJavaScript: async (script) => {
        if (script.startsWith('window.scrollBy')) return void scrolls++
        return { items: range(scrolls * 12, scrolls * 12 + 20), tags: [] }
      },
    }
    on() {}
    isDestroyed() {
      return false
    }
    destroy() {}
  }
  const frame = {}
  const electron = {
    BrowserWindow: Worker,
    ipcMain: { handle: (name, fn) => (handlers[name] = fn), on: noop },
    session: {
      fromPartition: () => ({
        setPermissionCheckHandler: noop,
        setPermissionRequestHandler: noop,
        on: noop,
        fetch: async () => new Response(html),
      }),
    },
  }
  const load = Module._load
  Module._load = function (name, ...rest) {
    return name === 'electron' ? electron : load.call(this, name, ...rest)
  }
  try {
    createRequire(import.meta.url)('../desktop/tenor.cjs')({
      isDestroyed: () => false,
      webContents: { mainFrame: frame, on: noop },
      on: noop,
    })
  } finally {
    Module._load = load
  }
  const search = (page) => handlers['tenor:search']({ senderFrame: frame }, { query: 'cat', page })
  const ids = (result) => result.items.map((i) => i.title)
  const first = await search(0)
  assert.equal(first.items.length, 20)
  const second = await search(1)
  assert.deepEqual(ids(second).slice(0, 20), ids(first))
  assert.ok(second.items.length >= 28, `${second.items.length} GIFs after loading more`)
  assert.equal(second.hasMore, true)
  const third = await search(2)
  assert.deepEqual(ids(third).slice(0, second.items.length), ids(second))
  assert.ok(third.items.length > second.items.length)
  assert.equal(loads, 1)
  assert.equal(new Set(ids(third)).size, third.items.length)
})
