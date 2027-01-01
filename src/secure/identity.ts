// Who I am and who the others are. The secret stays on this PC, encrypted by Windows or the desktop
// keyring. The public keys of others are remembered at first sight, so a server that hands out a
// different key later is noticed.
import { api } from '../api.ts'
import {
  formatSecret,
  identityFrom,
  newSecret,
  parseSecret,
  readBundle,
  safetyNumber,
  type Identity,
  type Peer,
  type PublicBundle,
} from './crypto.ts'
import {
  derivePassword,
  forgetPassword,
  heldPassword,
  lockSecret,
  openSecret,
  passwordProblem,
  type PasswordKey,
} from './password.ts'

export type EncryptionStatus =
  | { step: 'starting'; problem?: string }
  // The account has keys, but not on this PC. `password` means that the password opens them.
  | { step: 'recovery'; password: boolean }
  // `unlinked` means that the password does not open the chats on another PC yet. `unsaved` reminds
  // the member once of the recovery key.
  | { step: 'ready'; unsaved: boolean; unlinked: boolean }
// `stop` holds messages back: a key that the member had compared is no longer the one in use.
type Contact = { key: string; verified?: boolean; changed?: boolean; stop?: boolean }
type KeyRow = { userId: number; keyId: string; current: boolean; bundle: PublicBundle }

let me = 0
let username = ''
let legacy = false
let run = 0
let secret: Uint8Array | null = null
let identity: Identity | null = null
let status: EncryptionStatus = { step: 'starting' }
let contacts: Record<string, Contact> = {}
// Public keys by member while nothing has changed, and every key by its ID.
const current = new Map<number, Promise<Peer>>()
const byKey = new Map<string, Peer>()
let waiting: ((identity: Identity) => void)[] = []
const watchers = new Set<() => void>()
let version = 0

export function watchEncryption(watch: () => void) {
  watchers.add(watch)
  return () => void watchers.delete(watch)
}
export const encryptionVersion = () => version
export const encryptionStatus = () => status
function changed(next = status) {
  status = next
  version++
  for (const watch of watchers) watch()
}

const contactsKey = () => 'lucid:contacts:' + me
const savedKey = () => 'lucid:recovery-saved:' + me
function storeContacts() {
  localStorage.setItem(contactsKey(), JSON.stringify(contacts))
  changed()
}

const fetchKeys = async (query: { userIds?: number[]; keyIds?: string[] }) =>
  (await api<{ keys: KeyRow[] }>('identities', query)).keys

/** Starts once per signed-in account. Waits for the network as long as it takes. */
export async function startEncryption(userId: number, name: string) {
  if (me === userId) return
  reset()
  me = userId
  username = name
  const own = ++run
  try {
    contacts = JSON.parse(localStorage.getItem(contactsKey()) ?? '{}')
  } catch {
    contacts = {}
  }
  for (let attempt = 0; own === run; attempt++) {
    try {
      return await begin(own)
    } catch (error) {
      if (own !== run) return
      changed({
        step: 'starting',
        problem: error instanceof Error ? error.message : 'Encryption could not start.',
      })
      await new Promise((resolve) => setTimeout(resolve, Math.min(30000, 2000 * 2 ** attempt)))
    }
  }
}

/** Forgets everything in memory. The key stays on this PC for the next sign-in. */
export function stopEncryption() {
  forgetPassword()
  reset()
}
function reset() {
  run++
  me = 0
  secret = identity = null
  contacts = {}
  current.clear()
  byKey.clear()
  waiting = []
  changed({ step: 'starting' })
}

type Account = { legacy: boolean; vault: { keyId: string; vault: string } | null }

