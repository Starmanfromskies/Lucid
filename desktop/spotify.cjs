const { ipcMain, session } = require('electron')
const { createSpotify, allowed } = require('./spotify-client.cjs')

// Spotify's requests go out from an isolated session that reaches nothing but Spotify. Sign-in happens
// in the member's own browser, so Lucid never sees their password.
module.exports = function spotify(win, { store, openBrowser, clipboard, show }) {
  const ses = session.fromPartition('spotify')
  ses.setPermissionCheckHandler(() => false)
  ses.setPermissionRequestHandler((_contents, _permission, done) => done(false))
  ses.on('will-download', (e) => e.preventDefault())
  // Holds for redirects too.
  ses.webRequest.onBeforeRequest(({ url }, done) => done({ cancel: !allowed(url) }))

  const tell = (name) => (value) => {
    if (!win.isDestroyed()) win.webContents.send(name, value)
  }
  const client = createSpotify({
    fetcher: (url, options) => ses.fetch(url, options),
    store,
    openBrowser,
    clipboard,
    onStatus: tell('spotify:status'),
    onPlayer: tell('spotify:player'),
  })
  // Errors keep their code this way. Electron passes on only the text of a rejected call.
  const handle = (name, work) =>
    ipcMain.handle('spotify:' + name, async (event, ...args) => {
      if (win.isDestroyed() || event.senderFrame !== win.webContents.mainFrame) throw Error('Unknown window')
      try {
        return { value: await work(...args) }
      } catch (e) {
        return { error: e.code ? e.message : 'Spotify did not answer. Try again.', code: e.code }
      }
    })
  // The browser is in front after the sign-in, so Lucid comes back by itself.
  handle('connect', async () => {
    const status = await client.connect()
    if (status.state === 'connected' && !win.isDestroyed()) show()
    return status
  })
  for (const name of [
    'open',
    'find',
    'findStop',
    'cancel',
    'disconnect',
    'watch',
    'play',
    'pause',
    'seek',
    'next',
    'previous',
    'cover',
  ])
    handle(name, client[name])
  // A reloaded page asks again. Until then nobody is looking.
  win.webContents.on('did-start-loading', () => client.watch('off'))
  return client
}
