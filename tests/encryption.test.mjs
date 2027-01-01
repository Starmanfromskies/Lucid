// End-to-end encryption of conversations: the modules of the app, a real core server and its database.
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomBytes, scryptSync } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { Worker } from 'node:worker_threads'
import { start } from '../server/index.mjs'
import { KEYS_CHANGED as SERVER_KEYS_CHANGED } from '../server/encryption.mts'
import * as c from '../src/secure/crypto.ts'
import { pictureTooLarge } from '../src/secure/pictureLimit.ts'
import { testCertificate } from './certificate.mjs'

const require = createRequire(import.meta.url)
const { decrypter } = require('../desktop/download.cjs')
const passwordKey = require('../desktop/passwordKey.cjs')

async function world(t) {
  const dir = mkdtempSync(join(tmpdir(), 'lucid-e2ee-'))
  const config = {
    DB: join(dir, 'chat.db'),
    ...testCertificate(dir),
    UPDATES: dir,
    LK_KEY: 'test',
    LK_SECRET: 'x'.repeat(32),
    LK_PORT: 1,
    HOST: '127.0.0.1',
    PORT: 0,
    MIN_FREE_BYTES: '0',
  }
  const app = start(config)
  await once(app, 'listening')
  const workers = []
  t.after(async () => {
    await Promise.all(workers.map((w) => w.terminate()))
    app.close()
    await once(app, 'close')
    rmSync(dir, { recursive: true, force: true })
  })
  async function member(username, register = true, more = {}) {
    const worker = new Worker(new URL('./encryption-member.mjs', import.meta.url), {
      workerData: { origin: 'https://127.0.0.1:' + app.address().port },
    })
    workers.push(worker)
    await once(worker, 'message')
    const open = new Map()
    worker.on('message', ({ n, result, error }) => {
      const { resolve, reject } = open.get(n)
      open.delete(n)
      error ? reject(Error(error)) : resolve(result)
    })
    let n = 0
    const person = new Proxy(
      {},
      {
        get: (_, name) =>
          name === 'then'
            ? undefined
            : (arg) =>
                new Promise((resolve, reject) => {
                  open.set(++n, { resolve, reject })
                  worker.postMessage({ n, name, arg })
                }),
      },
    )
    const { id } = await person.signIn({ username, register, ...more })
    return Object.assign(Object.create(person), { id })
  }
  return { dir, config, member }
}
const texts = (list) => list.map((m) => m.text)

test('keys, signatures and the recovery key', async () => {
  const secret = c.newSecret()
  const shown = c.formatSecret(secret)
  assert.match(shown, /^[0-9A-Z]{30}$/)
  assert.deepEqual(c.parseSecret(' ' + shown.toLowerCase().replace(/(.{4})/g, '$1 ')), secret)
  assert.equal(c.parseSecret(shown.slice(1)), null)
  assert.equal(c.parseSecret('U' + shown.slice(1)), null)

  const ada = await c.identityFrom(secret, 1)
  assert.equal((await c.identityFrom(secret, 1)).keyId, ada.keyId, 'the same key opens the account elsewhere')
  const peer = await c.readBundle(1, ada.bundle)
  assert.equal(peer.keyId, ada.keyId)
  await assert.rejects(c.readBundle(2, ada.bundle), 'a server cannot give the key to another member')
  const eve = await c.identityFrom(c.newSecret(), 1)
  await assert.rejects(c.readBundle(1, { ...ada.bundle, kem: eve.bundle.kem }), 'halves cannot be mixed')

  const signature = await c.signText(ada, 'message', 'hi')
  assert.ok(await c.verifyText(peer, 'message', 'hi', signature))
  assert.ok(!(await c.verifyText(peer, 'epoch', 'hi', signature)), 'a signature counts for one purpose')
  assert.ok(!(await c.verifyText(peer, 'message', 'ho', signature)))

  const sealed = await c.seal(peer.kem, Uint8Array.of(1, 2, 3), 'a')
  assert.deepEqual(await c.unseal(ada.kemSecret, sealed, 'a'), Uint8Array.of(1, 2, 3))
  await assert.rejects(c.unseal(ada.kemSecret, sealed, 'b'))
  await assert.rejects(c.unseal(eve.kemSecret, sealed, 'a'))
  assert.notEqual(sealed, await c.seal(peer.kem, Uint8Array.of(1, 2, 3), 'a'))

  const digits = await c.safetyNumber('aa', 'bb')
  assert.deepEqual(digits, await c.safetyNumber('bb', 'aa'))
  assert.match(digits.join(''), /^\d{60}$/)
})

