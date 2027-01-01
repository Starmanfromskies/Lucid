// Encrypted conversations. Every conversation has a chain of epochs. An epoch is one random key for
// exactly the members of that moment. When somebody joins, leaves or gets new keys, the next message
// starts a new epoch, so a former member cannot read on and a new one cannot read back.
// The member who starts an epoch signs the list of its readers and seals the key for each of them.
import { api } from '../api.ts'
import {
  decryptJson,
  encryptJson,
  fromBase64,
  messageKey,
  randomBytes,
  seal,
  sha256,
  signText,
  toBase64,
  toHex,
  unseal,
  utf8,
  verifyText,
  type MessageKey,
} from './crypto.ts'
import { contact, forgetCurrentKeys, myIdentity, peer, peers, requireIdentity } from './identity.ts'

/** The server's answer when the members changed after the message was encrypted. See encryption.mts. */
export const KEYS_CHANGED = 'The members of this conversation changed. Try again.'

type EpochRecord = {
  v: 1
  id: string
  channelId: number
  prev: string | null
  by: [number, string]
  at: number
  members: [number, string][]
  waiting: number[]
  // Everybody can check that they all received the same key, whoever handed it over.
  commit: string
}
type EpochView = {
  id: string
  record: string
  signature: string
  shares: { keyId: string; sealed: string }[]
}
type Roster = { userId: number; keyId: string | null }[]
type Epoch = { record: EpochRecord; raw: Uint8Array; key: MessageKey }
/** Why a message cannot be shown. */
export type Sealed =
  // Written for me before I had keys. Another member hands the key over as soon as their app is open.
  | 'waiting'
  // Written for other readers, for example before I joined.
  | 'closed'
  // Changed on the way, or signed by somebody else.
  | 'broken'
export type Payload = {
  // A random ID and the clock of the sender.
  u: string
  d: number
  t: string
  r: number | null
  f: { n: string; s: number; k: string } | null
  // The attachment of this message is older than encryption and was stored openly.
  o?: 1
}

const epochs = new Map<string, Promise<Epoch | Sealed>>()
const newest = new Map<number, Epoch>()

export function forgetConversations() {
  epochs.clear()
  newest.clear()
}
/** Keys or members changed somewhere. Opened epochs stay, everything else is asked for again. */
export async function keysAnnounced() {
  forgetCurrentKeys()
  newest.clear()
  for (const [id, epoch] of epochs) if (typeof (await epoch) === 'string') epochs.delete(id)
}

const shareContext = (epochId: string, keyId: string) => 'epoch\n' + epochId + '\n' + keyId
const commitment = async (id: string, raw: Uint8Array) =>
  toHex(await sha256(utf8('lucid-epoch-key-v1\n' + id + '\n'), raw))

async function openEpoch(channelId: number, view: EpochView): Promise<Epoch | Sealed> {
  const me = await myIdentity()
  let record: EpochRecord
  try {
    record = JSON.parse(view.record)
    const [userId, keyId] = record.by
    const listed = record.members.some(([id, key]) => id === userId && key === keyId)
    const author = await peer(userId, keyId)
    if (record.v !== 1 || record.id !== view.id || record.channelId !== channelId || !listed) return 'broken'
    if (!(await verifyText(author, 'epoch', view.record, view.signature))) return 'broken'
  } catch (error) {
    // No connection is not damage. Only the checks above may call an epoch broken.
    if (error instanceof SyntaxError || error instanceof TypeError) return 'broken'
    throw error
  }
  const waits = record.waiting.includes(me.userId)
  const mine = view.shares.find((share) => share.keyId === me.keyId)
  if (!mine) return waits ? 'waiting' : 'closed'
  try {
    const raw = await unseal(me.kemSecret, mine.sealed, shareContext(record.id, me.keyId))
    if ((await commitment(record.id, raw)) !== record.commit) throw Error()
    return { record, raw, key: await messageKey(raw) }
  } catch {
    if (!waits) return 'broken'
    void api('epochUnreadable', { channelId, epochId: record.id }).catch(() => {})
    return 'waiting'
  }
}

