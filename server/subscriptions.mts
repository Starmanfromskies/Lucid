// Timed subscriptions and the single-use codes that start them.
// Only the server decides who has a subscription. A client sends a code, never a role or a date.
import { createHash, randomInt } from 'node:crypto'
import { DEFAULT_ROLE_ID, FOUNDER_ROLE_ID } from './features.mjs'
import type { RoleBadgeInfo } from './features.mjs'
import type { Entitlements } from './entitlements.mts'
import type { Row, StoreContext } from './types.d.mts'

const DAY = 86400000
const MAX_DAYS = 3660
// Crockford's base32 without I, L, O and U. Twenty characters hold 100 random bits.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const LENGTH = 20

const schema = `
CREATE TABLE IF NOT EXISTS subscriptions (
  userId INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  roleId TEXT NOT NULL REFERENCES app_roles(id),
  starts INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  source TEXT NOT NULL,
  PRIMARY KEY(userId, roleId)
);
CREATE TABLE IF NOT EXISTS activation_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hash TEXT NOT NULL UNIQUE,
  hint TEXT NOT NULL,
  roleId TEXT NOT NULL,
  days INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL,
  usedBy INTEGER REFERENCES users ON DELETE SET NULL,
  usedAt INTEGER,
  revokedAt INTEGER
);
`

export type Subscription = { role: RoleBadgeInfo; starts: number; expires: number }

function newCode() {
  let code = ''
  for (let i = 0; i < LENGTH; i++) code += ALPHABET[randomInt(ALPHABET.length)]
  return code
}
export const showCode = (code: string) => 'LUCID-' + code.match(/.{5}/g)!.join('-')
/** Accepts lower case, missing dashes and the look-alikes O, I and L. */
export function readCode(value: unknown) {
  if (typeof value !== 'string' || value.length > 64) return ''
  const code = value
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/^LUCID/, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
  return code.length === LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : ''
}
// The codes are random and long, so a plain digest cannot be reversed by guessing.
const digest = (code: string) => createHash('sha256').update(code).digest('hex')

