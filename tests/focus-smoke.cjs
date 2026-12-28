// Compares desktop/focus.cjs with the real foreground window: electron tests/focus-smoke.cjs
// It takes the foreground and moves the mouse with --clicks, so use that only on a machine nobody works on.
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const { trackFocus } = require('../desktop/focus.cjs')
app.setPath('userData', fs.mkdtempSync(path.join(app.getPath('temp'), 'lucid-focus-')))
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const native = (code) =>
  execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    `Add-Type 'using System; using System.Runtime.InteropServices; public static class N {
      [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
      [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
      [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, IntPtr e);
    }'; ${code}`,
  ])
    .toString()
    .trim()
let failed = false
let other
setTimeout(() => app.exit(1), 60000)
app
  .whenReady()
  .then(async () => {
    const win = new BrowserWindow({ x: 60, y: 60, width: 500, height: 400, show: false, frame: false })
    const focused = trackFocus(win)
    await win.loadURL('data:text/html,Lucid')
    const handle = String(win.getNativeWindowHandle().readUInt32LE(0))
    const check = async (step) => {
      await wait(800)
      const real = native('[N]::GetForegroundWindow().ToInt64()') === handle
      const right = focused() === real
      failed ||= !right
      console.log(right ? 'ok   ' : 'WRONG', step, { real, lucid: focused(), electron: win.isFocused() })
    }
    win.show()
    win.focus()
    await check('after the start')
    if (process.argv.includes('--clicks')) {
      const click = (x, y) =>
        native(`[void][N]::SetCursorPos(${x}, ${y}); [N]::mouse_event(6, 0, 0, 0, [IntPtr]::Zero)`)
      other = spawn('powershell', [
        '-NoProfile',
        '-Command',
        "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.StartPosition = 'Manual'; $f.Left = 700; $f.Top = 60; $f.TopMost = $true; $f.ShowDialog()",
      ])
      await wait(4000)
      click(800, 200)
      await check('another program was clicked')
      win.focus()
      await check('Lucid asked for the focus')
      click(300, 300)
      await check('Lucid was clicked')
      click(800, 200)
      await check('another program was clicked again')
    }
  })
  .catch((e) => {
    failed = true
    console.error(e)
  })
  .finally(() => {
    other?.kill()
    app.exit(failed ? 1 : 0)
  })