async function loadEpochs(channelId: number, ids: string[]) {
  const missing = [...new Set(ids)].filter((id) => !epochs.has(id))
  for (let i = 0; i < missing.length; i += 100) {
    const part = missing.slice(i, i + 100)
    const answer = api<{ epochs: EpochView[] }>('channelKeys', { channelId, epochIds: part })
    for (const id of part) {
      const opened = answer.then((found) => {
        const view = found.epochs.find((epoch) => epoch.id === id)
        return view ? openEpoch(channelId, view) : ('broken' as const)
      })
      epochs.set(id, opened)
      opened.catch(() => epochs.delete(id))
    }
  }
}

const sameReaders = (record: EpochRecord, roster: Roster) => {
  const keys = new Map(record.members)
  return (
    roster.length === keys.size + record.waiting.length &&
    roster.every(({ userId, keyId }) =>
      keyId ? keys.get(userId) === keyId : record.waiting.includes(userId),
    )
  )
}

// The members as this PC shows them. The server must not add a silent reader to the keys.
let visible: (channelId: number) => number[] | undefined = () => undefined
export const showMembers = (source: typeof visible) => (visible = source)
function differs(channelId: number, ids: number[]) {
  const shown = visible(channelId)
  return !shown || shown.length !== ids.length || ids.some((id) => !shown.includes(id))
}

/** The epoch for the next message. Starts a new one when the readers are no longer the same. */
async function writable(channelId: number): Promise<Epoch> {
  const me = requireIdentity()
  const known = newest.get(channelId)
  const readers = ({ record }: Epoch) => [...record.members.map(([id]) => id), ...record.waiting]
  if (known && !differs(channelId, readers(known))) return known
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 150 * 2 ** attempt))
    const { epochs: views, members } = await api<{ epochs: EpochView[]; members: Roster }>('channelKeys', {
      channelId,
    })
    // The list on screen follows within a moment when somebody has just joined or left.
    if (
      differs(
        channelId,
        members.map((m) => m.userId),
      )
    )
      continue
    const keys = await peers(members.map((m) => m.userId))
    if (members.some(({ userId, keyId }) => (keys.get(userId)?.keyId ?? null) !== keyId)) {
      forgetCurrentKeys()
      continue
    }
    // A contact whose compared key was replaced gets nothing until the member has looked at it.
    if (members.some(({ userId }) => contact(userId)?.stop))
      throw Error(
        'The safety number of a verified contact changed. Check it with the lock above the conversation.',
      )
    const latest = views[0]
    if (latest) {
      const opened = await openEpoch(channelId, latest)
      if (typeof opened !== 'string' && sameReaders(opened.record, members)) {
        epochs.set(latest.id, Promise.resolve(opened))
        newest.set(channelId, opened)
        return opened
      }
    }
    const raw = randomBytes(32)
    const id = toHex(randomBytes(16))
    const record: EpochRecord = {
      v: 1,
      id,
      channelId,
      prev: latest?.id ?? null,
      by: [me.userId, me.keyId],
      at: Date.now(),
      members: members.filter((m) => m.keyId).map((m) => [m.userId, m.keyId!]),
      waiting: members.filter((m) => !m.keyId).map((m) => m.userId),
      commit: await commitment(id, raw),
    }
    const text = JSON.stringify(record)
    const shares = await Promise.all(
      record.members.map(async ([userId, keyId]) => ({
        userId,
        sealed: await seal(keys.get(userId)!.kem, raw, shareContext(id, keyId)),
      })),
    )
    try {
      await api('epochCreate', {
        channelId,
        record: text,
        signature: await signText(me, 'epoch', text),
        shares,
      })
    } catch (error) {
      if ((error as Error).message === KEYS_CHANGED) continue
      throw error
    }
    const epoch = { record, raw, key: await messageKey(raw) }
    epochs.set(id, Promise.resolve(epoch))
    newest.set(channelId, epoch)
    return epoch
  }
  throw Error(KEYS_CHANGED)
}
const messageContext = (channelId: number, epochId: string, userId: number, keyId: string) =>
  ['message', channelId, epochId, userId, keyId].join('\n')

