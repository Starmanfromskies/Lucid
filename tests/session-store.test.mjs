import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createSessionStore, storageMode } from '../desktop/session-store.cjs'
import * as linux from '../desktop/linux.cjs'

function place(t) {
  const root = mkdtempSync(join(tmpdir(), 'lucid-session-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return { root, file: join(root, 'account.bin') }
}

// A GNOME keyring that answers only after open(), like the one an automatic login leaves locked.
// Every synchronous call fails the test, because in Electron it would freeze the whole client.
function keyring({ locked = false, prefix = 'v11' } = {}) {
  let answer
  const opened = locked ? new Promise((resolve) => (answer = resolve)) : Promise.resolve(true)
  const frozen = () => assert.fail('A synchronous keyring call freezes Lucid')
  return {
    open: () => answer(true),
    dismiss: () => answer(false),
    getSelectedStorageBackend: () => 'gnome_libsecret',
    isEncryptionAvailable: frozen,
    encryptString: frozen,
    decryptString: frozen,
    isAsyncEncryptionAvailable: () => opened,
    encryptStringAsync: async (text) => ((await opened) ? Buffer.from(prefix + text) : assert.fail()),
    decryptStringAsync: async (data) => {
      await opened
      if (data.subarray(0, 3).toString() !== 'v11') throw Error('Wrong key')
      return { shouldReEncrypt: false, result: data.subarray(3).toString() }
    },
  }
}
const make = (file, storage, extra) =>
  createSessionStore({ file, storage, linux, lockedAfterMs: 30, saveWaitMs: 30, ...extra })

test('an open keyring restores the saved session at once', async (t) => {
  const { root, file } = place(t)
  const store = make(file, keyring())
  assert.deepEqual(await store.start(), { token: '', locked: false })
  await store.save('first')
  assert.equal(readFileSync(file, 'utf8'), 'v11first')
  assert.deepEqual(readdirSync(root), ['account.bin'], 'No temporary file is left behind')
  assert.deepEqual(await make(file, keyring()).start(), { token: 'first', locked: false })
  await store.save('')
  assert.equal(existsSync(file), false)
})

test('a locked keyring never delays startup and signs in after it opens', async (t) => {
  const { file } = place(t)
  writeFileSync(file, 'v11saved')
  const storage = keyring({ locked: true })
  const store = make(file, storage)
  assert.deepEqual(await store.start(), { token: '', locked: true })
  // A reload of the page asks again while the first request is still open.
  assert.deepEqual(await store.start(), { token: '', locked: true })
  const waiting = store.wait()
  storage.open()
  assert.equal(await waiting, 'saved')
  assert.equal(await store.wait(), 'saved')
})

test('a dismissed keyring prompt keeps the saved session for the next launch', async (t) => {
  const { file } = place(t)
  writeFileSync(file, 'v11saved')
  const storage = keyring({ locked: true })
  const store = make(file, storage)
  assert.equal((await store.start()).locked, true)
  const waiting = store.wait()
  storage.dismiss()
  assert.equal(await waiting, '')
  assert.equal(readFileSync(file, 'utf8'), 'v11saved')
})

test('signing in by hand wins over the locked session and is saved when the keyring opens', async (t) => {
  const { file } = place(t)
  writeFileSync(file, 'v11old')
  const storage = keyring({ locked: true })
  const store = make(file, storage)
  await store.start()
  const waiting = store.wait()
  await store.save('new')
  assert.equal(existsSync(file), false, 'The replaced session must not come back on the next launch')
  storage.open()
  assert.equal(await waiting, '')
  await sleep(5)
  assert.equal(readFileSync(file, 'utf8'), 'v11new')
})

test('signing out while the keyring is locked drops the pending save and read', async (t) => {
  const { file } = place(t)
  const storage = keyring({ locked: true })
  const store = make(file, storage)
  await store.save('gone')
  await store.save('')
  storage.open()
  await sleep(5)
  assert.equal(existsSync(file), false)

  writeFileSync(file, 'v11saved')
  const other = keyring({ locked: true })
  const next = make(file, other)
  await next.start()
  const waiting = next.wait()
  next.clear()
  other.open()
  assert.equal(await waiting, '')
  assert.equal(existsSync(file), false)
})

test('a session is never written with the built-in key or without a keyring', async (t) => {
  const { file } = place(t)
  await make(file, keyring({ prefix: 'v10' })).save('secret')
  assert.equal(existsSync(file), false)
  const none = { getSelectedStorageBackend: () => 'basic_text' }
  assert.equal(storageMode(linux, none), 'none')
  const store = make(file, none)
  await store.save('secret')
  assert.equal(existsSync(file), false)
  assert.deepEqual(await store.start(), { token: '', locked: false })
})

test('a damaged saved session opens the sign-in screen', async (t) => {
  const { file } = place(t)
  writeFileSync(file, 'v12broken')
  assert.deepEqual(await make(file, keyring()).start(), { token: '', locked: false })
})

test('Windows and KWallet keep the existing storage calls', async (t) => {
  const { file } = place(t)
  const storage = {
    getSelectedStorageBackend: () => 'kwallet6',
    isEncryptionAvailable: () => true,
    encryptString: (text) => Buffer.from('sync:' + text),
    decryptString: (data) => data.toString().slice(5),
  }
  assert.equal(storageMode(linux, storage), 'sync')
  assert.equal(storageMode(null, {}), 'sync')
  for (const platform of [linux, null]) {
    const store = createSessionStore({ file, storage, linux: platform })
    await store.save('token')
    assert.equal(readFileSync(file, 'utf8'), 'sync:token')
    assert.deepEqual(await store.start(), { token: 'token', locked: false })
    store.clear()
  }
})
