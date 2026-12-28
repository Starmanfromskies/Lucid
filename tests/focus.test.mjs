import assert from 'node:assert/strict'
import test from 'node:test'
import focus from '../desktop/focus.cjs'

function fakeWindow() {
  const hooks = new Map()
  const win = {
    active: false,
    isFocused: () => win.active,
    hookWindowMessage: (id, run) => hooks.set(id, run),
    send(id, value = 0) {
      const wParam = Buffer.alloc(8)
      wParam.writeUInt32LE(value)
      hooks.get(id)(wParam, Buffer.alloc(8))
    },
  }
  return win
}
// The order Windows uses, recorded with tests/focus-smoke.cjs.
function activate(win, title) {
  win.send(0x86, title)
  win.active = true
  win.send(0x06, 1)
  win.send(0x07)
}

test('a window that Windows kept behind another program has no focus', () => {
  const win = fakeWindow()
  let changes = 0
  const focused = focus.trackFocus(win, () => changes++, 'win32')
  assert.equal(focused(), false)
  activate(win, 0)
  assert.equal(win.isFocused(), true, 'what Electron says')
  assert.equal(focused(), false)
  assert.equal(changes, 1)
  // The taskbar button blinks.
  for (const title of [1, 0, 1, 0, 1]) win.send(0x86, title)
  assert.equal(focused(), false)
})

test('a click or a real activation brings the focus', () => {
  for (const arrive of [(win) => win.send(0x21), (win) => activate(win, 1)]) {
    const win = fakeWindow()
    let changes = 0
    const focused = focus.trackFocus(win, () => changes++, 'win32')
    activate(win, 0)
    arrive(win)
    assert.equal(focused(), true)
    assert.equal(changes, 2)
    win.active = false
    assert.equal(focused(), false)
  }
})

test('other systems keep the answer of Electron', () => {
  const focused = focus.trackFocus({ isFocused: () => true }, undefined, 'linux')
  assert.equal(focused(), true)
})