test('a message hides its length and cannot be moved', async () => {
  const key = await c.messageKey(randomBytes(32))
  const short = await c.encryptJson(key, { t: 'yes' }, 'x')
  assert.equal(short.length, (await c.encryptJson(key, { t: 'perhaps tomorrow' }, 'x')).length)
  assert.deepEqual(await c.decryptJson(key, short, 'x'), { t: 'yes' })
  await assert.rejects(c.decryptJson(key, short, 'y'))
})

test('files: every size opens in the app and in the desktop download, and damage is noticed', async () => {
  const key = randomBytes(32)
  const desktop = async (bytes, size = 70000) => {
    const chunks = []
    for (let i = 0; i < bytes.length; i += size) chunks.push(bytes.subarray(i, i + size))
    const out = []
    for await (const part of Readable.from(chunks).pipe(decrypter(key.toString('base64')))) out.push(part)
    return Buffer.concat(out)
  }
  for (const size of [1, c.PIECE - 1, c.PIECE, c.PIECE + 1, 2 * c.PIECE, 2 * c.PIECE + 12345]) {
    const plain = randomBytes(size)
    const stored = Buffer.from(await (await c.encryptFile(new Blob([plain]), key)).arrayBuffer())
    assert.equal(stored.length, c.encryptedSize(size))
    assert.ok(plain.equals(Buffer.from(await c.decryptFile(stored, key))), 'app ' + size)
    assert.ok(plain.equals(await desktop(stored)), 'desktop ' + size)
  }
  const stored = Buffer.from(
    await (await c.encryptFile(new Blob([randomBytes(3 * c.PIECE)]), key)).arrayBuffer(),
  )
  const step = c.PIECE + 16
  const damaged = {
    changed: Buffer.from(stored).fill(0, 5, 9),
    'cut at a piece': stored.subarray(0, 2 * step),
    swapped: Buffer.concat([
      stored.subarray(step, 2 * step),
      stored.subarray(0, step),
      stored.subarray(2 * step),
    ]),
    extended: Buffer.concat([stored, stored.subarray(0, step)]),
  }
  for (const [name, bytes] of Object.entries(damaged)) {
    await assert.rejects(c.decryptFile(bytes, key), name)
    await assert.rejects(desktop(bytes), /damaged or changed/, name)
  }
})

test('an encrypted picture with too many pixels is refused by the app', () => {
  const png = (width, height) => {
    const b = Buffer.alloc(64)
    b.writeUInt32BE(0x89504e47, 0)
    b.writeUInt32BE(width, 16)
    b.writeUInt32BE(height, 20)
    return new Uint8Array(b)
  }
  assert.ok(pictureTooLarge('a.png', png(60000, 60000)))
  assert.ok(!pictureTooLarge('a.png', png(1920, 1080)))
  assert.ok(!pictureTooLarge('a.zip', png(60000, 60000)))
})

