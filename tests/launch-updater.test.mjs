import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import {
  CARD_WIDTH,
  CARD_HEIGHT,
  cardOrigin,
  isCompactUpdater,
  createLaunchUpdater,
} from '../desktop/launch-updater.cjs'
import { buildUpdate } from '../ops/delta.cjs'

function fakeChild(error = null) {
  const child = new EventEmitter()
  child.unrefCalled = false
  child.unref = () => {
    child.unrefCalled = true
  }
  queueMicrotask(() => {
    if (error) child.emit('error', error)
    else child.emit('spawn')
  })
  return child
}

test('cardOrigin computes the exact top-left coordinates of the centered 420x310 launch card', () => {
  assert.equal(CARD_WIDTH, 420)
  assert.equal(CARD_HEIGHT, 310)
  assert.deepEqual(cardOrigin({ x: 330, y: 108, width: 1260, height: 824 }), { x: 750, y: 365 })
  assert.deepEqual(cardOrigin({ x: 750, y: 365, width: 420, height: 310 }), { x: 750, y: 365 })
  assert.deepEqual(cardOrigin({ x: -1260, y: 100, width: 1260, height: 824 }), { x: -840, y: 357 })
  assert.deepEqual(cardOrigin({ x: 40, y: 20, width: 380, height: 280 }), { x: 40, y: 20 })
  assert.equal(cardOrigin(null), null)
  assert.equal(cardOrigin({ x: NaN, y: 0, width: 420, height: 310 }), null)
})

test('isCompactUpdater distinguishes compiled Update.cs executables from raw installers and missing files', (t) => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'lucid-launch-upd-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))

  // Synthetic large (> 1 MB) binary with marker near the tail (matches csc.exe layout)
  const compactTail = path.join(dir, 'compact-tail.exe')
  const tailBuf = Buffer.alloc(1024 * 1024 + 65536, 0)
  Buffer.from('LucidUpdateForm', 'ascii').copy(tailBuf, tailBuf.length - 30_000)
  fs.writeFileSync(compactTail, tailBuf)
  assert.equal(isCompactUpdater(compactTail), true)

  // Raw NSIS-style large binary without the marker
  const rawBig = path.join(dir, 'raw-nsis.exe')
  const rawBuf = Buffer.alloc(1024 * 1024 + 65536, 0x41)
  Buffer.from('NullsoftInst', 'ascii').copy(rawBuf, 4096)
  fs.writeFileSync(rawBig, rawBuf)
  assert.equal(isCompactUpdater(rawBig), false)

  // Missing or invalid paths return false cleanly
  assert.equal(isCompactUpdater(path.join(dir, 'does-not-exist.exe')), false)
  assert.equal(isCompactUpdater(''), false)
  assert.equal(isCompactUpdater(null), false)

  // Real compiled Update.cs check on Windows
  if (process.platform === 'win32') {
    const writeInst = (version, blocks) => {
      const file = path.join(dir, 'Driftcall-Setup-' + version + '.exe')
      const sizes = blocks.map(() => 65536)
      fs.writeFileSync(file, Buffer.concat(blocks.map((v, i) => Buffer.alloc(sizes[i], v))))
      fs.writeFileSync(
        file + '.blockmap',
        gzipSync(
          JSON.stringify({ version: '2', files: [{ offset: 0, sizes, checksums: blocks.map(String) }] }),
        ),
      )
      return file
    }
    writeInst('1.0.8', [1, 2, 3, 5])
    const rawTarget = writeInst('1.0.9', [1, 2, 4, 5, 3])
    const built = path.join(dir, 'built-update.exe')
    assert.equal(buildUpdate(dir, '1.0.9', built, { host: '127.0.0.1:443', pin: 'AA:BB' }), true)
    assert.equal(isCompactUpdater(built), true)
    assert.equal(isCompactUpdater(rawTarget), false)
  }
})