/** Encrypts and sends. `submit` runs again with fresh keys when the members changed in between. */
export async function withEncrypted<T>(
  channelId: number,
  payload: Omit<Payload, 'u' | 'd'>,
  submit: (enc: string) => Promise<T>,
): Promise<T> {
  const full: Payload = { u: toHex(randomBytes(16)), d: Date.now(), ...payload }
  for (let attempt = 0; ; attempt++) {
    const me = requireIdentity()
    const epoch = await writable(channelId)
    const context = messageContext(channelId, epoch.record.id, me.userId, me.keyId)
    const c = await encryptJson(epoch.key, full, context)
    const s = await signText(me, 'message', context + '\n' + c)
    try {
      return await submit(JSON.stringify({ v: 1, e: epoch.record.id, k: me.keyId, c, s }))
    } catch (error) {
      if ((error as Error).message !== KEYS_CHANGED || attempt >= 3) throw error
      newest.delete(channelId)
    }
  }
}

type Encrypted = { id: number; userId: number; replyTo: number | null; enc?: string }
type Envelope = { v: number; e: string; k: string; c: string; s: string }
/** Opens the messages of one page. The result has one entry for each message, undefined for open ones. */
export async function openMessages(channelId: number, rows: Encrypted[]) {
  const envelopes = rows.map((row): Envelope | 'broken' | undefined => {
    if (!row.enc) return
    try {
      const enc = JSON.parse(row.enc) as Envelope
      return enc.v === 1 ? enc : 'broken'
    } catch {
      return 'broken'
    }
  })
  // Without keys the page says what is missing instead of waiting forever.
  if (envelopes.some(Boolean)) requireIdentity()
  await loadEpochs(
    channelId,
    envelopes.flatMap((enc) => (typeof enc === 'object' ? [enc.e] : [])),
  )
  return Promise.all(
    rows.map(async (row, i): Promise<Payload | Sealed | undefined> => {
      const enc = envelopes[i]
      if (typeof enc !== 'object') return enc
      const epoch = await epochs.get(enc.e)!
      if (typeof epoch === 'string') return epoch
      // Only a reader of this epoch may have written in it, with the key that the list names.
      if (!epoch.record.members.some(([id, key]) => id === row.userId && key === enc.k)) return 'broken'
      const author = await peer(row.userId, enc.k)
      const context = messageContext(channelId, enc.e, row.userId, enc.k)
      if (!(await verifyText(author, 'message', context + '\n' + enc.c, enc.s))) return 'broken'
      try {
        const payload = (await decryptJson(epoch.key, enc.c, context)) as Payload
        // A deleted message leaves its answers without a target. Another target is a forgery.
        return row.replyTo === null || row.replyTo === payload.r ? payload : 'broken'
      } catch {
        return 'broken'
      }
    }),
  )
}
let sharing = false
let again = false
/** Hands keys to members who were written to before they had any. */
export async function shareWithWaiting() {
  if (sharing) {
    again = true
    return
  }
  sharing = true
  try {
    await myIdentity()
    for (let round = 0; round < 50; round++) {
      again = false
      const { pending } = await api<{ pending: { epochId: string; userId: number; channelId: number }[] }>(
        'epochPending',
      )
      if (!pending.length) break
      let done = 0
      const groups = new Map<string, typeof pending>()
      for (const row of pending) groups.set(row.epochId, [...(groups.get(row.epochId) ?? []), row])
      for (const [epochId, rows] of groups) {
        const { channelId } = rows[0]
        await loadEpochs(channelId, [epochId])
        const epoch = await epochs.get(epochId)!
        if (typeof epoch === 'string') continue
        // Only members that the signed list names. The server cannot ask for anybody else.
        const named = rows.filter((row) => epoch.record.waiting.includes(row.userId))
        const keys = await peers(named.map((row) => row.userId))
        const shares = []
        for (const { userId } of named) {
          const target = keys.get(userId)
          if (target)
            shares.push({
              userId,
              sealed: await seal(target.kem, epoch.raw, shareContext(epochId, target.keyId)),
            })
        }
        if (!shares.length) continue
        await api('epochShare', { channelId, epochId, shares })
        done += shares.length
      }
      if (!done) break
    }
  } catch {
    // The next start or the next announcement tries again.
  } finally {
    sharing = false
  }
  if (again) void shareWithWaiting()
}

export const fileKey = () => toBase64(randomBytes(32))
export const readFileKey = fromBase64