test('conversations between members', async (t) => {
  const { dir, config, member } = await world(t)
  const ada = await member('ada')
  const { servers } = await ada.refresh()
  const { invite } = servers[0]
  const general = servers[0].channels.find((ch) => ch.type === 'text').id
  const kai = await member('kai')
  await kai.call({ action: 'join', invite })
  // Somebody with an older app. They have no keys.
  const sam = await member('sam')
  await sam.call({ action: 'join', invite })
  await Promise.all([ada.refresh(), kai.refresh(), sam.refresh()])
  const SECRET = 'the treasure is under the old oak'

  await t.test('without keys an old app still writes openly, and keys end that', async () => {
    await ada.call({ action: 'send', channelId: general, text: 'from before' })
    const first = await ada.unlock()
    assert.deepEqual(first, { step: 'ready', unsaved: true, unlinked: false })
    await assert.rejects(ada.call({ action: 'send', channelId: general, text: 'open' }), /Update Lucid/)
    await ada.keys()
  })
  await kai.unlock()
  await Promise.all([ada.keys(), kai.keys()])

  let sent
  await t.test('a message reaches the members and the server cannot read it', async () => {
    sent = await ada.send({ channelId: general, text: SECRET })
    assert.equal(sent.text, SECRET)
    const list = await kai.read({ channelId: general })
    assert.deepEqual(texts(list), ['from before', SECRET])
    assert.deepEqual(
      list.map((m) => !!m.encrypted),
      [false, true],
    )
    // What an old app shows.
    const old = await sam.call({ action: 'messages', channelId: general })
    assert.match(old.messages[1].text, /Update Lucid to read/)
  })

  let photo, large
  const bytes = randomBytes(5000)
  const big = randomBytes(9 * 1024 * 1024)
  await t.test('attachments of both kinds', async () => {
    photo = await ada.send({
      channelId: general,
      text: 'look',
      name: 'hidden-name.png',
      bytes,
      replyTo: sent.id,
    })
    large = await ada.send({ channelId: general, text: '', name: 'hidden-film.mp4', bytes: big })
    const list = await kai.read({ channelId: general })
    const [a, b] = list.slice(-2)
    assert.deepEqual([a.file.name, a.file.size, a.replyTo], ['hidden-name.png', 5000, sent.id])
    assert.ok(bytes.equals(Buffer.from(await kai.file(a))))
    assert.ok(big.equals(Buffer.from(await kai.file(b))))
  })

  await t.test('nothing readable is stored by the server', () => {
    const files = [
      config.DB,
      config.DB + '-wal',
      ...readdirSync(join(dir, 'attachments')).map((f) => join(dir, 'attachments', f)),
    ]
    const wanted = [
      SECRET,
      'hidden-name',
      'hidden-film',
      bytes.subarray(100, 140),
      big.subarray(5e6, 5e6 + 40),
    ]
    for (const file of files) {
      const content = readFileSync(file)
      for (const text of wanted) assert.equal(content.indexOf(text), -1, file)
    }
  })

  await t.test('edits, pins, reactions and the search work on encrypted messages', async () => {
    await ada.edit({ channelId: general, message: photo, text: 'look at THIS' })
    await kai.call({ action: 'pin', messageId: photo.id })
    await kai.call({ action: 'react', messageId: photo.id, emoji: '🔥' })
    const [found] = await kai.read({ channelId: general, search: 'at this' })
    assert.equal(found.text, 'look at THIS')
    assert.ok(found.editedAt && found.pinned && found.reactions.length === 1)
    assert.ok(bytes.equals(Buffer.from(await kai.file(found))), 'the file keeps its key')
    assert.deepEqual(texts(await kai.read({ channelId: general, pinned: true })), ['look at THIS'])
    assert.equal((await kai.read({ channelId: general, search: 'hidden-film' })).length, 1)
    for (let i = 0; i < 20; i++) await ada.send({ channelId: general, text: 'needle ' + i })
    await kai.event({ type: 'messages', action: 'send', channelId: general })
    assert.equal((await kai.read({ channelId: general, search: 'needle' })).length, 20)
  })

  await t.test('a member who updates later gets the keys from somebody else', async () => {
    await sam.unlock()
    const before = await sam.read({ channelId: general })
    assert.equal(before[1].sealed, 'waiting')
    await kai.share()
    await sam.keys()
    assert.equal((await sam.read({ channelId: general }))[1].text, SECRET)
    await Promise.all([ada.keys(), kai.keys()])
    await sam.send({ channelId: general, text: 'hello from sam' })
    assert.equal((await ada.read({ channelId: general })).at(-1).text, 'hello from sam')
  })

  await t.test('a new member reads from now on, a former one no longer', async () => {
    const zoe = await member('zoe')
    await zoe.call({ action: 'join', invite })
    await zoe.refresh()
    await zoe.unlock()
    await Promise.all([ada.refresh(), kai.refresh(), sam.refresh(), ada.keys(), kai.keys(), sam.keys()])
    await ada.send({ channelId: general, text: 'welcome' })
    const list = await zoe.read({ channelId: general })
    assert.equal(list.at(-1).text, 'welcome')
    assert.equal(list[1].sealed, 'closed')
    await ada.call({ action: 'kick', serverId: servers[0].id, userId: zoe.id })
    await Promise.all([ada.refresh(), kai.refresh()])
    await ada.send({ channelId: general, text: 'without zoe' })
    const db = new DatabaseSync(config.DB, { readOnly: true })
    const last = db.prepare('SELECT id FROM epochs ORDER BY seq DESC LIMIT 1').get().id
    const readers = db.prepare('SELECT userId FROM epoch_shares WHERE epochId=? ORDER BY userId').all(last)
    db.close()
    assert.deepEqual(
      readers.map((r) => r.userId),
      [ada.id, kai.id, sam.id],
    )
  })

  await t.test('two members start an epoch at the same time', async () => {
    const { channelId } = await ada.call({
      action: 'createChannel',
      serverId: servers[0].id,
      name: 'race',
      type: 'text',
    })
    await Promise.all([ada.refresh(), kai.refresh(), sam.refresh()])
    await Promise.all([ada, kai, sam].map((p, i) => p.send({ channelId, text: 'race ' + i })))
    for (const person of [ada, kai, sam])
      assert.deepEqual(texts(await person.read({ channelId })).sort(), ['race 0', 'race 1', 'race 2'])
  })

  await t.test('a new PC opens everything with the sign-in alone', async () => {
    const laptop = await member('ada', false)
    assert.equal((await laptop.unlock()).step, 'ready')
    assert.equal((await laptop.read({ channelId: general }))[1].text, SECRET)
    // Signing out and in again on the same PC.
    await laptop.forget()
    assert.equal((await laptop.unlock()).step, 'ready')
  })

  await t.test('a lying server is noticed', async () => {
    const [target] = (await kai.read({ channelId: general })).filter((m) => m.text === SECRET)
    const lie = async (source, channelId = general) => {
      await kai.forget()
      await kai.unlock()
      await kai.tamper(source)
      try {
        return (await kai.read({ channelId })).find((m) => m.id === target.id)
      } finally {
        await kai.tamper(null)
      }
    }
    const change = (code) =>
      `if (action==='messages') { const m = answer.messages.find((m)=>m.id===${target.id}); const e = JSON.parse(m.enc); ${code}; m.enc = JSON.stringify(e) }`
    assert.equal((await lie(change(''))).text, SECRET, 'the unchanged message opens')
    assert.equal((await lie(change('m.userId = ' + sam.id))).sealed, 'broken', 'another author')
    assert.equal((await lie(change('e.c = "AAAA" + e.c.slice(4)'))).sealed, 'broken', 'another content')
    assert.equal((await lie(change('m.replyTo = 1'))).sealed, 'broken', 'another question')
    await kai.forget()
    await kai.unlock()
  })

  await t.test('a reader that the server adds secretly stops the message', async () => {
    const eve = await member('eve')
    await eve.unlock()
    const db = new DatabaseSync(config.DB)
    db.exec('PRAGMA busy_timeout=5000')
    db.prepare("INSERT INTO members VALUES(?,?,'member')").run(servers[0].id, eve.id)
    await kai.forget()
    await kai.unlock()
    await assert.rejects(
      kai.send({ channelId: general, text: 'private' }),
      (e) => e.message === SERVER_KEYS_CHANGED,
    )
    db.prepare('DELETE FROM members WHERE userId=?').run(eve.id)
    db.close()
  })

  await t.test('a swapped key of a compared contact stops messages to them', async () => {
    const { channelId } = await kai.call({ action: 'dm', userId: ada.id })
    await Promise.all([ada.refresh(), kai.refresh()])
    await kai.send({ channelId, text: 'just us' })
    assert.deepEqual(await kai.digits(ada.id), await ada.digits(kai.id))
    await kai.verify(ada.id)
    await assert.rejects(ada.replace('wrong password'), /Incorrect/)
    await ada.replace('pass word ada')
    await kai.keys()
    await assert.rejects(kai.send({ channelId, text: 'still you?' }), /safety number/)
    assert.ok((await kai.contact(ada.id)).changed)
    await kai.accept(ada.id)
    await kai.send({ channelId, text: 'welcome back' })
    const list = await ada.read({ channelId })
    assert.deepEqual(
      list.map((m) => m.sealed ?? m.text),
      ['closed', 'welcome back'],
    )
  })

  await t.test('calls need an app that encrypts', async () => {
    const voice = servers[0].channels.find((ch) => ch.type === 'voice').id
    await assert.rejects(kai.call({ action: 'voice', channelId: voice }), /Update Lucid to join/)
    assert.ok((await kai.call({ action: 'voice', channelId: voice, encrypted: true })).token)
  })
})

