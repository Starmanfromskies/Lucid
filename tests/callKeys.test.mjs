import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { createCallKeys, securityText } from '../src/callKeys.ts'
import { identityFrom, newSecret, readBundle } from '../src/secure/crypto.ts'

const times = {
  tick: 10,
  repeat: 60,
  slowest: 200,
  rotate: 30,
  change: 250,
  retire: 150,
  slow: 600,
  burst: 1000,
  perSecond: 1000,
}
const accounts = new Map()
async function account(id) {
  if (!accounts.has(id)) accounts.set(id, await identityFrom(newSecret(), id))
  return accounts.get(id)
}
const hex = (bytes) => Buffer.from(bytes).toString('hex')

/** A core and a call server that carry messages. `filter` may drop, change or multiply them. */
function room(channelId = 7) {
  const people = new Map()
  const log = []
  const net = {
    people,
    log,
    filter: (message) => [message],
    sync() {
      for (const p of people.values()) p.keys.setPresent([...people.keys()])
    },
    deliver({ from, to, data }) {
      for (const [id, p] of people)
        if (id !== from && (to === undefined || to === id)) setImmediate(() => p.keys.receive(from, data))
    },
    async join(id, options = {}) {
      const identity = await account(id)
      const p = { id, state: null, mine: null, theirs: new Map(), history: [] }
      p.keys = createCallKeys({
        me: id,
        channelId,
        identity: async () => identity,
        peer: async (other) => readBundle(other, (await account(other)).bundle),
        allowed: () => true,
        send(data, to) {
          const message = { from: id, to, data }
          log.push(message)
          for (const out of net.filter(message)) net.deliver(out)
        },
        setKey(user, slot, key) {
          const value = { slot, key: hex(key) }
          if (user === id) {
            p.mine = value
            p.history.push(value.key)
          } else p.theirs.set(user + ':' + slot, value.key)
        },
        retireKey: (user, slot) => p.theirs.delete(user + ':' + slot),
        onChange: (state) => (p.state = state),
        times,
        ...options,
      })
      people.set(id, p)
      await p.keys.start()
      net.sync()
      return p
    },
    leave(id) {
      people.get(id).keys.stop()
      people.delete(id)
      net.sync()
    },
    end() {
      for (const p of people.values()) p.keys.stop()
    },
  }
  return net
}
const hears = (a, b) => a.theirs.get(b.id + ':' + b.mine.slot) === b.mine.key
function allHear(net) {
  const list = [...net.people.values()]
  return list.every((a) => list.every((b) => a === b || hears(a, b)))
}
async function until(check, what, ms = 8000) {
  const late = Date.now() + ms
  while (!check()) {
    if (Date.now() > late) assert.fail('Timed out: ' + what)
    await sleep(10)
  }
}
const secure = (net) => allHear(net) && [...net.people.values()].every((p) => p.state.phase === 'secure')

test('everyone in a call gets a different key of everyone else, and only from them', async () => {
  const net = room()
  const a = await net.join(1)
  assert.equal(a.state.phase, 'secure', 'nobody else is there')
  await net.join(2)
  await net.join(3)
  await net.join(4)
  await until(() => secure(net), 'four people hear each other')
  assert.equal(new Set([...net.people.values()].map((p) => p.mine.key)).size, 4)
  for (const { data } of net.log) {
    assert.ok(data.length < 3800)
    for (const p of net.people.values()) {
      const raw = Buffer.from(p.mine.key, 'hex')
      assert.ok(!data.includes(raw.toString('base64').slice(0, 40)), 'no key travels readable')
    }
  }
  net.end()
})

test('the full frame fits into what the core accepts', async () => {
  const net = room(Number.MAX_SAFE_INTEGER)
  await net.join(4_000_000_001)
  await net.join(4_000_000_002)
  await until(() => secure(net), 'two people')
  const size = Math.max(
    ...net.log.map(({ to, data }) =>
      Buffer.byteLength(JSON.stringify({ type: 'callKey', channelId: Number.MAX_SAFE_INTEGER, to, data })),
    ),
  )
  assert.ok(size <= 4096, String(size))
  net.end()
})