async function begin(own: number): Promise<void> {
  const [stored, rows, account] = await Promise.all([
    window.drift.encryptionKey?.load(me),
    fetchKeys({ userIds: [me] }),
    api<Account>('vault'),
  ])
  if (own !== run) return
  const published = rows.find((row) => row.userId === me)
  const password = heldPassword(username)
  const fits = async (value: Uint8Array | null) => {
    const mine = value && (await identityFrom(value, me))
    return mine && (!published || published.keyId === mine.keyId) ? { value: value!, mine } : null
  }
  const found =
    (await fits(stored?.secret ? parseSecret(stored.secret) : null)) ??
    (password && account.vault ? await fits(await openSecret(password.wrap, account.vault.vault, me)) : null)
  if (own !== run) return
  if (found) {
    if (!published) await api('identitySet', { bundle: found.mine.bundle })
    return ready(own, found.value, found.mine, account)
  }
  if (published) {
    // The password helps only if the server has a copy for it that was not tried a moment ago.
    changed({ step: 'recovery', password: !!account.vault && !password })
    // A locked keyring may still open and hand over the key.
    if (stored?.locked)
      void window.drift.encryptionKey?.load(me, true).then((late) => {
        if (own === run && status.step === 'recovery' && late.secret) void begin(own).catch(() => {})
      })
    return
  }
  // A new account, or the first start with encryption. A second PC that does the same at this moment
  // gets a refusal and then starts over with the keys of the first.
  const fresh = newSecret()
  const mine = await identityFrom(fresh, me)
  await api('identitySet', { bundle: mine.bundle })
  return ready(own, fresh, mine, account)
}

async function ready(own: number, value: Uint8Array, mine: Identity, account: Account) {
  // The next start finds it here, without the password.
  await window.drift.encryptionKey?.save(me, formatSecret(value)).catch(() => false)
  if (own !== run) return
  secret = value
  identity = mine
  legacy = account.legacy
  changed({
    step: 'ready',
    unsaved: localStorage.getItem(savedKey()) !== mine.keyId,
    unlinked: account.vault?.keyId !== mine.keyId,
  })
  const list = waiting
  waiting = []
  for (const resolve of list) resolve(mine)
  const password = heldPassword(username)
  if (password && status.step === 'ready' && status.unlinked)
    // Without this copy everything works here. The member is asked for the password later.
    await link(own, password).catch((error) => console.warn('Chat key:', error))
  if (own === run) forgetPassword()
}

/** Leaves a copy of my secret on the server that only this password opens. */
async function link(own: number, key: PasswordKey, password?: string) {
  const mine = requireIdentity()
  const vault = await lockSecret(key.wrap, secret!, me)
  await api('vaultSet', { proof: key.proof, password, keyId: mine.keyId, vault })
  if (own !== run || status.step !== 'ready') return
  legacy = false
  changed({ ...status, unlinked: false })
}

/** The member typed the password: opens the chats on this PC, or links a PC that has them already. */
export async function enterPassword(password: string) {
  const own = run
  const key = await derivePassword(username, password)
  if (own !== run) return
  if (identity) return link(own, key, legacy ? password : undefined)
  const { vault } = await api<Account>('vault')
  const value = vault && (await openSecret(key.wrap, vault.vault, me))
  if (own !== run) return
  if (!value) throw Error('Incorrect password.')
  await accept(own, value)
}

/** Opens the account on this PC with the recovery key. Throws when it belongs to other keys. */
export async function enterRecoveryKey(text: string) {
  const own = run
  const value = parseSecret(text)
  if (!value) throw Error('A recovery key has 30 letters and digits. Check it and try again.')
  await accept(own, value)
  recoveryKeySaved()
}
async function accept(own: number, value: Uint8Array) {
  const mine = await identityFrom(value, me)
  const [rows, account] = await Promise.all([fetchKeys({ userIds: [me] }), api<Account>('vault')])
  if (own !== run) return
  if (rows.find((row) => row.userId === me)?.keyId !== mine.keyId)
    throw Error('This is not the recovery key of this account.')
  await ready(own, value, mine, account)
}

/** When nothing opens the old key anymore. Earlier encrypted messages stay closed for good. */
export async function replaceIdentity(password: string) {
  const own = run
  const key = await derivePassword(username, password)
  const account = await api<Account>('vault')
  const value = newSecret()
  const mine = await identityFrom(value, me)
  await api('identitySet', {
    bundle: mine.bundle,
    replace: true,
    proof: key.proof,
    password: account.legacy ? password : undefined,
  })
  if (own !== run) return
  await ready(own, value, mine, { ...account, vault: null })
  await link(own, key, account.legacy ? password : undefined)
}

