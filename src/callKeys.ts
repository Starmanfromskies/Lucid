// Hands the keys of a call from member to member, so that no server can listen. Each member makes one
// key pair for this call only and one random key for everything they send. The core only carries the
// messages. They are signed with the account keys, see src/secure, and nothing of this is ever stored,
// so a recorded call stays closed, also for someone who gets hold of an account later.
//
//   hello  my key pair for this call, signed
//   key    my sending key, encrypted for the key pair of one member and signed
//   ok     that key arrived
//
// The core may drop, repeat, reorder or replace messages. It can only stop people from hearing each
// other with that. Nobody ever falls back to sound or pictures without encryption.
import {
  fromBase64,
  kemPair,
  randomBytes,
  seal,
  signText,
  toBase64,
  unseal,
  verifyText,
  type Identity,
  type Peer,
} from './secure/crypto.ts'

/** Keys that the media worker holds for each member. */
export const KEY_SLOTS = 16
/** The core accepts frames of 4096 bytes. The rest of a frame needs less than 200. */
const MAX_DATA = 3800

export type CallSecurity = {
  /** `secure` once everyone in the call has the keys of everyone else. */
  phase: 'starting' | 'securing' | 'secure'
  /** The keys of these members are still on their way. */
  waiting: number[]
  /** Part of `waiting`, for longer than usual. */
  slow: number[]
  /** The keys of these members could not be verified. They stay silent. */
  failed: number[]
}

type Member = {
  session: string
  publicKey: Uint8Array
  spelled: string
  at: number
  verify: Peer
  /** Numbers of their keys that arrived, and the highest one. */
  seen: Set<number>
  top: number
  /** Numbers of my keys that they have. */
  has: Set<number>
  given: Map<number, Promise<string>>
}
type Retry = { since: number; next: number; tries: number; given: number; greeted: number }
type SendingKey = { index: number; raw: Uint8Array }

type Options = {
  me: number
  channelId: number
  identity: () => Promise<Identity>
  /** The keys of a member as this PC knows them. Throws if there are none to trust. */
  peer: (userId: number) => Promise<Peer>
  /** Whether this member belongs to the channel. Nobody else gets a key, whatever a server says. */
  allowed: (userId: number) => boolean
  /** Sends through the chat socket. May lose messages. */
  send: (data: string, to?: number) => void
  /** Hands a key to the media worker. For `me` it is used for sending from now on. */
  setKey: (userId: number, slot: number, key: Uint8Array) => unknown
  /** Makes an earlier key of someone else useless. */
  retireKey: (userId: number, slot: number) => unknown
  onChange: (state: CallSecurity) => void
  times?: Partial<typeof TIMES>
}

const TIMES = {
  tick: 250,
  /** The first repeat. Each following one waits longer, up to `slowest`. */
  repeat: 900,
  slowest: 5000,
  /** People often leave together, and one new key is enough for all of them. */
  rotate: 700,
  /** How long everyone else has to receive a new key before it is used. */
  change: 2000,
  /** Sound in flight still needs the previous key. */
  retire: 8000,
  slow: 12000,
  /** The core closes a socket after 200 frames in ten seconds, and the chat needs some too. */
  burst: 40,
  perSecond: 10,
}

const isIndex = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0
const isSession = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9+/=]{16,40}$/.test(s)