test('after someone leaves, the others use new keys that the leaver never received', async () => {
  const net = room()
  const [a, b, c] = [await net.join(1), await net.join(2), await net.join(3)]
  await until(() => secure(net), 'three people')
  const before = [a.mine.key, b.mine.key]
  net.leave(3)
  await until(() => a.mine.key !== before[0] && b.mine.key !== before[1] && secure(net), 'new keys')
  for (const key of [a.mine.key, b.mine.key]) assert.ok(![...c.theirs.values()].includes(key))
  await until(() => ![...a.theirs.values()].includes(before[1]), 'the old key no longer opens anything')
  await sleep(200)
  assert.equal(a.history.length, 2, 'one departure makes one new key')
  net.end()
})

test('a new key is used only after the others had time to receive it', async () => {
  const net = room()
  const [a, b] = [await net.join(1), await net.join(2)]
  await net.join(3)
  await until(() => secure(net), 'three people')
  const old = a.mine.key
  // Key messages from 1 are lost, so 2 cannot have the new key yet.
  net.filter = (m) => (m.from === 1 && JSON.parse(m.data).t === 'key' ? [] : [m])
  net.leave(3)
  await sleep(120)
  assert.equal(a.mine.key, old)
  await until(() => a.mine.key !== old, 'the change does not wait forever')
  await until(() => a.state.phase === 'securing', 'and the call says so')
  net.filter = (m) => [m]
  await until(() => secure(net), 'recovers')
  assert.ok(hears(b, a))
  net.end()
})

test('lost, repeated and reordered messages only delay the keys', async () => {
  const net = room()
  let seed = 7
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const held = []
  net.filter = (m) => {
    if (random() < 0.4) return []
    if (random() < 0.3) {
      held.push(m)
      return held.length > 3 ? [held.shift(), m] : []
    }
    return random() < 0.3 ? [m, m] : [m]
  }
  for (const id of [1, 2, 3, 4, 5]) await net.join(id)
  await until(() => secure(net), 'five people on a bad line', 15000)
  net.leave(5)
  await sleep(100)
  await until(() => secure(net), 'four people after a departure', 15000)
  net.end()
})

test('a member who returns with a new session is heard again, and old messages of them do nothing', async () => {
  const net = room()
  const a = await net.join(1)
  await net.join(2)
  await until(() => secure(net), 'two people')
  const old = net.log.filter((m) => m.from === 2)
  net.leave(2)
  await sleep(50)
  const b = await net.join(2)
  await until(() => secure(net), 'back again')
  const key = b.mine.key
  for (const m of old) net.deliver({ ...m, to: 1 })
  await sleep(300)
  assert.ok(hears(a, b))
  assert.equal(a.theirs.get('2:' + b.mine.slot), key)
  assert.equal(a.state.phase, 'secure')
  // The same happens when the call server never reports that they were gone.
  const c = await net.join(2)
  await until(() => hears(a, c) && hears(c, a), 'a silent change of session')
  b.keys.stop()
  net.end()
})

test('a replayed greeting from another day cannot bring out a key for its reader', async () => {
  const first = room()
  await first.join(1)
  await first.join(2)
  await until(() => secure(first), 'the first call')
  const old = first.log.filter((m) => m.from === 2)
  first.end()
  const net = room()
  const a = await net.join(1)
  // The core plays member 2 from its records.
  a.keys.setPresent([2])
  for (const m of old) a.keys.receive(2, m.data)
  await sleep(300)
  assert.equal(a.theirs.size, 0)
  assert.equal(a.state.phase, 'securing')
  net.end()
})

test('a server that puts its own keys in place of others is refused', async () => {
  const net = room()
  const stranger = await identityFrom(newSecret(), 2)
  const a = await net.join(1)
  await net.join(2, { identity: async () => stranger })
  await until(() => a.state.failed.includes(2), 'the wrong signature is reported')
  assert.equal(a.theirs.size, 0)
  assert.equal(
    net.log.some((m) => m.from === 1 && JSON.parse(m.data).t === 'key'),
    false,
    'and gets no key',
  )
  const text = securityText(a.state, (id) => 'Member ' + id)
  assert.match(text.alert, /could not verify the encryption keys of Member 2/)
  net.end()
})

