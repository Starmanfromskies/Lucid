// The server side of end-to-end encryption. It stores public keys, signed lists of who may read a
// conversation, and keys that are sealed for one member each. It can open none of them: the secret
// keys never leave the members' PCs. The protocol is described in API.md.
import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

type Row = Record<string, any>
type Helpers = {
  db: DatabaseSync
  get: (sql: string, ...args: any[]) => Row | undefined
  all: (sql: string, ...args: any[]) => Row[]
  run: (sql: string, ...args: any[]) => unknown
  transaction: <T>(work: () => T) => T
  id: (value: unknown) => number
  requireValue: (test: unknown, message?: string, status?: number) => void
}
type Channel = { id: number; serverId: number | null; type: string; a: number | null; b: number | null }
type Options = Helpers & {
  access: (userId: number, channelId: number) => Channel | undefined
  related: (a: number, b: number) => boolean
  /** Members whose keys or shares changed look again. */
  announce: (userIds: Set<number>) => void
}

/** What a stored attachment is called. Its real name is inside the encrypted message. */
export const ENCRYPTED_FILE = 'encrypted.bin'
/** Shown by versions of Lucid that cannot read encrypted messages. */
export const ENCRYPTED_TEXT = 'Encrypted message. Update Lucid to read it.'
/** The app makes new keys and sends again when it gets this. */
export const KEYS_CHANGED = 'The members of this conversation changed. Try again.'
export const UPDATE_TO_WRITE = 'Messages are now end-to-end encrypted. Update Lucid to send and edit them.'
export const UPDATE_TO_CALL = 'Calls are now end-to-end encrypted. Update Lucid to join.'

const MAX_MESSAGE = 32768
const MAX_RECORD = 512 * 1024
const MAX_SEALED = 2048
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
const HEX = /^[0-9a-f]{64}$/
const EPOCH = /^[0-9a-f]{32}$/

