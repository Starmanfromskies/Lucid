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
setTimeout(() => app.exit(1), 90000)
app
  .whenReady()
  .then(async () => {
    const win = new BrowserWindow({ x: 60, y: 60, width: 500, height: 400, show: false, frame: false })
    // The messages between two steps, for the day Windows changes their order.
    let seen = []
    const names = {
      0x06: 'ACTIVATE',
      0x07: 'SETFOCUS',
      0x08: 'KILLFOCUS',
      0x1c: 'ACTIVATEAPP',
      0x21: 'MOUSEACTIVATE',
      0x86: 'NCACTIVATE',
      0x201: 'LBUTTONDOWN',
      0x210: 'PARENTNOTIFY',
      0x246: 'POINTERDOWN',
    }
    const hook = win.hookWindowMessage.bind(win)
    const handlers = new Map()
    win.hookWindowMessage = (id, run) => handlers.set(id, run)
    const focused = trackFocus(win)
    for (const [id, name] of Object.entries(names))
      hook(+id, (wParam, lParam) => {
        seen.push(name + ' ' + wParam.readUInt32LE(0))
        handlers.get(+id)?.(wParam, lParam)
      })
    win.webContents.on('input-event', (_, { type }) => type !== 'mouseMove' && seen.push('page ' + type))
    await win.loadURL('data:text/html,Lucid')
    const handle = String(win.getNativeWindowHandle().readUInt32LE(0))
    const check = async (step, ms = 800) => {
      await wait(ms)
      const real = native('[N]::GetForegroundWindow().ToInt64()') === handle
      const right = focused() === real
      failed ||= !right
      console.log(right ? 'ok   ' : 'WRONG', step, { real, lucid: focused(), electron: win.isFocused() })
      console.log('      ' + seen.join(', '))
      seen = []
    }
    win.show()
    win.focus()
    await check('after the start')
    if (process.argv.includes('--clicks')) {
      const click = (x, y, right) =>
        native(
          `[void][N]::SetCursorPos(${x}, ${y}); [N]::mouse_event(${right ? 24 : 6}, 0, 0, 0, [IntPtr]::Zero)`,
        )
      // The other program. A right click on it hands the foreground to Lucid, like Alt+Tab.
      other = spawn('powershell', [
        '-NoProfile',
        '-Command',
        `Add-Type 'using System; using System.Runtime.InteropServices; public static class O { [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); }'
        Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.StartPosition = 'Manual'; $f.Left = 700; $f.Top = 60; $f.TopMost = $true
        $f.Add_MouseUp({ if ($_.Button -eq 'Right') { [void][O]::SetForegroundWindow([IntPtr]${handle}) } }); $f.ShowDialog()`,
      ])
      await wait(4000)
      click(800, 200)
      await check('another program was clicked')
      for (const [name, arrive] of [
        ['Lucid was clicked', () => click(300, 300)],
        ['Lucid came by the other program', () => click(800, 200, true)],
      ]) {
        win.focus()
        await check('Lucid asked for the focus')
        await check('the taskbar button stopped blinking', 9000)
        arrive()
        await check(name, 2500)
        click(800, 200)
        await check('another program was clicked again')
      }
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