test('changed contents are refused, and the real ones still arrive', async () => {
  const net = room()
  let changed = 0
  net.filter = (m) => {
    const body = JSON.parse(m.data)
    if (body.t === 'hello' && changed < 4) {
      changed++
      return [{ ...m, data: JSON.stringify({ ...body, a: body.a + 5 }) }]
    }
    if (body.t === 'key' && changed < 8) {
      changed++
      const c = (body.c[0] === 'A' ? 'B' : 'A') + body.c.slice(1)
      return [{ ...m, data: JSON.stringify({ ...body, c }) }]
    }
    return [m]
  }
  await net.join(1)
  await net.join(2)
  await until(() => secure(net), 'the unchanged messages')
  assert.equal(changed, 8)
  net.end()
})

test('a key for one member cannot be passed on to another or used in another channel', async () => {
  const net = room()
  const a = await net.join(1)
  const [, c] = [await net.join(2), await net.join(3)]
  await until(() => secure(net), 'three people')
  const count = c.theirs.size
  for (const m of net.log.filter((m) => m.from === 1 && m.to === 2)) c.keys.receive(1, m.data)
  for (const m of net.log.filter((m) => m.from === 1)) c.keys.receive(2, m.data)
  await sleep(100)
  assert.equal(c.theirs.size, count)
  assert.ok(hears(c, a))
  const other = room(8)
  const d = await other.join(3)
  d.keys.setPresent([1])
  for (const m of net.log.filter((m) => m.from === 1)) d.keys.receive(1, m.data)
  await sleep(100)
  assert.equal(d.theirs.size, 0)
  other.end()
  net.end()
})

test('someone outside the channel gets no key, even when the servers place them in the call', async () => {
  const net = room()
  const a = await net.join(1, { allowed: (id) => id === 2 })
  const b = await net.join(2)
  const ghost = await net.join(3)
  await until(() => hears(a, b) && hears(b, a), 'the members')
  await until(() => a.state.failed.includes(3), 'the stranger is reported')
  assert.ok(![...ghost.theirs.keys()].some((k) => k.startsWith('1:')))
  net.end()
})

test('an unreachable member is reported after a while, and damaged input changes nothing', async () => {
  const net = room()
  const a = await net.join(1)
  a.keys.setPresent([2])
  for (const data of [
    '',
    'null',
    '[]',
    '{"t":"hello"}',
    '{"t":"key","s":1}',
    '{"t":"ok"}',
    'x'.repeat(9000),
    5,
  ])
    a.keys.receive(2, data)
  await until(() => a.state.slow.includes(2), 'the delay is reported')
  assert.equal(securityText(a.state, () => 'Mina').label, 'Securing')
  assert.match(securityText(a.state, () => 'Mina').alert, /Still waiting for the encryption keys of Mina/)
  net.end()
})

test('without an own identity nothing starts', async () => {
  const net = room()
  await assert.rejects(
    net.join(1, {
      identity: async () => {
        throw Error('Enter your recovery key')
      },
    }),
    /recovery key/,
  )
  assert.equal(net.log.length, 0)
  assert.equal(net.people.get(1).mine, null)
  net.end()
})

test(
  'twenty-five people joining at once stay below the frame limit of the core',
  { timeout: 90000 },
  async () => {
    const net = room()
    const sent = new Map()
    net.filter = (m) => {
      if (!sent.has(m.from)) sent.set(m.from, [])
      sent.get(m.from).push(Date.now())
      return [m]
    }
    const real = {
      times: { tick: 250, repeat: 900, slowest: 5000, rotate: 700, change: 2000, burst: 40, perSecond: 10 },
    }
    for (let id = 1; id <= 25; id++) await account(id)
    const begun = Date.now()
    await Promise.all(Array.from({ length: 25 }, (_, i) => net.join(i + 1, real)))
    await until(() => secure(net), '25 people', 40000)
    const took = Date.now() - begun
    net.leave(25)
    await sleep(1000)
    await until(() => secure(net), '24 people', 40000)
    for (const list of sent.values())
      for (const at of list)
        assert.ok(list.filter((t) => t >= at && t < at + 10000).length <= 150, 'frames in ten seconds')
    console.log('25 people had all keys after', took, 'ms')
    net.end()
  },
)