export function createEncryption(options: Options) {
  const { db, get, all, run, transaction, id, requireValue, access, related, announce } = options
  db.exec(`
    CREATE TABLE IF NOT EXISTS identity_keys (
      keyId TEXT PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
      bundle TEXT NOT NULL, createdAt INTEGER NOT NULL, current INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_identity ON identity_keys(userId) WHERE current=1;
    -- The secret of an account, locked with a key from its password that the core never sees. 'salt' is
    -- the one of the password it belongs to, so a copy for an earlier password is not handed out.
    CREATE TABLE IF NOT EXISTS password_vaults (
      userId INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE,
      salt TEXT NOT NULL, keyId TEXT NOT NULL, vault TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS epochs (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL,
      channelId INTEGER NOT NULL REFERENCES channels ON DELETE CASCADE,
      record TEXT NOT NULL, signature TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS channel_epochs ON epochs(channelId,seq);
    CREATE TABLE IF NOT EXISTS epoch_shares (
      epochId TEXT NOT NULL REFERENCES epochs(id) ON DELETE CASCADE,
      userId INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
      keyId TEXT NOT NULL, sealed TEXT NOT NULL, PRIMARY KEY(epochId,userId,keyId)
    ) WITHOUT ROWID;
    -- Members who had no key yet when the epoch began. Somebody who has the key hands it over later.
    CREATE TABLE IF NOT EXISTS epoch_waiting (
      epochId TEXT NOT NULL REFERENCES epochs(id) ON DELETE CASCADE,
      userId INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, PRIMARY KEY(userId,epochId)
    ) WITHOUT ROWID;
  `)
  if (!all('PRAGMA table_info(messages)').some((column) => column.name === 'enc'))
    db.exec('ALTER TABLE messages ADD COLUMN enc TEXT')
  if (!all('PRAGMA table_info(users)').some((column) => column.name === 'proof'))
    db.exec('ALTER TABLE users ADD COLUMN proof INTEGER NOT NULL DEFAULT 0')
  // From the sign-up on lucidapp.ir. No answer of the core contains it.
  if (!all('PRAGMA table_info(users)').some((column) => column.name === 'email'))
    db.exec('ALTER TABLE users ADD COLUMN email TEXT')

  const currentKey = (uid: number) =>
    get('SELECT keyId FROM identity_keys WHERE userId=? AND current=1', uid)?.keyId as string | undefined
  const members = (c: Channel): number[] =>
    c.type === 'dm'
      ? [c.a!, c.b!]
      : all('SELECT userId FROM members WHERE serverId=? ORDER BY userId', c.serverId).map((m) => m.userId)
  const roster = (c: Channel) => members(c).map((userId) => ({ userId, keyId: currentKey(userId) ?? null }))
  const latest = (cid: number) =>
    get('SELECT id,record,signature FROM epochs WHERE channelId=? ORDER BY seq DESC LIMIT 1', cid)
  function channel(me: number, value: unknown) {
    const c = access(me, id(value))
    requireValue(c, 'You do not have access to this conversation.', 403)
    return c!
  }

  type EpochRecord = {
    v: number
    id: string
    channelId: number
    prev: string | null
    by: [number, string]
    members: [number, string][]
    waiting: number[]
  }
  /** The list in the record is the one that everybody in the conversation has right now. */
  function matches(c: Channel, record: EpochRecord) {
    const now = roster(c)
    const keys = new Map(record.members)
    const waiting = new Set(record.waiting)
    return (
      now.length === keys.size + waiting.size &&
      now.every(({ userId, keyId }) => (keyId ? keys.get(userId) === keyId : waiting.has(userId)))
    )
  }

  function sealedKeys(value: unknown) {
    requireValue(Array.isArray(value) && value.length <= 5000)
    return (value as Row[]).map((share) => {
      const { userId, sealed } = share ?? {}
      requireValue(typeof sealed === 'string' && sealed.length <= MAX_SEALED && BASE64.test(sealed))
      return { userId: id(userId), sealed: sealed as string }
    })
  }

  return {
    hasKey: (uid: number) => !!currentKey(uid),

    vault: (me: number, salt: string) =>
      get('SELECT keyId,vault FROM password_vaults WHERE userId=? AND salt=?', me, salt) ?? null,
    storeVault(me: number, { keyId, vault }: Row, salt: string) {
      requireValue(typeof vault === 'string' && vault.length <= 1024 && BASE64.test(vault))
      requireValue(keyId === currentKey(me), 'Your encryption keys changed. Start Lucid again.', 409)
      run('INSERT OR REPLACE INTO password_vaults VALUES(?,?,?,?)', me, salt, keyId, vault)
    },

    /** Stores the public keys of an account. `allowed` confirms the password before keys are replaced. */
    async publish(me: number, body: Row, allowed: () => Promise<void>) {
      const { v, sign, kem, sig } = body.bundle ?? {}
      requireValue(
        v === 1 &&
          [sign, kem, sig].every((part) => typeof part === 'string' && BASE64.test(part)) &&
          sign.length === 44 &&
          kem.length <= 2048 &&
          sig.length <= 128,
      )
      const keyId = createHash('sha256')
        .update('lucid-key-id-v1\n' + [me, sign, kem].join('\n'))
        .digest('hex')
      if (currentKey(me) === keyId) return {}
      if (currentKey(me)) await allowed()
      transaction(() => {
        // Two PCs may start at the same time. The second one must not replace the first without asking.
        requireValue(
          body.replace === true || !currentKey(me),
          'This account already has encryption keys.',
          409,
        )
        run('UPDATE identity_keys SET current=0 WHERE userId=?', me)
        run(
          `INSERT INTO identity_keys VALUES(?,?,?,?,1) ON CONFLICT(keyId) DO UPDATE SET current=1`,
          keyId,
          me,
          JSON.stringify({ v, sign, kem, sig }),
          Date.now(),
        )
      })
      const others = new Set<number>([me])
      for (const { userId } of all(
        `SELECT userId FROM members WHERE serverId IN (SELECT serverId FROM members WHERE userId=?1)
         UNION SELECT b FROM channels WHERE a=?1 UNION SELECT a FROM channels WHERE b=?1`,
        me,
      ))
        others.add(userId)
      announce(others)
      return {}
    },

    /** Current keys by member, and older ones by their ID to check earlier messages. */
    identities(me: number, body: Row) {
      const users = (body.userIds ?? []) as unknown[]
      const keys = (body.keyIds ?? []) as unknown[]
      requireValue(Array.isArray(users) && Array.isArray(keys) && users.length + keys.length <= 500)
      const rows: Row[] = []
      for (const value of users) {
        const uid = id(value)
        // User IDs are consecutive. Nobody may walk through them.
        if (uid !== me && !related(me, uid)) continue
        const row = get('SELECT * FROM identity_keys WHERE userId=? AND current=1', uid)
        if (row) rows.push(row)
      }
      for (const value of keys) {
        requireValue(typeof value === 'string' && HEX.test(value))
        const row = get('SELECT * FROM identity_keys WHERE keyId=?', value)
        if (row) rows.push(row)
      }
      return {
        keys: rows.map((row) => ({
          userId: row.userId,
          keyId: row.keyId,
          current: !!row.current,
          bundle: JSON.parse(row.bundle),
        })),
      }
    },

    /** The newest epoch and the members, or the epochs that were asked for with the caller's own shares. */
    channelKeys(me: number, body: Row) {
      const c = channel(me, body.channelId)
      const wanted = (body.epochIds ?? []) as unknown[]
      requireValue(Array.isArray(wanted) && wanted.length <= 100)
      const view = (epoch: Row) => ({
        id: epoch.id,
        record: epoch.record,
        signature: epoch.signature,
        shares: all('SELECT keyId,sealed FROM epoch_shares WHERE epochId=? AND userId=?', epoch.id, me),
      })
      if (wanted.length) {
        const epochs = wanted.map((value) => {
          requireValue(typeof value === 'string' && EPOCH.test(value))
          return get('SELECT id,record,signature FROM epochs WHERE id=? AND channelId=?', value, c.id)
        })
        return { epochs: epochs.filter((epoch) => !!epoch).map(view) }
      }
      const epoch = latest(c.id)
      return { epochs: epoch ? [view(epoch)] : [], members: roster(c) }
    },

    createEpoch(me: number, body: Row) {
      const c = channel(me, body.channelId)
      requireValue(typeof body.record === 'string' && body.record.length <= MAX_RECORD)
      requireValue(
        typeof body.signature === 'string' && body.signature.length <= 128 && BASE64.test(body.signature),
      )
      const shares = sealedKeys(body.shares)
      let record: EpochRecord
      try {
        record = JSON.parse(body.record)
        requireValue(
          record.v === 1 &&
            EPOCH.test(record.id) &&
            record.channelId === c.id &&
            Array.isArray(record.members) &&
            Array.isArray(record.waiting) &&
            record.by[0] === me &&
            record.by[1] === currentKey(me),
        )
      } catch {
        requireValue(false)
        throw Error()
      }
      transaction(() => {
        // Of two members who start an epoch at the same time, one wins and the other uses that epoch.
        requireValue((latest(c.id)?.id ?? null) === record.prev && matches(c, record), KEYS_CHANGED, 409)
        const keys = new Map(record.members)
        requireValue(
          shares.length === keys.size &&
            new Set(shares.map((s) => s.userId)).size === shares.length &&
            shares.every((share) => keys.has(share.userId)),
        )
        run(
          'INSERT INTO epochs(id,channelId,record,signature) VALUES(?,?,?,?)',
          record.id,
          c.id,
          body.record,
          body.signature,
        )
        for (const { userId, sealed } of shares)
          run('INSERT INTO epoch_shares VALUES(?,?,?,?)', record.id, userId, keys.get(userId), sealed)
        for (const userId of record.waiting) run('INSERT INTO epoch_waiting VALUES(?,?)', record.id, userId)
      })
      return {}
    },

    /** Epochs whose key I have and somebody else still waits for, now that they have keys of their own. */
    pending(me: number) {
      const mine = currentKey(me)
      const rows = all(
        `SELECT w.epochId,w.userId,e.channelId FROM epoch_waiting w
         JOIN epochs e ON e.id=w.epochId
         JOIN epoch_shares s ON s.epochId=w.epochId AND s.userId=? AND s.keyId=?
         JOIN identity_keys k ON k.userId=w.userId AND k.current=1
         ORDER BY e.seq DESC LIMIT 200`,
        me,
        mine ?? '',
      )
      return { pending: rows.filter((row) => access(me, row.channelId) && access(row.userId, row.channelId)) }
    },

    /** Hands the key of an epoch to members who waited for it. */
    share(me: number, body: Row) {
      const c = channel(me, body.channelId)
      const shares = sealedKeys(body.shares)
      requireValue(typeof body.epochId === 'string' && EPOCH.test(body.epochId))
      requireValue(
        get('SELECT 1 FROM epochs WHERE id=? AND channelId=?', body.epochId, c.id) &&
          get('SELECT 1 FROM epoch_shares WHERE epochId=? AND userId=?', body.epochId, me),
        'Key unavailable.',
        404,
      )
      const reached = new Set<number>()
      transaction(() => {
        for (const { userId, sealed } of shares) {
          const keyId = currentKey(userId)
          const waits = get('SELECT 1 FROM epoch_waiting WHERE epochId=? AND userId=?', body.epochId, userId)
          // Somebody else may have been faster, or the member has left.
          if (!keyId || !waits || !access(userId, c.id)) continue
          run('INSERT OR IGNORE INTO epoch_shares VALUES(?,?,?,?)', body.epochId, userId, keyId, sealed)
          // The row stays away only when the member can really open the share, see `unreadable`.
          run('DELETE FROM epoch_waiting WHERE epochId=? AND userId=?', body.epochId, userId)
          reached.add(userId)
        }
      })
      if (reached.size) announce(reached)
      return {}
    },

    /** A share that does not open is thrown away, so that somebody else hands over the key again. */
    unreadable(me: number, body: Row) {
      const c = channel(me, body.channelId)
      const mine = currentKey(me)
      const epoch = get('SELECT id,record FROM epochs WHERE id=? AND channelId=?', String(body.epochId), c.id)
      // Only members who waited got theirs from somebody other than the author of the epoch.
      if (!epoch || !mine || !(JSON.parse(epoch.record) as EpochRecord).waiting.includes(me)) return {}
      transaction(() => {
        run('DELETE FROM epoch_shares WHERE epochId=? AND userId=? AND keyId=?', epoch.id, me, mine)
        run('INSERT OR IGNORE INTO epoch_waiting VALUES(?,?)', epoch.id, me)
      })
      return {}
    },

    /** Checks an encrypted message before it is stored. Returns null for an unencrypted one. */
    accept(me: number, c: Channel, body: Row): string | null {
      if (body.enc === undefined) {
        // Who can encrypt must. Nothing else would stop an old app on a second PC from sending openly.
        requireValue(!currentKey(me), UPDATE_TO_WRITE, 409)
        return null
      }
      requireValue(typeof body.enc === 'string' && body.enc.length <= MAX_MESSAGE)
      let enc: Row = {}
      try {
        enc = JSON.parse(body.enc)
      } catch {
        requireValue(false)
      }
      requireValue(
        enc?.v === 1 && EPOCH.test(enc.e) && HEX.test(enc.k) && [enc.c, enc.s].every((p) => BASE64.test(p)),
      )
      requireValue(enc.k === currentKey(me), 'Your encryption keys changed. Start Lucid again.', 409)
      const epoch = latest(c.id)
      requireValue(epoch?.id === enc.e && matches(c, JSON.parse(epoch!.record)), KEYS_CHANGED, 409)
      return body.enc
    },
  }
}