export function createSubscriptions(
  { db, get, all, run, transaction, id, text, requireValue }: StoreContext,
  entitlements: Entitlements,
) {
  db.exec(schema)

  function sellable(value: unknown) {
    const role = entitlements.getRole(text(value, 48, 1))
    requireValue(role, 'Role not found.', 404)
    requireValue(
      role!.id !== DEFAULT_ROLE_ID && role!.id !== FOUNDER_ROLE_ID,
      'Choose a role other than User or Founder.',
    )
    return role!
  }
  function wholeDays(value: unknown) {
    const days = Number(value)
    requireValue(
      Number.isInteger(days) && days >= 1 && days <= MAX_DAYS,
      `Choose 1 to ${MAX_DAYS} whole days.`,
    )
    return days
  }

  /**
   * Adds time to one role and lays out everything this account still has left, highest role first.
   * A better role starts at once and the time left on the others continues after it, so nobody
   * loses time they already have.
   */
  function add(uid: number, roleId: string, ms: number, source: string, now = Date.now()) {
    const left = new Map<string, { ms: number; source: string }>()
    for (const row of all('SELECT * FROM subscriptions WHERE userId=? AND expires>?', uid, now))
      left.set(row.roleId, { ms: row.expires - Math.max(row.starts, now), source: row.source })
    if (ms) left.set(roleId, { ms: (left.get(roleId)?.ms ?? 0) + ms, source })
    const priority = (key: string) => entitlements.getRole(key)?.priority ?? 0
    const order = [...left].sort((a, b) => priority(b[0]) - priority(a[0]) || a[0].localeCompare(b[0]))
    let at = now
    for (const [key, part] of order) {
      const kept = get('SELECT starts,expires FROM subscriptions WHERE userId=? AND roleId=?', uid, key)
      const running = at === now && kept && kept.starts <= now && kept.expires > now
      run(
        'INSERT OR REPLACE INTO subscriptions(userId,roleId,starts,expires,source) VALUES(?,?,?,?,?)',
        uid,
        key,
        running ? kept.starts : at,
        at + part.ms,
        part.source,
      )
      at += part.ms
    }
  }

  /** What the account itself may see: the running subscription and those that follow it. */
  function mine(uid: number, now = Date.now()): Subscription[] {
    return all(
      'SELECT roleId,starts,expires FROM subscriptions WHERE userId=? AND expires>? ORDER BY starts',
      uid,
      now,
    ).flatMap((row) => {
      const role = entitlements.roleBadge(entitlements.getRole(row.roleId))
      return role ? [{ role, starts: row.starts, expires: row.expires }] : []
    })
  }

  function redeem(uid: number, value: unknown) {
    const code = readCode(value)
    const invalid = 'This code is not valid. Check it and try again.'
    requireValue(code, invalid)
    return transaction(() => {
      const row = get('SELECT * FROM activation_codes WHERE hash=?', digest(code))
      requireValue(row && !row.revokedAt, invalid)
      requireValue(!row.usedAt, 'This code has already been used.', 409)
      const role = entitlements.getRole(row.roleId)!
      const fixed = entitlements.getRole(entitlements.permanentRoleId(uid))
      requireValue(
        !fixed || fixed.priority < role.priority,
        `Your ${fixed?.name} role already covers ${role.name}. The code is still unused.`,
        409,
      )
      run('UPDATE activation_codes SET usedBy=?,usedAt=? WHERE id=?', uid, Date.now(), row.id)
      add(uid, role.id, row.days * DAY, 'code ' + row.id)
      return { role: entitlements.roleBadge(role), days: row.days, subscriptions: mine(uid) }
    })
  }

  function grant(userId: unknown, body: Row) {
    const uid = id(userId)
    const role = sellable(body.roleId)
    const days = wholeDays(body.days)
    transaction(() => add(uid, role.id, days * DAY, 'admin'))
    return `${role.name} for ${days} days`
  }
  function end(userId: unknown, body: Row) {
    const uid = id(userId)
    const roleId = text(body.roleId, 48, 1)
    transaction(() => {
      const removed = run('DELETE FROM subscriptions WHERE userId=? AND roleId=?', uid, roleId)
      requireValue(removed.changes, 'This account has no such subscription.', 404)
      // The remaining ones move up.
      add(uid, roleId, 0, '')
    })
    return entitlements.getRole(roleId)?.name ?? roleId
  }

  function createCodes(body: Row) {
    const role = sellable(body.roleId)
    const days = wholeDays(body.days)
    const count = Number(body.count ?? 1)
    requireValue(Number.isInteger(count) && count >= 1 && count <= 200, 'Create 1 to 200 codes at once.')
    const note = body.note == null ? '' : text(body.note, 80, 0)
    const codes = Array.from({ length: count }, newCode)
    transaction(() => {
      for (const code of codes)
        run(
          'INSERT INTO activation_codes(hash,hint,roleId,days,note,created) VALUES(?,?,?,?,?,?)',
          digest(code),
          code.slice(-5),
          role.id,
          days,
          note,
          Date.now(),
        )
    })
    // The full codes exist only in this answer. The database keeps their digests.
    return { codes: codes.map(showCode), summary: `${count} × ${role.name}, ${days} days` }
  }
  function revokeCode(body: Row) {
    const removed = run(
      'UPDATE activation_codes SET revokedAt=? WHERE id=? AND usedAt IS NULL AND revokedAt IS NULL',
      Date.now(),
      id(body.codeId),
    )
    requireValue(removed.changes, 'This code is already used or cancelled.', 409)
  }
  function listCodes() {
    return all(
      `SELECT c.id,c.hint,c.roleId,c.days,c.note,c.created,c.usedAt,c.revokedAt,c.usedBy,u.username
       FROM activation_codes c LEFT JOIN users u ON u.id=c.usedBy ORDER BY c.id DESC LIMIT 1000`,
    )
  }
  /** Every account's subscriptions for the owner panel, including those that ended. */
  function byUser() {
    const map = new Map<number, Row[]>()
    for (const row of all('SELECT userId,roleId,starts,expires,source FROM subscriptions ORDER BY starts')) {
      const { userId, ...rest } = row
      map.set(userId, [...(map.get(userId) ?? []), rest])
    }
    return map
  }

  // Access depends on the clock, so nothing has to be written when time runs out.
  // Clients still need to hear about it.
  let checked = Date.now()
  function turned(now = Date.now()) {
    const row = get(
      `SELECT EXISTS(SELECT 1 FROM subscriptions WHERE (expires>? AND expires<=?) OR (starts>? AND starts<=?))
         OR EXISTS(SELECT 1 FROM passes WHERE expires>? AND expires<=?) AS due`,
      checked,
      now,
      checked,
      now,
      checked,
      now,
    )
    checked = now
    return !!row.due
  }

  return { mine, redeem, grant, end, createCodes, revokeCode, listCodes, byUser, turned }
}
export type Subscriptions = ReturnType<typeof createSubscriptions>
