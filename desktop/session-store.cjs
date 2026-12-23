const fs = require('node:fs')

// Keeps the sign-in token encrypted on disk. On GNOME the key lives in the desktop keyring.
// An automatic login leaves that keyring locked until someone types its password, for minutes or
// hours. The synchronous safeStorage calls stop every window, the tray and the launch watchdog for
// that long, so the GNOME path may only use the asynchronous ones.
const LOCKED_AFTER_MS = 3000
const SAVE_WAIT_MS = 1500

// 'async' and 'sync' name the safeStorage calls to use. 'none' keeps the session in memory only.
function storageMode(linux, storage) {
  if (!linux) return 'sync'
  if (storage.getSelectedStorageBackend() === 'gnome_libsecret') return 'async'
  return linux.canSaveSession(storage) ? 'sync' : 'none'
}

// Chromium marks text it encrypted with its built-in key instead of a keyring key.
const usesBuiltInKey = (data) => data.subarray(0, 3).toString('latin1') === 'v10'

function within(work, ms) {
  let timer
  const late = new Promise((resolve) => {
    timer = setTimeout(resolve, ms, undefined)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

function createSessionStore({
  file,
  storage,
  linux = null,
  lockedAfterMs = LOCKED_AFTER_MS,
  saveWaitMs = SAVE_WAIT_MS,
}) {
  // A keyring answer can arrive long after the member signed in or out by hand.
  let revision = 0
  let reading

  async function decrypt() {
    let data
    try {
      data = fs.readFileSync(file)
    } catch {
      return ''
    }
    try {
      const mode = storageMode(linux, storage)
      if (mode === 'sync') return storage.decryptString(data)
      if (mode === 'none' || !(await storage.isAsyncEncryptionAvailable())) return ''
      return (await storage.decryptStringAsync(data)).result
    } catch {
      return ''
    }
  }

  // Resolves with the saved token once the keyring answers, or with '' when there is none.
  function wait() {
    if (reading) return reading
    const own = revision
    const work = decrypt().then((token) => {
      if (reading === work) reading = undefined
      return own === revision ? token : ''
    })
    return (reading = work)
  }

  // Startup never waits for a locked keyring. Call wait() for the token in that case.
  async function start() {
    const token = await within(wait(), lockedAfterMs)
    return token === undefined ? { token: '', locked: true } : { token, locked: false }
  }

  function clear() {
    revision++
    reading = undefined
    fs.rmSync(file, { force: true })
  }

  async function encrypt(token, own) {
    if (!(await storage.isAsyncEncryptionAvailable())) return
    const data = await storage.encryptStringAsync(token)
    if (own !== revision || usesBuiltInKey(data)) return
    const temp = file + '.' + process.pid
    fs.writeFileSync(temp, data, { mode: 0o600 })
    fs.renameSync(temp, file)
  }

  // Returns after a short wait even if the keyring is still locked. The token is written when it opens.
  async function save(token) {
    if (!token) return clear()
    const mode = storageMode(linux, storage)
    if (mode === 'sync') {
      revision++
      reading = undefined
      fs.writeFileSync(file, storage.encryptString(token), { mode: 0o600 })
      return
    }
    clear()
    if (mode === 'async')
      await within(
        encrypt(token, revision).catch(() => {}),
        saveWaitMs,
      )
  }

  return { start, wait, save, clear }
}

module.exports = { createSessionStore, storageMode }