export function createCallKeys(options: Options) {
  const { me, channelId, allowed, send } = options
  const times = { ...TIMES, ...options.times }
  const session = toBase64(randomBytes(18))
  const pair = kemPair()
  const members = new Map<number, Member>()
  const retries = new Map<number, Retry>()
  const failed = new Set<number>()
  let present = new Set<number>()
  let identity: Identity | undefined
  let hello: { s: string; k: string; a: number; g: string } | undefined
  let active: SendingKey = { index: 0, raw: randomBytes(32) }
  let coming: SendingKey | undefined
  // Everyone who may hold the key that is in use. A new one is needed when they leave.
  const holders = new Set<number>()
  let stopped = false
  let shown = ''
  const timers = new Set<ReturnType<typeof setTimeout>>()
  let rotation: ReturnType<typeof setTimeout> | undefined
  let change: ReturnType<typeof setTimeout> | undefined

  function later(job: () => void, ms: number) {
    const timer = setTimeout(() => {
      timers.delete(timer)
      if (!stopped) job()
    }, ms)
    timers.add(timer)
    return timer
  }
  function cancel(timer?: ReturnType<typeof setTimeout>) {
    clearTimeout(timer)
    if (timer) timers.delete(timer)
  }

  // ---- Sending, slowly enough for the core ----

  let budget = times.burst
  let counted = Date.now()
  const outbox = new Map<string, { data: string; to?: number }>()
  function post(name: string, message: unknown, to?: number) {
    const data = JSON.stringify(message)
    if (data.length > MAX_DATA) throw Error('Call key message too long.')
    // A newer message of the same kind replaces one that has not left yet.
    outbox.set(name + ' ' + (to ?? ''), { data, to })
    flush()
  }
  function flush() {
    const now = Date.now()
    budget = Math.min(times.burst, budget + ((now - counted) / 1000) * times.perSecond)
    counted = now
    for (const [name, { data, to }] of outbox) {
      if (budget < 1) return
      budget--
      outbox.delete(name)
      send(data, to)
    }
  }

  // ---- Messages ----

  const helloText = (from: number, s: string, k: string, a: number) => [channelId, from, s, k, a].join('\n')
  const keyText = (from: number, to: number, s: string, p: string, n: number) =>
    ['call-key', channelId, from, to, s, p, n].join('\n')

  /** `ask` tells them that their key is missing here. `r` names the session of theirs that I know. */
  function greet(to?: number, ask = false) {
    if (!hello) return
    const known = to === undefined ? undefined : members.get(to)?.session
    post('hello', { t: 'hello', ...hello, ...(known ? { r: known } : {}), ...(ask ? { q: 1 } : {}) }, to)
  }

  async function seals(to: number, member: Member, key: SendingKey) {
    const text = keyText(me, to, session, member.session, key.index)
    const c = await seal(member.publicKey, key.raw, text)
    const g = await signText(identity!, 'call-key', text + '\n' + c)
    return JSON.stringify({ t: 'key', s: session, p: member.session, n: key.index, c, g })
  }
  /** Sends the keys that this member has not confirmed. */
  async function give(to: number) {
    const member = members.get(to)
    if (!member || !identity || !present.has(to) || !allowed(to)) return
    for (const key of coming ? [active, coming] : [active]) {
      if (member.has.has(key.index)) continue
      if (key === active) holders.add(to)
      let sealed = member.given.get(key.index)
      if (!sealed) member.given.set(key.index, (sealed = seals(to, member, key)))
      const message = JSON.parse(await sealed)
      if (stopped || members.get(to) !== member) return
      post('key' + key.index, message, to)
    }
  }

  async function onHello(from: number, m: any) {
    if (!isSession(m.s) || typeof m.k !== 'string' || !isIndex(m.a) || typeof m.g !== 'string') return
    let member = members.get(from)
    if (member?.session !== m.s || member?.spelled !== m.k) {
      // An old greeting that the core kept must not push out the call of today.
      if (member && m.a <= member.at) return
      let verify: Peer
      try {
        verify = await options.peer(from)
        if (!(await verifyText(verify, 'call-hello', helloText(from, m.s, m.k, m.a), m.g))) throw Error()
      } catch {
        // Keys that worked before stay in use. Anyone could send this in their name.
        if (!member) failed.add(from)
        return
      }
      if (stopped) return
      member = {
        session: m.s,
        publicKey: fromBase64(m.k),
        spelled: m.k,
        at: m.a,
        verify,
        seen: new Set(),
        top: -1,
        has: new Set(),
        given: new Map(),
      }
      members.set(from, member)
      failed.delete(from)
    } else if (m.q && due(from, 'given')) member?.has.clear()
    if (m.r !== session && due(from, 'greeted')) greet(from, lacks(from))
    await give(from)
  }

  async function onKey(from: number, m: any) {
    const member = members.get(from)
    // Without their greeting this key cannot be checked. The next round asks for both.
    if (!member || member.session !== m.s || m.p !== session || !isIndex(m.n)) return
    if (typeof m.c !== 'string' || typeof m.g !== 'string') return
    const confirm = () => post('ok' + m.n, { t: 'ok', s: session, p: m.s, n: m.n }, from)
    if (member.seen.has(m.n)) return confirm()
    // An earlier key that arrives late would take the place of a current one.
    if (m.n < member.top - 1 || m.n > member.top + 1000) return
    const text = keyText(from, me, m.s, session, m.n)
    try {
      if (!(await verifyText(member.verify, 'call-key', text + '\n' + m.c, m.g))) throw Error()
      const raw = await unseal(pair.secretKey, m.c, text)
      if (raw.length !== 32) throw Error()
      if (stopped || members.get(from) !== member) return
      await options.setKey(from, m.n % KEY_SLOTS, raw)
      raw.fill(0)
    } catch {
      if (!member.seen.size) failed.add(from)
      return
    }
    failed.delete(from)
    member.seen.add(m.n)
    const before = member.top
    member.top = Math.max(member.top, m.n)
    if (before >= 0 && before < m.n)
      later(() => {
        if (members.get(from) === member) void options.retireKey(from, before % KEY_SLOTS)
      }, times.retire)
    confirm()
  }

  function onOk(from: number, m: any) {
    const member = members.get(from)
    if (!member || member.session !== m.s || m.p !== session || !isIndex(m.n)) return
    member.has.add(m.n)
    if (coming && m.n === coming.index && everyoneHas(coming.index)) void switchKey()
  }

  // ---- A new key after someone left ----

  const everyoneHas = (index: number) => [...present].every((id) => members.get(id)?.has.has(index))
  async function switchKey() {
    cancel(change)
    if (!coming) return
    active.raw.fill(0)
    active = coming
    coming = undefined
    holders.clear()
    for (const [id, member] of members) if (member.given.has(active.index)) holders.add(id)
    await options.setKey(me, active.index % KEY_SLOTS, active.raw)
  }
  function rotate() {
    rotation = undefined
    void inOrder(async () => {
      await switchKey()
      coming = { index: active.index + 1, raw: randomBytes(32) }
      if (!present.size) return switchKey()
      change = later(() => void inOrder(switchKey), times.change)
      await Promise.all([...present].map(give))
    })
  }

  // ---- Repeating ----

  function retry(id: number) {
    let entry = retries.get(id)
    if (!entry) {
      entry = { since: Date.now(), next: Date.now() + times.repeat, tries: 0, given: 0, greeted: 0 }
      retries.set(id, entry)
    }
    return entry
  }
  /** Answers to one member are limited, so nobody can make us send without end. */
  function due(id: number, what: 'given' | 'greeted') {
    const entry = retry(id)
    if (Date.now() - entry[what] < times.repeat / 2) return false
    entry[what] = Date.now()
    return true
  }
  const lacks = (id: number) => !members.get(id)?.seen.size
  const missing = (id: number) => lacks(id) || !members.get(id)!.has.has(active.index)
  function tick() {
    flush()
    const now = Date.now()
    for (const id of present) {
      const entry = retry(id)
      const open = missing(id) || (coming && !members.get(id)?.has.has(coming.index))
      if (!open) {
        entry.tries = 0
        entry.since = now
        entry.next = now + times.repeat
        continue
      }
      if (now < entry.next) continue
      entry.next = now + Math.min(times.slowest, times.repeat * 1.6 ** ++entry.tries)
      if (lacks(id)) greet(id, true)
      void inOrder(() => give(id))
    }
    report()
  }

  function report() {
    if (stopped) return
    const now = Date.now()
    // Someone who joined the server a moment ago may not be in the member list of this PC yet.
    const refused = (id: number) => failed.has(id) || (!allowed(id) && now - retry(id).since > times.slow / 4)
    const waiting = [...present].filter((id) => !refused(id) && missing(id))
    const state: CallSecurity = {
      phase: !hello ? 'starting' : waiting.length ? 'securing' : 'secure',
      waiting,
      slow: waiting.filter((id) => now - retry(id).since > times.slow),
      failed: [...present].filter(refused),
    }
    const text = JSON.stringify(state)
    if (text === shown) return
    shown = text
    options.onChange(state)
  }

  // Everything that changes keys runs one after the other.
  let chain: Promise<unknown> = Promise.resolve()
  let queued = 0
  function inOrder(job: () => unknown) {
    queued++
    return (chain = chain
      .then(() => (stopped ? undefined : job()))
      .catch((e) => console.warn('Call keys:', e instanceof Error ? e.message : e))
      .finally(() => {
        queued--
        report()
      }))
  }
  const timer = setInterval(tick, times.tick)

  return {
    session,
    /** Resolves once the own key is in place. Only then may anything be sent in the call. */
    async start() {
      identity = await options.identity()
      const k = toBase64(pair.publicKey)
      const a = Date.now()
      const g = await signText(identity, 'call-hello', helloText(me, session, k, a))
      if (stopped) return
      await options.setKey(me, active.index, active.raw)
      hello = { s: session, k, a, g }
      greet()
      report()
    },
    /** A message from the chat socket. The core vouches for `from`, and the signature proves it. */
    receive(from: number, data: unknown) {
      if (stopped || from === me || !Number.isSafeInteger(from) || typeof data !== 'string') return
      if (data.length > MAX_DATA || queued > 400 || !allowed(from)) return
      let m: any
      try {
        m = JSON.parse(data)
      } catch {
        return
      }
      if (m?.t === 'hello') void inOrder(() => onHello(from, m))
      else if (m?.t === 'key') void inOrder(() => onKey(from, m))
      else if (m?.t === 'ok') void inOrder(() => onOk(from, m))
    },
    /** Everyone else who is in the call right now, as the call server reports it. */
    setPresent(ids: number[]) {
      const next = new Set(ids.filter((id) => id !== me))
      const gone = [...present].filter((id) => !next.has(id))
      const fresh = [...next].filter((id) => !present.has(id))
      present = next
      if (stopped) return
      for (const id of gone) {
        const member = members.get(id)
        members.delete(id)
        retries.delete(id)
        failed.delete(id)
        for (const n of member ? [member.top, member.top - 1] : [])
          if (n >= 0) void inOrder(() => options.retireKey(id, n % KEY_SLOTS))
        if (holders.delete(id) || member?.given.size) {
          cancel(rotation)
          rotation = later(rotate, times.rotate)
        }
      }
      // Their greeting can arrive before the call server mentions them.
      for (const id of fresh) if (members.has(id)) void inOrder(() => give(id))
      report()
    },
    /** The chat socket is back. Messages may have been lost. */
    announce() {
      for (const entry of retries.values()) entry.next = entry.tries = 0
      greet()
    },
    /** Forgets every key. */
    stop() {
      stopped = true
      clearInterval(timer)
      for (const each of timers) clearTimeout(each)
      outbox.clear()
      members.clear()
      active.raw.fill(0)
      coming?.raw.fill(0)
      pair.secretKey.fill(0)
    },
  }
}
export type CallKeys = ReturnType<typeof createCallKeys>

/** What the call view says about the encryption. `alert` is undefined while there is nothing to do. */
export function securityText(state: CallSecurity, nameOf: (userId: number) => string) {
  const names = (ids: number[]) => {
    const list = ids.slice(0, 3).map(nameOf)
    const more = ids.length - list.length
    if (more) list.push(more + ' more')
    return list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list.at(-1) : (list[0] ?? '')
  }
  const { phase, waiting, slow, failed } = state
  const alert = failed.length
    ? `Lucid could not verify the encryption keys of ${names(failed)}. You cannot hear or see each other, and nothing was sent unprotected.`
    : slow.length
      ? `Still waiting for the encryption keys of ${names(slow)}. You cannot hear or see each other until they arrive.`
      : undefined
  if (phase !== 'secure')
    return {
      label: 'Securing',
      detail: waiting.length
        ? 'Exchanging keys with ' + names(waiting) + '.'
        : 'Preparing the keys of this call.',
      alert,
    }
  return {
    label: 'Encrypted',
    detail:
      'End-to-end encrypted. Only the people in this call can hear and see it. Lucid and its servers cannot.',
    alert,
  }
}
