// Windows refuses the foreground to a program that starts while somebody works in another one, for example
// after an update or at sign-in. The window then becomes active for its own process only. Electron and the page
// call that focused, and no blur ever follows. Windows does tell the difference: it asks for an active title
// bar only when the window really is in front.
const WM_ACTIVATE = 0x0006
const WM_NCACTIVATE = 0x0086
// The taskbar button of a refused window blinks and its title with it, about twice a second. A title that stays
// active longer than that belongs to a window somebody clicked. No other message announces it.
const STEADY = 1500

/** Returns whether the window has the focus of the person at the PC. `changed` runs when that answer may differ. */
function trackFocus(win, changed = () => {}, platform = process.platform) {
  if (platform !== 'win32') return () => win.isFocused()
  let inFront = true
  let title = true
  let timer
  const set = (value) => {
    clearTimeout(timer)
    if (value === inFront) return
    inFront = value
    changed()
  }
  win.hookWindowMessage(WM_NCACTIVATE, (wParam) => {
    title = wParam.readUInt32LE(0) !== 0
    clearTimeout(timer)
    if (title && !inFront) timer = setTimeout(set, STEADY, true)
  })
  win.hookWindowMessage(WM_ACTIVATE, (wParam) => {
    if (wParam.readUInt32LE(0) & 0xffff) set(title)
  })
  win.once('closed', () => clearTimeout(timer))
  return () => inFront && win.isFocused()
}
module.exports = { trackFocus }
