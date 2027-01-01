// Run with Linux Electron under Xvfb after vite build. Keep all state temporary.
const { app, BrowserWindow } = require('electron')
const { mkdtempSync, existsSync, readFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const assert = require('node:assert/strict')
const temp = mkdtempSync(join(app.getPath('temp'), 'lucid-linux-test-'))
app.setPath('appData', temp)
app.setPath('userData', temp)
app.commandLine.appendSwitch('password-store', 'basic')
global.fetch = async (url) => {
  assert.match(String(url), /^https:\/\/api\.github\.com\/repos\/Starmanfromskies\/Lucid\/releases\?/)
  return Response.json([
    {
      tag_name: 'v99.0.0',
      assets: [
        { name: 'Lucid-99.0.0-linux-update.json' },
        { name: 'Lucid-99.0.0-linux-amd64.deb', size: 123 },
      ],
    },
  ])
}
// Lucid asks its own host first. Make that fail, so the answer above decides and nothing real is offered.
const https = require('node:https')
const get = https.get
https.get = (options, ...rest) =>
  options?.path === '/updates/linux-latest.json'
    ? get.call(https, { ...options, hostname: '127.0.0.1', port: 9, agent: false }, ...rest)
    : get.call(https, options, ...rest)
function fail(error) {
  console.error(error)
  app.exit(1)
}
process.on('uncaughtException', fail)
process.on('unhandledRejection', fail)
setTimeout(() => fail(new Error('Linux launch timed out')), 25000)
const pages = []
app.on('browser-window-created', (_, win) => {
  pages.push(win)
  win.webContents.on('render-process-gone', (_, reason) => fail(reason))
  win.webContents.on('console-message', (event) => {
    if (event.level === 'error') console.error(event.message)
  })
})
const sleep = (n) => new Promise((r) => setTimeout(r, n))
async function check() {
  while (pages.length < 2 || !pages[0].isVisible() || !pages[1].isDestroyed()) await sleep(100)
  const win = pages[0]
  assert.equal(BrowserWindow.getAllWindows().length, 1)
  const run = (script) => win.webContents.executeJavaScript(script)
  assert.equal(await run('window.drift.platform'), 'linux')
  if (process.env.LUCID_TEST_HEALTH) {
    const { host, port = 443 } = require('../desktop/host.json')
    const url = 'https://' + host + ':' + port + '/health'
    assert.equal(await run('fetch(' + JSON.stringify(url) + ').then(r=>r.status)'), 200)
    console.log('Renderer reached Lucid health endpoint')
  }
  assert.equal(await run('!!document.querySelector(".auth input[name=username]")'), true)
  // The check asks every host before GitHub. The time limit above ends a missing prompt.
  const prompt = () => run('document.querySelector(".titlebar .update")?.innerText ?? ""')
  while (!/^Install 99\.0\.0 & restart/.test(await prompt())) await sleep(200)
  assert.equal(await run('window.drift.appSettings().then(s=>s.closeToTray)'), false)
  const file = join(temp, 'autostart/lucid-desktop.desktop')
  await run('window.drift.setAppSettings({openAtLogin:true,startHidden:true})')
  assert.match(readFileSync(file, 'utf8'), / --hidden/)
  await run('window.drift.setAppSettings({openAtLogin:false,startHidden:false})')
  assert.equal(existsSync(file), false)
  await run("window.drift.session('test-only')")
  assert.equal(existsSync(join(temp, 'lucid/account.bin')), false)
  await run("window.drift.session('')")
  await run('window.drift.trackGames({})')
  await sleep(250)
  await run('window.drift.trackGames(null)')
  if (process.env.LUCID_SMOKE_SCREENSHOT)
    require('node:fs').writeFileSync(
      process.env.LUCID_SMOKE_SCREENSHOT,
      (await win.webContents.capturePage()).toPNG(),
    )
  console.log(
    'Linux launch, sign-in screen, update prompt, keyring fallback, game observer and XDG autostart passed',
  )
  app.exit(0)
}
require(
  process.argv.includes('--packaged')
    ? resolve('release/linux-unpacked/resources/app.asar/desktop/main.cjs')
    : '../desktop/main.cjs',
)
check().catch(fail)
