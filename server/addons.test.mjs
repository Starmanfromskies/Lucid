import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createEntitlements } from './entitlements.mts'
import { createSubscriptions } from './subscriptions.mts'
import { createAddons, isAudio, readSpotifyTrack } from './addons.mts'
import { DEFAULT_ROLES } from './features.mjs'

// Ada founded this Lucid and owns server 1. Kai is a co-founder and admin there, Sam an ordinary member.
const [ADA, KAI, SAM] = [1, 2, 3]
const ROOM = 11

function setup(t, config = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2027, 0, 1) })
  const dir = mkdtempSync(join(tmpdir(), 'lucid-addons-'))
  const db = new DatabaseSync(':memory:')
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT);
    CREATE TABLE servers(id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE members(serverId INTEGER, userId INTEGER, role TEXT);
    CREATE TABLE people(userId INTEGER PRIMARY KEY, joined INTEGER, vip INTEGER DEFAULT 0);
    CREATE TABLE passes(sender INTEGER, userId INTEGER PRIMARY KEY, expires INTEGER);
    INSERT INTO users VALUES(1,'ada'),(2,'kai'),(3,'sam');
    INSERT INTO servers VALUES(1,'Hangout'),(2,'Other');
    INSERT INTO members VALUES(1,1,'owner'),(1,2,'admin'),(1,3,'member'),(2,2,'owner');
  `)
  const requireValue = (ok, message = 'Invalid.', status = 400) => {
    if (!ok) throw Object.assign(Error(message), { status })
  }
  const get = (sql, ...a) => db.prepare(sql).get(...a)
  const helpers = {
    db,
    get,
    all: (sql, ...a) => db.prepare(sql).all(...a),
    run: (sql, ...a) => db.prepare(sql).run(...a),
    transaction: (work) => work(),
    text(value, max = 80, min = 1) {
      requireValue(typeof value === 'string' && value.trim().length >= min && value.trim().length <= max)
      return value.trim()
    },
    id(value) {
      requireValue(Number.isSafeInteger(value) && value > 0)
      return value
    },
    requireValue,
  }
  const entitlements = createEntitlements(helpers)
  createSubscriptions(helpers, entitlements)
  entitlements.assignRole(KAI, 'co-founder')
  const inside = new Set([ADA, KAI, SAM])
  let changes = 0
  const member = (uid, sid) => get('SELECT role FROM members WHERE userId=? AND serverId=?', uid, sid)?.role
  const addons = createAddons({
    ...helpers,
    entitlements,
    folder: join(dir, 'music'),
    config: { MIN_FREE_BYTES: 0, ...config },
    member,
    access: (uid, cid) =>
      cid === ROOM && member(uid, 1) ? { id: ROOM, serverId: 1, type: 'voice' } : undefined,
    owner: () => ADA,
    inRoom: (uid) => inside.has(uid),
    changed: () => changes++,
  })
  t.after(() => {
    addons.close()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  async function song(title, seconds = 60, uid = ADA) {
    const bytes = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(2045)])
    const upload = await addons.reserve(uid, { serverId: 1, title, duration: seconds * 1000 }, bytes.length)
    writeFileSync(upload.path, bytes)
    const { trackId } = await upload.finish()
    upload.release()
    return trackId
  }
  return {
    addons,
    entitlements,
    inside,
    song,
    dir,
    changes: () => changes,
    install: (uid, addon, installed = true, serverId = 1) =>
      addons.install(uid, { serverId, addon, installed }),
    play: (uid, op, more = {}) => addons.control(uid, { channelId: ROOM, op, ...more }),
    now: () => addons.player(ROOM),
  }
}
const track = {
  id: '4uLU6hMCjMI75M1A2tKUQC',
  kind: 'track',
  title: 'A song',
  artist: 'Someone',
  album: 'An album',
  cover: 'https://i.scdn.co/image/ab67616d0000b2735755e164993798e0c9ef7d7a',
  duration: 200000,
}

test('only Founder and Co-Founder start with the add-ons', () => {
  for (const role of DEFAULT_ROLES)
    for (const key of ['addons.musicBot', 'addons.spotify'])
      assert.equal(
        role.features[key],
        ['founder', 'co-founder'].includes(role.id) ? 'enabled' : 'locked',
        role.id + ' ' + key,
      )
})

test('installing needs the feature and an admin, removing needs an admin only', async (t) => {
  const { addons, entitlements, install, song, dir } = setup(t)
  await assert.rejects(install(SAM, 'music'), /Administrator/)
  await assert.rejects(install(ADA, 'chess'), /Unknown add-on/)
  await assert.rejects(install(ADA, 'constructor'), /Unknown add-on/)
  await assert.rejects(song('Too early'), /not installed/)
  await install(ADA, 'music')
  await install(KAI, 'spotify')
  const state = { ownerId: ADA, servers: [{ id: 1, channels: [{ id: ROOM }] }], users: [] }
  assert.deepEqual(
    addons.decorate(ADA, state).servers[0].addons.map((a) => [a.id, a.installedBy]),
    [
      ['music', ADA],
      ['spotify', KAI],
    ],
  )
  await song('One')
  assert.equal(readdirSync(join(dir, 'music')).length, 1)
  entitlements.setUserOverrides(KAI, { feature: 'addons.musicBot', state: 'disabled' })
  await assert.rejects(install(KAI, 'music', true, 2), /currently unavailable/)
  await install(KAI, 'music', false)
  assert.equal(readdirSync(join(dir, 'music')).length, 0)
  assert.equal(addons.library(ADA, { serverId: 1 }).tracks.length, 0)
})

test('the queue follows the clock, pauses, seeks, skips and repeats', async (t) => {
  const { install, song, play, now, changes } = setup(t)
  await install(ADA, 'music')
  const [a, b] = [await song('A', 60), await song('B', 30)]
  assert.throws(() => play(ADA, 'pause'), /Nothing is playing/)
  play(ADA, 'add', { trackId: a })
  play(KAI, 'add', { trackId: b })
  assert.equal(now().current.title, 'A')
  assert.equal(now().startedAt, Date.now() + 700)
  assert.equal(now().timer, undefined)
  t.mock.timers.tick(20700)
  play(ADA, 'pause')
  assert.deepEqual([now().startedAt, now().position], [null, 20000])
  // A paused song never runs out.
  t.mock.timers.tick(3600000)
  assert.equal(now().current.title, 'A')
  play(ADA, 'seek', { position: 50000 })
  assert.equal(now().position, 50000)
  assert.throws(() => play(ADA, 'seek', { position: 60000 }), /inside the song/)
  play(ADA, 'resume')
  play(ADA, 'repeat', { on: true })
  const before = changes()
  t.mock.timers.tick(10900)
  assert.equal(now().current.title, 'B')
  assert.equal(changes(), before + 1)
  assert.deepEqual(
    now().queue.map((q) => q.title),
    ['A'],
  )
  // A second press for a song that has already changed does nothing.
  const { id } = now().current
  play(ADA, 'skip', { itemId: id })
  play(KAI, 'skip', { itemId: id })
  assert.equal(now().current.title, 'A')
  play(ADA, 'repeat', { on: false })
  t.mock.timers.tick(61000)
  assert.equal(now(), undefined)
})

test('members without the feature listen but cannot control, and nobody controls from outside', async (t) => {
  const { addons, entitlements, install, song, play, inside } = setup(t)
  await install(ADA, 'music')
  const id = await song('A')
  assert.throws(() => play(SAM, 'add', { trackId: id }), /locked for your role/)
  await assert.rejects(song('Mine', 60, SAM), /locked for your role/)
  assert.equal(addons.file(SAM, id).size, 2048)
  assert.throws(() => addons.file(4, id), { status: 404 })
  assert.throws(() => addons.library(4, { serverId: 1 }), { status: 403 })
  assert.throws(() => addons.library(ADA, { serverId: 2 }), { status: 403 })
  inside.delete(KAI)
  assert.throws(() => play(KAI, 'add', { trackId: id }), /Join this voice room/)
  assert.throws(() => addons.control(ADA, { channelId: 99, op: 'add', trackId: id }), /voice room/)
  entitlements.setUserOverrides(SAM, { feature: 'addons.musicBot', state: 'enabled' })
  play(SAM, 'add', { trackId: id })
  assert.equal(addons.player(ROOM).current.userId, SAM)
})

test('deleting a song stops it, and only its owner or an admin may delete it', async (t) => {
  const { addons, entitlements, install, song, play, now } = setup(t)
  await install(ADA, 'music')
  entitlements.setUserOverrides(SAM, { feature: 'addons.musicBot', state: 'enabled' })
  const [a, b, c] = [await song('A'), await song('B'), await song('C', 60, SAM)]
  for (const trackId of [a, b, a, c]) play(ADA, 'add', { trackId })
  await assert.rejects(addons.deleteTrack(SAM, { trackId: a }), /Only an admin/)
  await addons.deleteTrack(ADA, { trackId: a })
  assert.deepEqual([now().current.title, ...now().queue.map((q) => q.title)], ['B', 'C'])
  await addons.deleteTrack(SAM, { trackId: c })
  await addons.deleteTrack(KAI, { trackId: b })
  assert.equal(now(), undefined)
})

test('uploads are limited by type, size and the quota of the server', async (t) => {
  const { addons, install, dir } = setup(t, { MUSIC_QUOTA_BYTES: 5000 })
  await install(ADA, 'music')
  const meta = { serverId: 1, title: 'X', duration: 60000 }
  await assert.rejects(addons.reserve(ADA, meta, 100), /up to 64 MB/)
  await assert.rejects(addons.reserve(ADA, { ...meta, duration: 4 * 3600000 }, 2048), /three hours/)
  await assert.rejects(addons.reserve(ADA, null, 2048))
  const upload = await addons.reserve(ADA, meta, 3000)
  await assert.rejects(addons.reserve(ADA, meta, 3000), /full/)
  writeFileSync(upload.path, '<html>' + 'x'.repeat(2994))
  await assert.rejects(upload.finish(), /Choose an MP3/)
  upload.release()
  upload.release()
  ;(await addons.reserve(ADA, meta, 3000)).release()
  assert.ok(existsSync(join(dir, 'music')))
  assert.ok(isAudio(Buffer.from('fffb9064000000000000000000000000', 'hex')))
  assert.ok(isAudio(Buffer.from('OggS\0\0\0\0\0\0\0\0\0\0\0\0')))
  assert.ok(!isAudio(Buffer.from('MZ\0\0\0\0\0\0\0\0\0\0\0\0\0\0')))
  assert.ok(!isAudio(Buffer.from('RIFF\0\0\0\0AVI \0\0\0\0')))
})

test('Spotify is led by one person and never overlaps the music bot', async (t) => {
  const { addons, install, song, play, now } = setup(t)
  assert.throws(() => play(ADA, 'spotify', { track }), /not installed/)
  await install(ADA, 'spotify')
  await install(ADA, 'music')
  assert.throws(() => play(SAM, 'spotify', { track }), /locked for your role/)
  play(ADA, 'spotify', { track, position: 5000, playing: true })
  assert.equal(now().startedAt, Date.now() - 5000)
  assert.deepEqual([now().leader, now().track.title], [ADA, 'A song'])
  assert.throws(() => play(KAI, 'spotify', { track }), /already sharing/)
  const id = await song('A')
  assert.throws(() => play(ADA, 'add', { trackId: id }), /Stop listening/)
  assert.throws(() => play(SAM, 'stop'), /person sharing/)
  play(KAI, 'stop')
  assert.equal(now(), undefined)
  play(ADA, 'add', { trackId: id })
  assert.throws(() => play(ADA, 'spotify', { track }), /Stop the music bot/)
  assert.equal(
    addons.sweep(() => [SAM]),
    false,
  )
})

test('an empty room and a missing leader end the player after a grace period', async (t) => {
  const { addons, install, song, play, now } = setup(t)
  await install(ADA, 'music')
  await install(ADA, 'spotify')
  play(ADA, 'spotify', { track })
  addons.sweep(() => [KAI])
  t.mock.timers.tick(20000)
  assert.equal(
    addons.sweep(() => [KAI, ADA]),
    false,
  )
  addons.sweep(() => [KAI])
  t.mock.timers.tick(25000)
  assert.equal(
    addons.sweep(() => [KAI]),
    true,
  )
  assert.equal(now(), undefined)
  play(ADA, 'add', { trackId: await song('Long', 600) })
  addons.sweep(() => [])
  t.mock.timers.tick(25000)
  assert.equal(
    addons.sweep(() => []),
    true,
  )
})

test('shared Spotify data is checked, and only the Lucid owner sets the Client ID', (t) => {
  const { addons } = setup(t)
  assert.deepEqual(readSpotifyTrack({ ...track, extra: 1 }), track)
  assert.equal(readSpotifyTrack({ ...track, cover: 'https://evil.example/x.png' }).cover, '')
  assert.equal(readSpotifyTrack({ ...track, title: ' a\nb ' }).title, 'a b')
  for (const bad of [
    null,
    {},
    { ...track, id: '../x' },
    { ...track, title: '' },
    { ...track, duration: 'x' },
  ])
    assert.equal(readSpotifyTrack(bad), null)
  assert.equal(addons.listening(SAM, track), undefined)
  assert.equal(addons.listening(ADA, { ...track, position: 1000 }).startedAt, Date.now() - 1000)
  assert.throws(() => addons.setSpotifyApp(KAI, { clientId: 'a'.repeat(32) }), /Only the Lucid owner/)
  assert.throws(() => addons.setSpotifyApp(ADA, { clientId: 'not-an-id' }), /32 letters/)
  addons.setSpotifyApp(ADA, { clientId: 'A'.repeat(32) })
  const view = (uid) => addons.decorate(uid, { ownerId: ADA, servers: [], users: [] }).spotifyClientId
  assert.equal(view(KAI), 'a'.repeat(32))
  assert.equal(view(SAM), undefined)
})
