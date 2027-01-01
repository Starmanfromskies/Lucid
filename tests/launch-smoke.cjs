// Starts the real desktop code with an empty profile and a slow launch, then asks Windows which window gets a
// click next to the card: electron tests/launch-smoke.cjs (build dist first). It shows a window for 20 seconds.
// Add --packaged to test the app.asar in release/win-unpacked.
const { app, BrowserWindow, ipcMain, screen, shell } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')

app.setPath('appData', fs.mkdtempSync(path.join(os.tmpdir(), 'lucid-launch-')))
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const windowAt = (points) =>
  new Promise((done, fail) =>
    execFile(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Add-Type 'using System; using System.Runtime.InteropServices; public static class N {
          public struct P { public int X, Y; }
          [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(P p);
          [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
          [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
          public static long At(int x, int y) { P p; p.X = x; p.Y = y; return GetAncestor(WindowFromPoint(p), 2).ToInt64(); }
        }'; [void][N]::SetProcessDPIAware(); ${points.map(({ x, y }) => `[N]::At(${x},${y})`).join(';')}`,
      ],
      (error, out) => (error ? fail(error) : done(out.trim().split(/\s+/))),
    ),
  )
const fail = (error) => {
  console.error(error)
  app.exit(1)
}
setTimeout(() => fail(Error('Timed out')), 60000)
process.on('unhandledRejection', fail)

// Hold the signal that loading has finished, and keep the Telegram link inside the test.
let release
const on = ipcMain.on.bind(ipcMain)
ipcMain.on = (name, run) =>
  on(name, name === 'launch-ready' ? (...args) => void (release = () => run(...args)) : run)
const opened = []
shell.openExternal = async (link) => void opened.push(link)

// The main window comes first and stays hidden. The second one is the launch screen.
let count = 0
app.on('browser-window-created', (_event, created) => {
  if (++count === 2) created.webContents.once('did-finish-load', () => void run(created).catch(fail))
})

async function run(layer) {
  layer.setAlwaysOnTop(true)
  const own = String(layer.getNativeWindowHandle().readUInt32LE(0))
  const page = (code) => layer.webContents.executeJavaScript(code)
  const check = async (step, width, height) => {
    const bounds = layer.getBounds()
    const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
    const around = (gap) =>
      [
        [-width / 2 - gap, 0],
        [width / 2 + gap, 0],
        [0, -height / 2 - gap],
        [0, height / 2 + gap],
      ].map(([x, y]) => screen.dipToScreenPoint({ x: Math.round(center.x + x), y: Math.round(center.y + y) }))
    const found = (await windowAt([...around(-6), ...around(6)])).map((handle) => handle === own)
    assert.deepEqual(found, [true, true, true, true, false, false, false, false], step)
    console.log('ok', step)
  }
  await wait(800)
  await check('loading', 420, 310)
  while (!(await page(`document.querySelector('.launch').dataset.support === 'offer'`))) await wait(200)
  await wait(700)
  await check('help offered', 420, 420)
  await page(`document.querySelector('.launch-help button').click()`)
  await wait(1200)
  await check('support open', 460, 426)
  assert.equal(await page(`document.querySelector('.launch-support video')?.currentTime !== 0`), true)
  await page(`document.querySelector('.launch-support-go').click()`)
  await wait(200)
  assert.deepEqual(opened, ['https://t.me/lucid_support'])
  await page(`document.querySelector('.launch-support-actions button').click()`)
  await wait(700)
  await check('support closed', 420, 420)
  assert.ok(release, 'The main window never finished loading')
  const main = BrowserWindow.getAllWindows().find((w) => w !== layer && w.getBounds().width > 900)
  release()
  await new Promise((done) => layer.once('closed', done))
  assert.equal(main.isVisible(), true)
  console.log('ok Lucid opened')
  app.exit(0)
}

require(
  process.argv.includes('--packaged')
    ? '../release/win-unpacked/resources/app.asar/desktop/main.cjs'
    : '../desktop/main.cjs',
)
