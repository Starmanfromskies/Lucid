import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createEntitlements } from './entitlements.mts'
import { createSubscriptions, readCode } from './subscriptions.mts'

const DAY = 86400000

function setup(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2027, 0, 1) })
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(`
    CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT);
    CREATE TABLE members(serverId INTEGER, userId INTEGER, role TEXT);
    CREATE TABLE people(userId INTEGER PRIMARY KEY, joined INTEGER, vip INTEGER DEFAULT 0);
    CREATE TABLE passes(sender INTEGER, userId INTEGER PRIMARY KEY, expires INTEGER);
    INSERT INTO users VALUES(1,'ada'),(2,'kai'),(3,'sam');
    INSERT INTO members VALUES(1,1,'owner');
  `)
  const requireValue = (ok, message = 'Invalid.', status = 400) => {
    if (!ok) throw Object.assign(Error(message), { status })
  }
  const helpers = {
    db,
    get: (sql, ...a) => db.prepare(sql).get(...a),
    all: (sql, ...a) => db.prepare(sql).all(...a),
    run: (sql, ...a) => db.prepare(sql).run(...a),
    transaction(work) {
      db.exec('BEGIN')
      try {
        const result = work()
        db.exec('COMMIT')
        return result
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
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
  entitlements.updateRole({
    roleId: 'user',
    features: { 'stream.uhd4k': 'locked', 'profile.frames': 'locked' },
  })
  const subscriptions = createSubscriptions(helpers, entitlements)
  const code = (roleId = 'pro', days = 30) => subscriptions.createCodes({ roleId, days }).codes[0]
  return { db, entitlements, subscriptions, code, tick: (ms) => t.mock.timers.tick(ms) }
}

test('a code opens its role once, for its days, and access ends by itself', (t) => {
  const { db, entitlements, subscriptions, code, tick } = setup(t)
  const first = code()
  assert.match(first, /^LUCID(-[0-9A-HJKMNP-TV-Z]{5}){4}$/)
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM activation_codes').all()).includes(readCode(first)))
  assert.equal(entitlements.allowed(2, 'stream.uhd4k'), false)

  // Typed by hand: lower case, spaces instead of dashes, no prefix.
  const typed = first.toLowerCase().replace('lucid-', '').replaceAll('-', ' ')
  const result = subscriptions.redeem(2, typed)
  assert.equal(result.role.id, 'pro')
  assert.equal(result.subscriptions[0].expires, Date.now() + 30 * DAY)
  assert.equal(entitlements.userRole(2).id, 'pro')
  assert.equal(entitlements.allowed(2, 'stream.uhd4k'), true)
  assert.throws(() => subscriptions.redeem(3, first), { status: 409, message: /already been used/ })
  assert.throws(() => subscriptions.redeem(3, 'LUCID-00000-00000-00000-00000'), { status: 400 })
  assert.throws(() => subscriptions.redeem(3, { toString: () => first }), { status: 400 })
  assert.equal(entitlements.userRole(3).id, 'user')

  assert.equal(subscriptions.turned(), false)
  tick(30 * DAY - 1)
  assert.equal(subscriptions.turned(), false)
  assert.equal(entitlements.allowed(2, 'stream.uhd4k'), true)
  tick(1)
  assert.equal(entitlements.userRole(2).id, 'user')
  assert.equal(entitlements.allowed(2, 'stream.uhd4k'), false)
  assert.equal(subscriptions.turned(), true)
  assert.equal(subscriptions.turned(), false)
  assert.deepEqual(subscriptions.mine(2), [])
})

test('more of the same role extends it and a better role runs first without losing time', (t) => {
  const { entitlements, subscriptions, code, tick } = setup(t)
  const start = Date.now()
  subscriptions.redeem(2, code('plus', 30))
  subscriptions.redeem(2, code('plus', 30))
  assert.deepEqual(
    subscriptions.mine(2).map((s) => [s.role.id, s.starts, s.expires]),
    [['plus', start, start + 60 * DAY]],
  )
  tick(10 * DAY)
  subscriptions.redeem(2, code('pro', 30))
  assert.deepEqual(
    subscriptions.mine(2).map((s) => [s.role.id, s.starts, s.expires]),
    [
      ['pro', start + 10 * DAY, start + 40 * DAY],
      ['plus', start + 40 * DAY, start + 90 * DAY],
    ],
  )
  assert.equal(entitlements.userRole(2).id, 'pro')
  // Buying the lower one meanwhile adds its time at the end.
  subscriptions.redeem(2, code('plus', 5))
  assert.equal(subscriptions.mine(2)[1].expires, start + 95 * DAY)
  subscriptions.turned()
  tick(30 * DAY)
  assert.equal(subscriptions.turned(), true)
  assert.equal(entitlements.userRole(2).id, 'plus')
  // Ending the running one moves the next one up.
  subscriptions.grant(2, { roleId: 'pro', days: 7 })
  assert.equal(entitlements.userRole(2).id, 'pro')
  subscriptions.end(2, { roleId: 'pro' })
  assert.deepEqual(
    subscriptions.mine(2).map((s) => [s.role.id, s.expires]),
    [['plus', start + 95 * DAY]],
  )
  assert.throws(() => subscriptions.end(2, { roleId: 'pro' }), { status: 404 })
})

test('a permanent role keeps its place and does not waste a code', (t) => {
  const { entitlements, subscriptions, code } = setup(t)
  const plus = code('plus')
  assert.throws(() => subscriptions.redeem(1, plus), { status: 409, message: /still unused/ })
  entitlements.assignRole(2, 'vip')
  assert.throws(() => subscriptions.redeem(2, plus), { status: 409 })
  subscriptions.redeem(3, plus)
  assert.equal(entitlements.userRole(3).id, 'plus')
  entitlements.assignRole(3, 'vip')
  assert.equal(entitlements.userRole(3).id, 'vip')
  entitlements.assignRole(3, 'user')
  assert.equal(entitlements.userRole(3).id, 'plus')
})

test('codes can be cancelled, are limited, and protect their role from deletion', (t) => {
  const { entitlements, subscriptions } = setup(t)
  const role = entitlements.createRole({ name: 'Gold', priority: 60 })
  const { codes } = subscriptions.createCodes({ roleId: role.id, days: 365, count: 3, note: 'Shop' })
  assert.equal(new Set(codes).size, 3)
  assert.throws(() => entitlements.deleteRole({ roleId: role.id }), { status: 409 })
  const [last, , first] = subscriptions.listCodes()
  assert.equal(last.note, 'Shop')
  assert.ok(codes[2].endsWith(last.hint))
  assert.ok(!('hash' in last))
  subscriptions.redeem(2, codes[0])
  subscriptions.revokeCode({ codeId: last.id })
  assert.throws(() => subscriptions.redeem(3, codes[2]), { status: 400 })
  assert.throws(() => subscriptions.revokeCode({ codeId: first.id }), { status: 409 })
  subscriptions.revokeCode({ codeId: last.id - 1 })
  assert.throws(() => entitlements.deleteRole({ roleId: role.id }), { message: /subscriptions/ })
  subscriptions.end(2, { roleId: role.id })
  assert.equal(entitlements.deleteRole({ roleId: role.id }), 'Gold')
  for (const bad of [
    { roleId: 'founder', days: 30 },
    { roleId: 'user', days: 30 },
    { roleId: 'pro', days: 0 },
    { roleId: 'pro', days: 1.5 },
    { roleId: 'pro', days: 30, count: 201 },
  ])
    assert.throws(() => subscriptions.createCodes(bad), { status: 400 }, JSON.stringify(bad))
})
