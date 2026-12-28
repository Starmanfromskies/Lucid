import assert from 'node:assert/strict'
import test from 'node:test'
import focus from '../desktop/focus.cjs'

function fakeWindow() {
  const hooks = new Map()
  const win = {
    active: false,
    once() {},
    isFocused: () => win.active,
    hookWindowMessage: (id, run) => hooks.set(id, run),
    title: (value) => hooks.get(0x86)(message(value)),
    // The order Windows uses, recorded with tests/focus-smoke.cjs.
    activate(title) {
      win.title(title)
      win.active = true
      hooks.get(0x06)(message(1))
    },
    leave() {
      win.title(0)
      hooks.get(0x06)(message(0))
      win.active = false
    },
  }
  return win
}
function message(value) {
  const wParam = Buffer.alloc(8)
  wParam.writeUInt32LE(value)
  return wParam
}

test('a window that Windows kept behind another program has no focus', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const win = fakeWindow()
  let changes = 0
  const focused = focus.trackFocus(win, () => changes++, 'win32')
  assert.equal(focused(), false)
  win.activate(0)
  assert.equal(win.isFocused(), true, 'what Electron says')
  assert.equal(focused(), false)
  // The taskbar button blinks.
  for (const title of [1, 0, 1, 0, 1, 0]) {
    win.title(title)
    t.mock.timers.tick(530)
  }
  t.mock.timers.tick(5000)
  assert.equal(focused(), false)
  assert.equal(changes, 1)
})

test('a click on the refused window brings the focus', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const win = fakeWindow()
  let changes = 0
  const focused = focus.trackFocus(win, () => changes++, 'win32')
  win.activate(0)
  win.title(1)
  t.mock.timers.tick(1600)
  assert.equal(focused(), true)
  assert.equal(changes, 2)
  win.leave()
  assert.equal(focused(), false)
})

test('an ordinary activation counts at once', () => {
  const win = fakeWindow()
  const focused = focus.trackFocus(win, undefined, 'win32')
  win.activate(1)
  assert.equal(focused(), true)
  win.leave()
  assert.equal(focused(), false)
  win.activate(1)
  assert.equal(focused(), true)
})

test('other systems keep the answer of Electron', () => {
  const focused = focus.trackFocus({ isFocused: () => true }, undefined, 'linux')
  assert.equal(focused(), true)
})