/** Changes the password and locks the secret with the new one in the same step. */
export async function changePassword(current: string, next: string) {
  const problem = passwordProblem(username, next)
  if (problem) throw Error(problem)
  const own = run
  const [before, after, account] = await Promise.all([
    derivePassword(username, current),
    derivePassword(username, next),
    api<Account>('vault'),
  ])
  // A PC whose chats are still closed opens the copy first, or it would be lost with the old password.
  const value = secret ?? (account.vault && (await openSecret(before.wrap, account.vault.vault, me)))
  const mine = value && (await identityFrom(value, me))
  await api('password', {
    proof: before.proof,
    current: account.legacy ? current : undefined,
    nextProof: after.proof,
    ...(value && mine ? { keyId: mine.keyId, vault: await lockSecret(after.wrap, value, me) } : {}),
  })
  if (own === run && value && mine)
    await ready(own, value, mine, { legacy: false, vault: { keyId: mine.keyId, vault: '' } })
}

/** Another PC of this account may have left its copy of the secret a moment ago. */
export function retryEncryption() {
  if (status.step === 'recovery') void begin(run).catch(() => {})
  else if (status.step === 'ready' && status.unlinked) {
    const own = run
    void api<Account>('vault').then(
      ({ vault }) => {
        if (own === run && status.step === 'ready' && vault?.keyId === identity?.keyId)
          changed({ ...status, unlinked: false })
      },
      () => {},
    )
  }
}

export const recoveryKey = () => (secret ? formatSecret(secret) : '')
export function recoveryKeySaved() {
  if (!identity || status.step !== 'ready') return
  localStorage.setItem(savedKey(), identity.keyId)
  changed({ ...status, unsaved: false })
}

/** My own keys. Waits until this PC has them. */
export function myIdentity(): Promise<Identity> {
  return identity ? Promise.resolve(identity) : new Promise((resolve) => waiting.push(resolve))
}
/** Like `myIdentity`, but explains at once why writing is not possible yet. */
export function requireIdentity(): Identity {
  if (identity) return identity
  if (status.step === 'recovery')
    throw Error('Open your encrypted chats on this PC first. Use the button at the top of the window.')
  const problem = status.step === 'starting' && status.problem
  throw Error(problem || 'Encryption is still starting. Try again in a moment.')
}

// ---- Others ----

async function read(row: KeyRow) {
  const known = byKey.get(row.keyId)
  if (known?.userId === row.userId) return known
  const peer = await readBundle(row.userId, row.bundle)
  if (peer.keyId !== row.keyId) throw Error('Damaged encryption key.')
  byKey.set(peer.keyId, peer)
  return peer
}

function remember({ userId, keyId }: Peer) {
  const contact = contacts[userId]
  if (contact?.key === keyId) return
  contacts[userId] = contact
    ? { key: keyId, changed: true, stop: !!contact.verified || !!contact.stop }
    : { key: keyId }
  storeContacts()
}

/** Loads the current keys of several members with one request. Members without keys are left out. */
export async function peers(userIds: number[]): Promise<Map<number, Peer>> {
  const missing = [...new Set(userIds)].filter((id) => !current.has(id))
  for (let i = 0; i < missing.length; i += 500) {
    const part = missing.slice(i, i + 500)
    const rows = await fetchKeys({ userIds: part })
    for (const row of rows) {
      if (!part.includes(row.userId)) continue
      const peer = await read(row)
      remember(peer)
      current.set(row.userId, Promise.resolve(peer))
    }
  }
  const found = new Map<number, Peer>()
  for (const id of userIds) {
    const peer = await current.get(id)
    if (peer) found.set(id, peer)
  }
  return found
}

/** One member, with their current key or with an earlier one by its ID. */
export async function peer(userId: number, keyId?: string): Promise<Peer> {
  if (keyId) {
    const known = byKey.get(keyId)
    if (known?.userId === userId) return known
    const row = (await fetchKeys({ keyIds: [keyId] }))[0]
    if (row?.userId !== userId || row.keyId !== keyId) throw Error('Unknown encryption key.')
    return read(row)
  }
  const found = (await peers([userId])).get(userId)
  if (!found) throw Error('This member has to update Lucid first.')
  return found
}

/** The server announced new keys somewhere. They are read again when they are needed. */
export const forgetCurrentKeys = () => {
  current.clear()
  retryEncryption()
}

export const contact = (userId: number): Contact | undefined => contacts[userId]
export function setVerified(userId: number, verified: boolean) {
  const known = contacts[userId]
  if (!known) return
  contacts[userId] = { key: known.key, verified }
  storeContacts()
}
export function acceptChangedKey(userId: number) {
  setVerified(userId, false)
}
export const safetyNumberWith = async (userId: number) =>
  safetyNumber(requireIdentity().keyId, (await peer(userId)).keyId)