test('runStartupCheck exits immediately when up-to-date, offline, timed out, or on Linux', async () => {
  const events = []
  let installed = false
  let spawned = false
  let quit = false

  // Up-to-date
  const upToDate = createLaunchUpdater({
    updates: {
      check: async (ver) => {
        assert.equal(ver, '1.0.35')
        return null
      },
      install: async () => {
        installed = true
        return 'never.exe'
      },
    },
    currentVersion: '1.0.35',
    isLinux: false,
    getTempDir: () => tmpdir(),
    sendToSplash: (e) => events.push(e),
    getSplashBounds: () => ({ x: 330, y: 108, width: 1260, height: 824 }),
    spawn: () => {
      spawned = true
      return fakeChild()
    },
    quitApp: () => {
      quit = true
    },
  })
  assert.deepEqual(await upToDate.runStartupCheck({ timeoutMs: 200 }), { found: false })
  assert.deepEqual(events, [])
  assert.equal(installed, false)
  assert.equal(spawned, false)
  assert.equal(quit, false)

  // Offline / check throws
  const offline = createLaunchUpdater({
    updates: {
      check: async () => {
        throw new Error('ENOTFOUND')
      },
      install: async () => 'never.exe',
    },
    currentVersion: '1.0.35',
    isLinux: false,
    getTempDir: () => tmpdir(),
    sendToSplash: (e) => events.push(e),
    spawn: () => fakeChild(),
    quitApp: () => {
      quit = true
    },
  })
  assert.deepEqual(await offline.runStartupCheck({ timeoutMs: 200 }), { found: false })
  assert.deepEqual(events, [])

  // Slow check hits timeout quickly without unhandled rejection
  let rejectLate
  const slow = createLaunchUpdater({
    updates: {
      check: () =>
        new Promise((_, reject) => {
          rejectLate = reject
        }),
      install: async () => 'never.exe',
    },
    currentVersion: '1.0.35',
    isLinux: false,
    getTempDir: () => tmpdir(),
    sendToSplash: (e) => events.push(e),
    spawn: () => fakeChild(),
    quitApp: () => {
      quit = true
    },
  })
  const started = Date.now()
  assert.deepEqual(await slow.runStartupCheck({ timeoutMs: 40 }), { found: false })
  assert.ok(Date.now() - started < 500)
  rejectLate(new Error('late network failure'))
  await new Promise((r) => setTimeout(r, 10))
  assert.deepEqual(events, [])

  // Linux skips Windows auto-updater
  let linuxChecked = false
  const onLinux = createLaunchUpdater({
    updates: {
      check: async () => {
        linuxChecked = true
        return { version: '1.0.36', size: 1000, sha256: 'a'.repeat(64) }
      },
      install: async () => 'never.exe',
    },
    currentVersion: '1.0.35',
    isLinux: true,
  })
  assert.deepEqual(await onLinux.runStartupCheck(), { found: false })
  assert.equal(linuxChecked, false)
})

test('runStartupCheck downloads, rewinds bar, switches to installing, spawns compact updater at card coords, and quits', async () => {
  const events = []
  const timeline = []
  let spawnCall = null
  let childInstance = null
  let quitCalled = false

  const info = { version: '1.0.36', size: 123456, sha256: 'b'.repeat(64) }
  const updater = createLaunchUpdater({
    updates: {
      check: async (ver) => {
        assert.equal(ver, '1.0.35')
        return info
      },
      install: async (gotInfo, dir, onProgress) => {
        assert.equal(gotInfo, info)
        assert.equal(dir, 'C:\\Temp\\Lucid')
        onProgress(24)
        onProgress(68)
        onProgress(100)
        return 'C:\\Temp\\Lucid\\Driftcall-Setup-1.0.36.exe'
      },
    },
    currentVersion: '1.0.35',
    isLinux: false,
    pid: 4321,
    resetDelayMs: 35,
    handoffDelayMs: 25,
    detectCompactUpdater: () => true,
    getTempDir: () => 'C:\\Temp\\Lucid',
    sendToSplash: (status) => {
      events.push(status)
      timeline.push({ kind: status.stage, at: Date.now() })
    },
    getSplashBounds: () => ({ x: 330, y: 108, width: 1260, height: 824 }),
    spawn: (file, args, opts) => {
      spawnCall = { file, args, opts }
      timeline.push({ kind: 'spawn', at: Date.now() })
      childInstance = fakeChild()
      return childInstance
    },
    quitApp: () => {
      quitCalled = true
      timeline.push({ kind: 'quit', at: Date.now() })
    },
  })

  const result = await updater.runStartupCheck({ timeoutMs: 500 })
  assert.deepEqual(result, {
    found: true,
    handoff: true,
    version: '1.0.36',
    file: 'C:\\Temp\\Lucid\\Driftcall-Setup-1.0.36.exe',
    compact: true,
  })

  assert.deepEqual(events, [
    { stage: 'downloading', version: '1.0.36', percent: 0 },
    { stage: 'downloading', version: '1.0.36', percent: 24 },
    { stage: 'downloading', version: '1.0.36', percent: 68 },
    { stage: 'downloading', version: '1.0.36', percent: 100 },
    { stage: 'resetting', version: '1.0.36', percent: 0 },
    { stage: 'installing', version: '1.0.36', percent: 0 },
  ])

  const resetAt = timeline.find((e) => e.kind === 'resetting').at
  const installAt = timeline.find((e) => e.kind === 'installing').at
  const spawnAt = timeline.find((e) => e.kind === 'spawn').at
  const quitAt = timeline.find((e) => e.kind === 'quit').at
  assert.ok(installAt - resetAt >= 25, 'expected rewind delay before installing')
  assert.ok(quitAt - spawnAt >= 15, 'expected handoff delay before quit')

  assert.deepEqual(spawnCall, {
    file: 'C:\\Temp\\Lucid\\Driftcall-Setup-1.0.36.exe',
    args: ['--auto', '--wait-pid=4321', '--x=750', '--y=365'],
    opts: { detached: true, stdio: 'ignore', windowsHide: false },
  })
  assert.equal(childInstance.unrefCalled, true)
  assert.equal(quitCalled, true)
})