test('passwords and accounts', async (t) => {
  const { config, member } = await world(t)
  const admin = await member('owner')
  const { invite } = (await admin.refresh()).servers[0]
  const general = (await admin.refresh()).servers[0].channels.find((ch) => ch.type === 'text').id
  await admin.unlock()
  const user = (name) => {
    const db = new DatabaseSync(config.DB, { readOnly: true })
    const row = db.prepare('SELECT * FROM users WHERE username=?').get(name)
    db.close()
    return row
  }

  await t.test('the password never leaves the PC of a new account', async () => {
    const all = (await admin.sent()).join()
    assert.ok(!all.includes('pass word owner'))
    assert.ok(!all.includes(await admin.recovery()))
    assert.equal(user('owner').proof, 1)
    await assert.rejects(member('easy', true, { password: 'password123' }), /easy to guess/)
    await assert.rejects(member('short', true, { password: 'k3#xQ' }), /10 characters/)
  })

  await t.test('nobody gets in without the right password', async () => {
    await assert.rejects(member('owner', false, { password: 'another password' }), /Incorrect username or/)
    await assert.rejects(member('nobody', false, { password: 'another password' }), /Incorrect username or/)
    // A proof from the database is no use either: only its hash is there.
    await assert.rejects(member('owner', false, { old: true }), /Update Lucid to sign in/)
  })

  let kai
  await t.test('an account from before moves over and links its chats once', async () => {
    kai = await member('kai', true, { old: true, password: 'old pass' })
    await kai.call({ action: 'join', invite })
    await kai.refresh()
    assert.equal(user('kai').proof, 0)
    // The update finds the saved sign-in. Nobody has typed a password yet.
    assert.deepEqual(await kai.unlock(), { step: 'ready', unsaved: true, unlinked: true })
    await kai.send({ channelId: general, text: 'kai was here' })

    // Another PC signs in before that happened. Its chats open by themselves afterwards.
    const early = await member('kai', false, { password: 'old pass' })
    assert.equal(user('kai').proof, 1)
    assert.deepEqual(await early.unlock(), { step: 'recovery', password: false })
    await assert.rejects(early.send({ channelId: general, text: 'x' }), /Open your encrypted chats/)

    await assert.rejects(kai.password('wrong pass'), /Incorrect/)
    await kai.password('old pass')
    assert.equal((await kai.status()).unlinked, false)
    await early.keys()
    for (let i = 0; i < 200 && (await early.status()).step !== 'ready'; i++) await early.refresh()
    assert.equal((await early.read({ channelId: general })).at(-1).text, 'kai was here')
  })

  await t.test('a sign-in by link asks for the password once, then every PC opens the chats', async () => {
    const mira = await member('mira', true, { link: true })
    assert.deepEqual(await mira.unlock(), { step: 'ready', unsaved: true, unlinked: true })
    await assert.rejects(mira.password('not the password'))
    assert.equal((await mira.status()).unlinked, true)
    await mira.password('pass word mira')
    assert.equal((await mira.status()).unlinked, false)
    const second = await member('mira', false)
    assert.equal((await second.unlock()).step, 'ready')
    assert.equal(await second.recovery(), await mira.recovery())
  })
  await t.test('a changed password opens the chats, the old one does not', async () => {
    await assert.rejects(kai.change({ current: 'old pass', next: '1234567890' }), /easy to guess/)
    await assert.rejects(kai.change({ current: 'no no no', next: 'green tables sing' }), /Incorrect/)
    await kai.change({ current: 'old pass', next: 'green tables sing' })
    assert.equal((await kai.status()).unlinked, false)
    await assert.rejects(member('kai', false, { password: 'old pass' }), /Incorrect/)
    const fresh = await member('kai', false, { password: 'green tables sing' })
    assert.equal((await fresh.unlock()).step, 'ready')
    assert.equal((await fresh.read({ channelId: general })).at(-1).text, 'kai was here')
  })

  await t.test('a forgotten password: the recovery key or an old PC brings the chats back', async () => {
    const key = await kai.recovery()
    await admin.call({ action: 'state' })
    // What the owner does in Lucid Admin.
    const reset = (password) => {
      const db = new DatabaseSync(config.DB)
      db.exec('PRAGMA busy_timeout=5000')
      const salt = randomBytes(16).toString('hex')
      db.prepare("UPDATE users SET salt=?,hash=?,proof=0 WHERE username='kai'").run(
        salt,
        scryptSync(password, salt, 64),
      )
      db.close()
    }
    reset('temporary one')
    const fresh = await member('kai', false, { password: 'temporary one' })
    assert.deepEqual(await fresh.unlock(), { step: 'recovery', password: false })
    await assert.rejects(fresh.enter(await admin.recovery()), /not the recovery key/)
    await fresh.enter(key.toLowerCase())
    assert.equal((await fresh.read({ channelId: general })).at(-1).text, 'kai was here')
    for (let i = 0; i < 100 && (await fresh.status()).unlinked; i++) await fresh.refresh()
    const next = await member('kai', false, { password: 'temporary one' })
    assert.equal((await next.unlock()).step, 'ready', 'the new password opens the chats again')

    reset('temporary two')
    const late = await member('kai', false, { password: 'temporary two' })
    assert.equal((await late.unlock()).step, 'recovery')
    await kai.password('temporary two')
    await late.keys()
    for (let i = 0; i < 200 && (await late.status()).step !== 'ready'; i++) await late.refresh()
    assert.equal((await late.status()).step, 'ready', 'the old PC linked the new password')
  })

  await t.test('a reset on the website: the same PC only needs the new password', async () => {
    const key = await kai.recovery()
    await kai.forget()
    // The website stores a proof and ends every session.
    const { proof } = await passwordKey('kai', 'new from the site')
    const db = new DatabaseSync(config.DB)
    db.exec('PRAGMA busy_timeout=5000')
    const { id } = db.prepare("SELECT id FROM users WHERE username='kai'").get()
    const salt = randomBytes(16).toString('hex')
    db.prepare('UPDATE users SET salt=?,hash=?,proof=1 WHERE id=?').run(salt, scryptSync(proof, salt, 64), id)
    db.prepare('DELETE FROM sessions WHERE userId=?').run(id)
    db.close()
    await assert.rejects(kai.refresh())
    await assert.rejects(kai.signIn({ username: 'kai', password: 'temporary two' }), /Incorrect/)

    await kai.signIn({ username: 'kai', password: 'new from the site' })
    assert.deepEqual(await kai.unlock(), { step: 'ready', unsaved: true, unlinked: false })
    assert.equal(await kai.recovery(), key)
    assert.equal((await kai.read({ channelId: general })).at(-1).text, 'kai was here')
    const other = await member('kai', false, { password: 'new from the site' })
    assert.equal((await other.unlock()).step, 'ready', 'another PC opens with the new password alone')
  })

  await t.test('the copy on the server opens with the password only', async () => {
    const db = new DatabaseSync(config.DB, { readOnly: true })
    const { vault, userId } = db.prepare('SELECT * FROM password_vaults LIMIT 1').get()
    const { hash } = db.prepare('SELECT hash FROM users WHERE id=?').get(userId)
    db.close()
    const { proof, wrap } = await passwordKey('owner', 'pass word owner')
    const open = async (key) =>
      c.decryptJson(await c.messageKey(key), vault, 'vault\n' + userId).catch(() => null)
    assert.ok(await open(Buffer.from(wrap, 'base64')))
    assert.equal(await open(Buffer.from(proof, 'base64')), null)
    assert.equal(await open(new Uint8Array(hash).slice(0, 32)), null)
  })
})
