// Started by keyring-smoke.sh, which prepares a private GNOME keyring and answers its prompt.
const { app, safeStorage } = require('electron')
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const assert = require('node:assert/strict')

const phase = process.argv.find((arg) => /^--phase=/.test(arg))?.slice(8)
const packaged = process.argv.includes('--packaged')
const root = process.env.LUCID_TEST_APP || (packaged ? 'release/linux-unpacked/resources/app.asar' : '.')
const temp = process.env.LUCID_TEST_PROFILE
const file = join(temp, 'lucid', 'account.bin')
const token = 'k'.repeat(43)
app.setPath('appData', temp)

function fail(error) {
  console.error(error)
  console.error('Longest pause', frozen, 'ms')
  app.exit(1)
}
process.on('uncaughtException', fail)
process.on('unhandledRejection', fail)
setTimeout(() => fail(Error('Keyring test timed out in ' + phase)), 50000)
let frozen = 0
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

// The longest time the main process could not run anything. Tray, windows and IPC all stop with it.
let last = Date.now()
setInterval(() => {
  frozen = Math.max(frozen, Date.now() - last - 50)
  last = Date.now()
}, 50)

// Saves a session exactly as Lucid 1.0.47 did, so the later phases also cover the upgrade.
async function prepare() {
  app.setName('Lucid')
  await app.whenReady()
  assert.equal(safeStorage.getSelectedStorageBackend(), 'gnome_libsecret')
  assert.equal(safeStorage.isEncryptionAvailable(), true)
  const data = safeStorage.encryptString(token)
  assert.equal(data.subarray(0, 3).toString(), 'v11')
  mkdirSync(join(temp, 'lucid'), { recursive: true })
  writeFileSync(file, data)
  assert.equal(await safeStorage.isAsyncEncryptionAvailable(), true)
  assert.equal((await safeStorage.decryptStringAsync(data)).result, token)
  const later = await safeStorage.encryptStringAsync(token)
  assert.equal(later.subarray(0, 3).toString(), 'v11')
  assert.equal(safeStorage.decryptString(later), token, 'An older Lucid must read a newer session')
  console.log('Saved sessions are compatible in both directions')
}

// Lucid reloads a crashed window twice by itself. After that, opening Lucid again must do it.
async function crash(pages, until) {
  const ready = '!!document.querySelector(".access form")'
  await until(ready)
  console.log('Sign-in screen shown')
  while (pages.length < 2 || !pages[1].isDestroyed()) await sleep(50)
  console.log('Launch animation finished')
  const page = pages[0].webContents
  for (let n = 1; n <= 3; n++) {
    const gone = new Promise((done) => page.once('render-process-gone', done))
    // SIGKILL always reports at once. forcefullyCrashRenderer can hang while the system collects a dump.
    process.kill(page.getOSProcessId(), 'SIGKILL')
    await gone
    if (n === 3) {
      await sleep(1000)
      assert.equal(page.isCrashed(), true)
      app.emit('second-instance', {}, [])
    }
    while (page.isCrashed() || page.isLoading()) await sleep(50)
    await until(ready)
    console.log('Window is back after crash', n)
  }
}

async function launch() {
  // Never contact a real Lucid host with the test session.
  Object.assign(require(resolve(root, 'desktop/host.json')), { host: '127.0.0.1', port: 9 })
  const pages = []
  app.on('browser-window-created', (_, win) => pages.push(win))
  require(resolve(root, 'desktop/main.cjs'))
  while (!pages.length || pages[0].webContents.isLoading()) await sleep(50)
  const run = (script) => pages[0].webContents.executeJavaScript(script)
  const until = async (script) => {
    while (!(await run(script).catch(() => false))) await sleep(50)
  }
  if (phase === 'crash') return crash(pages, until)
  const saved = readFileSync(file)
  if (phase === 'unlocked') {
    await until('!!document.querySelector(".titlebar .version") && !document.querySelector(".auth")')
    assert.equal(await run('window.drift.savedSession()'), token)
  } else {
    await until('document.querySelector(".keyring h1")?.innerText === "Unlock your keyring"')
    console.log('Keyring screen shown')
    while (!pages[0].isVisible()) await sleep(50)
    console.log('Main window visible while the keyring is locked')
    if (process.env.LUCID_SMOKE_SCREENSHOT)
      writeFileSync(process.env.LUCID_SMOKE_SCREENSHOT, (await pages[0].webContents.capturePage()).toPNG())
    writeFileSync(join(temp, 'answer'), phase)
    if (phase === 'unlock') {
      await until('!document.querySelector(".auth")')
      assert.equal(await run('window.drift.savedSession()'), token)
    } else {
      await until('document.querySelector(".access h1")?.innerText === "Welcome back"')
    }
  }
  assert.ok(existsSync(file))
  assert.deepEqual(readFileSync(file), saved, 'The saved session must survive')
  assert.ok(frozen < 3000, 'Lucid was frozen for ' + frozen + ' ms')
  console.log('Phase', phase, 'passed. Longest pause', frozen, 'ms')
}
;(phase === 'prepare' ? prepare() : launch()).then(() => app.exit(0), fail)
