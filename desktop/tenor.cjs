const { ipcMain, session } = require('electron')
const { fetchMedia, mediaURL, search, tenorPage } = require('./tenor-media.cjs')

// Tenor without a browser. Two requests go out from an isolated session without cookies: one for a page
// with search results, one for a GIF. Lucid draws the picker itself and keeps the files on this PC, so
// Tenor's page is never opened, not even in a hidden window.
module.exports = function tenor(win) {
  const ses = session.fromPartition('tenor-picker')
  ses.setPermissionCheckHandler(() => false)
  ses.setPermissionRequestHandler((_contents, _permission, done) => done(false))
  ses.on('will-download', (e) => e.preventDefault())
  // Holds for redirects too.
  ses.webRequest.onBeforeRequest(({ url }, done) => done({ cancel: !tenorPage(url) && !mediaURL(url) }))

  const fetcher = (url, options) => ses.fetch(url, options)
  const handle = (name, work) =>
    ipcMain.handle(name, (event, value) => {
      if (win.isDestroyed() || event.senderFrame !== win.webContents.mainFrame) throw Error('Unknown window')
      return work(value)
    })
  handle('tenor:search', (query) => {
    // The previews follow right after the results.
    ses.preconnect({ url: 'https://media.tenor.com', numSockets: 1 })
    return search(fetcher, query)
  })
  handle('tenor:media', (url) => fetchMedia(fetcher, url))
}
