// Windows refuses the foreground to a program that starts while somebody works in another one, for example
// after an update or at sign-in. The window then becomes active for its own process only. Electron and the page
// call that focused, and no blur ever follows. Windows does tell the difference: it asks for an active title
// bar only when the window really is in front.
const WM_ACTIVATE = 0x0006
const WM_SETFOCUS = 0x0007
const WM_MOUSEACTIVATE = 0x0021
const WM_NCACTIVATE = 0x0086

/** Returns whether the window has the focus of the person at the PC. `changed` runs when that answer may differ. */
function trackFocus(win, changed = () => {}, platform = process.platform) {
  if (platform !== 'win32') return () => win.isFocused()
  let inFront = true
  let title = true
  const set = (value) => {
    if (value === inFront) return
    inFront = value
    changed()
  }
  // A refused window also blinks: its title turns active and back without the messages below.
  win.hookWindowMessage(WM_NCACTIVATE, (wParam) => {
    title = wParam.readUInt32LE(0) !== 0
  })
  win.hookWindowMessage(WM_ACTIVATE, (wParam) => {
    if (wParam.readUInt32LE(0) & 0xffff) set(title)
  })
  win.hookWindowMessage(WM_SETFOCUS, () => set(title))
  // Windows always lets a click through to the front.
  win.hookWindowMessage(WM_MOUSEACTIVATE, () => set(true))
  return () => inFront && win.isFocused()
}
module.exports = { trackFocus }