test('runStartupCheck runs raw full NSIS fallback silently with --updated --force-run', async () => {
  let spawnCall = null
  let quitCalled = false
  const updater = createLaunchUpdater({
    updates: {
      check: async () => ({ version: '1.0.36', size: 99999999, sha256: 'c'.repeat(64) }),
      install: async (_info, _dir, onProgress) => {
        onProgress(100)
        return 'C:\\Temp\\Driftcall-Setup-1.0.36.exe'
      },
    },
    currentVersion: '1.0.35',
    isLinux: false,
    resetDelayMs: 5,
    handoffDelayMs: 5,
    detectCompactUpdater: () => false,
    getTempDir: () => 'C:\\Temp',
    sendToSplash: () => {},
    getSplashBounds: () => ({ x: 0, y: 0, width: 1260, height: 824 }),
    spawn: (file, args, opts) => {
      spawnCall = { file, args, opts }
      return fakeChild()
    },
    quitApp: () => {
      quitCalled = true
    },
  })

  const result = await updater.runStartupCheck()
  assert.equal(result.found, true)
  assert.equal(result.handoff, true)
  assert.equal(result.compact, false)
  assert.deepEqual(spawnCall, {
    file: 'C:\\Temp\\Driftcall-Setup-1.0.36.exe',
    args: ['/S', '--updated', '--force-run'],
    opts: { detached: true, stdio: 'ignore', windowsHide: true },
  })
  assert.equal(quitCalled, true)
})

test('runStartupCheck resets splash back to idle and opens normally when download or spawn fails', async () => {
  const events = []
  let quitCalled = false

  const downloadFails = createLaunchUpdater({
    updates: {
      check: async () => ({ version: '1.0.36', size: 1000, sha256: 'd'.repeat(64) }),
      install: async (_info, _dir, onProgress) => {
        onProgress(40)
        throw new Error('Download interrupted')
      },
    },
    currentVersion: '1.0.35',
    isLinux: false,
    resetDelayMs: 5,
    handoffDelayMs: 5,
    getTempDir: () => tmpdir(),
    sendToSplash: (s) => events.push(s),
    spawn: () => fakeChild(),
    quitApp: () => {
      quitCalled = true
    },
  })

  const result = await downloadFails.runStartupCheck()
  assert.equal(result.found, false)
  assert.match(result.error.message, /Download interrupted/)
  assert.deepEqual(events, [
    { stage: 'downloading', version: '1.0.36', percent: 0 },
    { stage: 'downloading', version: '1.0.36', percent: 40 },
    { stage: 'idle' },
  ])
  assert.equal(quitCalled, false)
})

test('cancel stops handoff cleanly if splash closes during download', async () => {
  const events = []
  let spawned = false
  let quitCalled = false

  let updater
  updater = createLaunchUpdater({
    updates: {
      check: async () => ({ version: '1.0.36', size: 1000, sha256: 'e'.repeat(64) }),
      install: async (_info, _dir, onProgress) => {
        onProgress(50)
        updater.cancel()
        return 'C:\\Temp\\update.exe'
      },
    },
    currentVersion: '1.0.35',
    isLinux: false,
    resetDelayMs: 5,
    handoffDelayMs: 5,
    getTempDir: () => tmpdir(),
    sendToSplash: (s) => events.push(s),
    spawn: () => {
      spawned = true
      return fakeChild()
    },
    quitApp: () => {
      quitCalled = true
    },
  })

  const result = await updater.runStartupCheck()
  assert.deepEqual(result, { found: false })
  assert.equal(spawned, false)
  assert.equal(quitCalled, false)
})

test('startup update download aborts cleanly if progress stalls past stallTimeoutMs', async () => {
  const events = []
  let quitCalled = false
  const stalledUpdater = createLaunchUpdater({
    updates: {
      check: async () => ({ version: '1.0.44', size: 5_000_000, sha256: 'f'.repeat(64) }),
      install: () => new Promise(() => {}),
    },
    currentVersion: '1.0.43',
    isLinux: false,
    resetDelayMs: 5,
    handoffDelayMs: 5,
    getTempDir: () => tmpdir(),
    sendToSplash: (s) => events.push(s),
    spawn: () => fakeChild(),
    quitApp: () => {
      quitCalled = true
    },
  })

  const result = await stalledUpdater.runStartupCheck({ timeoutMs: 200, stallTimeoutMs: 40 })
  assert.equal(result.found, false)
  assert.equal(result.stalled, true)
  assert.equal(quitCalled, false)
  assert.deepEqual(events.at(-1), { stage: 'idle' })
})
