import { fleet as createFleet } from './fleet.mjs'
import { administration } from './admin.mjs'
import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { AccessToken } from 'livekit-server-sdk'
import { customization } from './customization.mjs'
import { createDiagnostics } from './diagnostics.mjs'
import { createEntitlements } from './entitlements.mts'
import { createSubscriptions } from './subscriptions.mts'
import { createAddons } from './addons.mts'
import { grantFor, tokenSources } from './callGuard.mts'
import { createEncryption, ENCRYPTED_FILE, ENCRYPTED_TEXT, UPDATE_TO_CALL } from './encryption.mts'
import { createEmailCodes, isAddress } from './mail.mts'
import { createPortal } from './portal.mjs'
import { createCoreTraffic } from './traffic.mjs'
import { MAX_OWNED_SERVERS, MAX_SERVER_CHANNELS, MAX_UPLOADS } from './limits.mts'
import { isPictureName, tooLarge } from './pictures.mts'
import { statfsSync } from 'node:fs'
import { mkdir, statfs, unlink } from 'node:fs/promises'
import { join, dirname } from 'node:path'

const hashPassword = promisify(scrypt)
const random = (n = 32) => randomBytes(n).toString('base64url')
const HANDOFF_MS = 15 * 60000
const digest = (token) => createHash('sha256').update(token).digest('hex')
const MAX_FAILURES = 10
const FAILURE_WINDOW = 15 * 60000
// Byte limits come from the environment and are read on every upload.
function byteLimit(value, fallback) {
  const n = Number(value)
  return value != null && value !== '' && Number.isSafeInteger(n) && n >= 0 && String(value).trim() !== ''
    ? n
    : fallback
}
export const PICTURE_TOO_LARGE =
  'This picture has too many pixels to open safely for everyone. Make it smaller and send it again.'
const gigabytes = (n) => (n >= 1e9 ? `${Number((n / 1e9).toFixed(1))} GB` : `${Math.ceil(n / 1e6)} MB`)

export class RequestError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}
function requireValue(test, message = 'Invalid request.', status) {
  if (!test) throw new RequestError(message, status)
}
function id(value) {
  requireValue(Number.isSafeInteger(value) && value > 0, 'Invalid ID.')
  return value
}
function text(value, max = 48, min = 1) {
  requireValue(typeof value === 'string' && !value.includes('\0'))
  // Signs that turn the reading direction can disguise a name, a link or the end of a filename.
  // Persian needs none of them. The zero width non-joiner stays.
  value = value.replace(/[\u202a-\u202e\u2066-\u2069]/g, '').trim()
  requireValue(value.length >= min && value.length <= max, `Enter ${min}–${max} characters.`)
  return value
}
function streamSettings(value) {
  if (value === null) return null
  const { height, fps, mbps, priority } = value
  requireValue(
    [720, 1080, 1440, 2160].includes(height) &&
      [30, 60].includes(fps) &&
      [2, 4, 6, 8, 12, 16, 24, 32, 48, 64].includes(mbps) &&
      ['motion', 'detail'].includes(priority),
    'Choose the available screen share settings.',
  )
  return JSON.stringify({ height, fps, mbps, priority })
}

const schema = `
PRAGMA foreign_keys=ON;
PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE, displayName TEXT,
  status TEXT DEFAULT '', salt TEXT, hash BLOB
);
CREATE TABLE IF NOT EXISTS user_activity (userId INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE, lastSeen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY, userId INTEGER REFERENCES users, expires INTEGER
);
CREATE TABLE IF NOT EXISTS servers (
  id INTEGER PRIMARY KEY, name TEXT, invite TEXT UNIQUE
);
CREATE TABLE IF NOT EXISTS server_quality (
  serverId INTEGER PRIMARY KEY REFERENCES servers ON DELETE CASCADE,
  audioBitrate INTEGER NOT NULL DEFAULT 64, stream TEXT
);
CREATE TABLE IF NOT EXISTS members (
  serverId INTEGER REFERENCES servers, userId INTEGER REFERENCES users,
  role TEXT, PRIMARY KEY(serverId,userId)
);
CREATE TABLE IF NOT EXISTS friends (
  a INTEGER REFERENCES users, b INTEGER REFERENCES users, sender INTEGER REFERENCES users,
  PRIMARY KEY(a,b)
);
CREATE TABLE IF NOT EXISTS channels (
  id INTEGER PRIMARY KEY, serverId INTEGER REFERENCES servers, name TEXT, type TEXT,
  a INTEGER REFERENCES users, b INTEGER REFERENCES users, UNIQUE(a,b)
);
CREATE TABLE IF NOT EXISTS channel_settings (
  channelId INTEGER PRIMARY KEY REFERENCES channels ON DELETE CASCADE,
  topic TEXT NOT NULL DEFAULT '', audioBitrate INTEGER NOT NULL DEFAULT 64
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, channelId INTEGER REFERENCES channels,
  userId INTEGER REFERENCES users, text TEXT, createdAt INTEGER, editedAt INTEGER,
  pinned INTEGER DEFAULT 0, replyTo INTEGER REFERENCES messages ON DELETE SET NULL,
  filename TEXT, attachment BLOB
);
CREATE INDEX IF NOT EXISTS conversation ON messages(channelId,id);
CREATE INDEX IF NOT EXISTS replies ON messages(replyTo);
-- The storage quota adds up the attachments of one member on every upload.
CREATE INDEX IF NOT EXISTS member_files ON messages(userId) WHERE attachment IS NOT NULL;
CREATE INDEX IF NOT EXISTS member_servers ON members(userId);
CREATE TABLE IF NOT EXISTS large_files (
  messageId INTEGER PRIMARY KEY REFERENCES messages ON DELETE CASCADE,
  storageKey TEXT UNIQUE NOT NULL, size INTEGER NOT NULL
);
-- The newest message each member has had on screen, for the "seen by" count.
CREATE TABLE IF NOT EXISTS reads (
  channelId INTEGER NOT NULL REFERENCES channels ON DELETE CASCADE,
  userId INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  messageId INTEGER NOT NULL,
  PRIMARY KEY(channelId, userId)
);
CREATE TABLE IF NOT EXISTS reactions (
  messageId INTEGER REFERENCES messages ON DELETE CASCADE,
  userId INTEGER REFERENCES users, emoji TEXT, PRIMARY KEY(messageId,userId,emoji)
);
-- Old installations have ordinary INTEGER PRIMARY KEY columns. Keep high-water
-- marks across deletes without rebuilding the foreign keys of existing databases.
CREATE TABLE IF NOT EXISTS id_counters (kind TEXT PRIMARY KEY, last INTEGER NOT NULL);
INSERT OR IGNORE INTO id_counters VALUES ('server',0),('channel',0);
UPDATE id_counters SET last=max(last,(SELECT coalesce(max(id),0) FROM servers)) WHERE kind='server';
UPDATE id_counters SET last=max(last,(SELECT coalesce(max(id),0) FROM channels)) WHERE kind='channel';
CREATE TABLE IF NOT EXISTS blocks (
  userId INTEGER REFERENCES users, blockedId INTEGER REFERENCES users, PRIMARY KEY(userId,blockedId)
);
`
const messageFields =
  'id,channelId,userId,text,enc,createdAt,editedAt,pinned,replyTo,filename,coalesce(length(attachment),(SELECT size FROM large_files WHERE messageId=messages.id)) AS size'

export function createStore(config, events) {
  const db = new DatabaseSync(config.DB)
  db.exec(schema)
  // SQLite lower() changes only ASCII letters. Search folds every script.
  db.function('fold', { deterministic: true }, (value) =>
    typeof value === 'string' ? value.toLowerCase() : value,
  )
  const statements = new Map()
  function statement(sql) {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql))
    return statements.get(sql)
  }
  const get = (sql, ...args) => statement(sql).get(...args)
  const all = (sql, ...args) => statement(sql).all(...args)
  const run = (sql, ...args) => statement(sql).run(...args)
  const helpers = { db, get, all, run, transaction, id, text, requireValue }
  const entitlements = createEntitlements(helpers)
  const subscriptions = createSubscriptions(helpers, entitlements)
  const callGrant = (uid) => grantFor(entitlements.featuresFor(uid))
  const portal = createPortal({
    db,
    run,
    get,
    all,
    transaction,
    requireValue,
    text,
    onChange: (revision) => events.portalChanged?.(revision),
  })
  const looks = customization({
    db,
    get,
    all,
    run,
    transaction,
    id,
    member,
    random,
    text,
    requireValue,
    entitlements,
    portal,
  })
  const storage = join(dirname(config.DB), 'attachments')
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  function authenticate(token) {
    if (typeof token !== 'string' || token.length !== 43) return
    const hash = digest(token)
    return get('SELECT hash,userId,expires FROM sessions WHERE hash=? AND expires>?', hash, Date.now())
  }

  // Names a sign-in inside a call token without giving away anything that opens the account.
  const loginTag = (hash) => digest('call:' + hash).slice(0, 32)
  const callLogin = (uid, tag) =>
    all('SELECT hash FROM sessions WHERE userId=? AND expires>?', uid, Date.now()).some(
      ({ hash }) => loginTag(hash) === tag,
    )

  function nextId(kind) {
    return get('UPDATE id_counters SET last=last+1 WHERE kind=? RETURNING last', kind).last
  }
  function createChannel(sid, name, type, a = null, b = null) {
    const cid = nextId('channel')
    run('INSERT INTO channels(id,serverId,name,type,a,b) VALUES(?,?,?,?,?,?)', cid, sid, name, type, a, b)
    return cid
  }
  function createServer(userId, name, invite = random(16)) {
    const serverId = nextId('server')
    run('INSERT INTO servers(id,name,invite) VALUES(?,?,?)', serverId, name, invite)
    run("INSERT INTO members VALUES(?,?,'owner')", serverId, userId)
    createChannel(serverId, 'general', 'text')
    createChannel(serverId, 'Lounge', 'voice')
    return serverId
  }

  // Password checks per username and address, whether or not the account exists. Wrong
  // guesses from one address never lock the member out everywhere else. An attempt
  // counts before hashing so parallel guesses cannot pass the limit together.
  const failures = new Map()
  const failureKey = (username, from) => username.toLowerCase() + '\n' + from
  function unlock(username) {
    const start = failureKey(username, '')
    for (const key of failures.keys()) if (key.startsWith(start)) failures.delete(key)
  }
  function attempt(username, from = '', problem = 'Too many failed sign-in attempts for this username.') {
    const key = failureKey(username, from)
    const now = Date.now()
    let record = failures.get(key)
    if (!record || record.until <= now) {
      if (failures.size >= 10000) {
        for (const [k, r] of failures) if (r.until <= now) failures.delete(k)
        while (failures.size >= 10000) failures.delete(failures.keys().next().value)
      }
      failures.set(key, (record = { count: 0, until: now + FAILURE_WINDOW }))
    }
    if (record.count >= MAX_FAILURES) {
      const minutes = Math.ceil((record.until - now) / 60000)
      throw new RequestError(`${problem} Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, 429)
    }
    record.count++
    return () => failures.delete(key)
  }
  // Newer apps send a proof that is made from the password, so that the password stays on the PC of the
  // member. An account moves over at its first sign-in there. `users.proof` says which one it has.
  const isProof = (value) => typeof value === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(value)
  async function checkPassword(user, body) {
    const given = user?.proof ? body.proof : (body.password ?? body.proof)
    const usable = typeof given === 'string' && given.length <= 256
    const hash = await hashPassword(usable ? given : '', user?.salt ?? random(16), 64)
    return !!user && usable && timingSafeEqual(user.hash, hash)
  }
  /** Stores the proof in place of the old password. Another change at the same moment wins. */
  async function moveToProof(user, proof) {
    const salt = random(16)
    const hash = await hashPassword(proof, salt, 64)
    return run('UPDATE users SET salt=?,hash=?,proof=1 WHERE id=? AND salt=?', salt, hash, user.id, user.salt)
      .changes
      ? { ...user, salt, hash, proof: 1 }
      : undefined
  }

  const context = {
    db,
    get,
    run,
    all,
    transaction,
    events,
    looks,
    entitlements,
    subscriptions,
    portal,
    id,
    text,
    random,
    requireValue,
    api,
    member,
    createServer,
    unlock,
    config,
  }
  const traffic = createCoreTraffic({ db, run, get, all, transaction, config })
  const fleet = createFleet({ ...context, traffic })
  const diagnostics = createDiagnostics(context)
  const control = administration({ ...context, fleet, diagnostics, traffic })
  const addons = createAddons({
    ...helpers,
    entitlements,
    folder: join(dirname(config.DB), 'music'),
    config,
    member,
    access,
    owner: () => control.owner(),
    inRoom: events.inRoom,
    changed: events.changed,
  })
  const encryption = createEncryption({
    ...helpers,
    access,
    related: (x, y) => related(x, y),
    announce: (users) => events.keysChanged?.(users),
  })
  const suspended = (uid) => get('SELECT 1 FROM suspended WHERE userId=?', uid)
  const emailCodes = createEmailCodes(config, requireValue)
  const isUsername = (value) => typeof value === 'string' && /^[a-zA-Z0-9._-]{2,32}$/.test(value)
  /** Mails the code for a new account, for a forgotten password or for a new address, as `purpose` says. */
  async function sendEmailCode(body, ip = '') {
    const { username, email, lang, purpose } = body
    requireValue(isAddress(email), 'Enter a valid email address.')
    requireValue(purpose === undefined || purpose === 'reset' || purpose === 'email')
    if (purpose === 'reset') {
      // The answer is the same for an unknown address, so nobody learns who has an account.
      await emailCodes.send(email, lang, RESET, { known: namesOf(email).length > 0, later: true })
      return {}
    }
    requireValue(isUsername(username))
    if (purpose === 'email') {
      await confirmPassword(body, ip)
      await emailCodes.send(email, lang, { kind: 'email', username })
      return {}
    }
    requireValue(!get('SELECT id FROM users WHERE username=?', username), 'Username already in use.', 409)
    await emailCodes.send(email, lang)
    return {}
  }
  const RESET = { kind: 'reset' }
  const namesOf = (email) =>
    all('SELECT username FROM users WHERE lower(email)=? ORDER BY id LIMIT 20', email.toLowerCase()).map(
      (user) => user.username,
    )
  /** The accounts of an address, for somebody who has the code. The password needs the username. */
  async function resetAccounts({ email, emailCode }) {
    requireValue(isAddress(email), 'Enter a valid email address.')
    emailCodes.check(email, emailCode, RESET)
    return { usernames: namesOf(email) }
  }
  const accountOf = (username, email) =>
    get('SELECT id,salt FROM users WHERE username=? AND lower(email)=?', username, email.toLowerCase())
  /** The account of a username and the proof of its password. */
  async function confirmPassword({ username, proof }, ip) {
    requireValue(isProof(proof))
    const user = get('SELECT id,salt,hash,proof FROM users WHERE username=?', username)
    requireValue(!user || user.proof, 'Sign in once in Lucid first.', 428)
    const succeeded = attempt(username, ip)
    requireValue(await checkPassword(user, { proof }), 'Incorrect username or password.', 401)
    succeeded()
    return user
  }
  /** Stores an address for a forgotten password. Accounts from before the sign-up with email have none. */
  async function setEmail(body, ip = '') {
    const { username, email, emailCode } = body
    requireValue(isUsername(username))
    requireValue(isAddress(email), 'Enter a valid email address.')
    const user = await confirmPassword(body, ip)
    const purpose = { kind: 'email', username }
    emailCodes.check(email, emailCode, purpose)
    emailCodes.use(email, purpose)
    const { changes } = run('UPDATE users SET email=? WHERE id=? AND salt=?', email, user.id, user.salt)
    requireValue(changes, 'Your password has changed. Try again.', 409)
    return {}
  }
  /** Sets a new password with the code from the mail and ends every session of the account. */
  async function resetPassword({ username, email, emailCode, proof }) {
    requireValue(isUsername(username) && isProof(proof))
    requireValue(isAddress(email), 'Enter a valid email address.')
    emailCodes.check(email, emailCode, RESET)
    requireValue(accountOf(username, email), 'This code is wrong or has expired.', 403)
    emailCodes.use(email, RESET)
    const salt = random(16)
    const hash = await hashPassword(proof, salt, 64)
    const { id: userId, ended } = transaction(() => {
      // The address may have changed since the mail.
      const user = accountOf(username, email)
      requireValue(user, 'This code is wrong or has expired.', 403)
      // The new salt also retires the vault of the old password.
      run('UPDATE users SET salt=?,hash=?,proof=1 WHERE id=?', salt, hash, user.id)
      const ended = all('SELECT hash FROM sessions WHERE userId=?', user.id)
      run('DELETE FROM sessions WHERE userId=?', user.id)
      return { id: user.id, ended }
    })
    for (const [key, one] of handoffs) if (one.userId === userId) handoffs.delete(key)
    unlock(username)
    events.endCalls(userId)
    for (const row of ended) events.logout(row.hash)
    return {}
  }
  // The sign-up on lucidapp.ir hands the new member over to the app with a code. It works once and for a
  // short time, because links stay in browser histories. A restart forgets them.
  const handoffs = new Map()
  function handOff(userId) {
    const now = Date.now()
    for (const [key, one] of handoffs) if (one.expires <= now) handoffs.delete(key)
    const code = random()
    handoffs.set(digest(code), { userId, expires: now + HANDOFF_MS })
    return { code }
  }
  function takeHandOff(code) {
    const key = typeof code === 'string' ? digest(code) : ''
    const one = handoffs.get(key)
    handoffs.delete(key)
    requireValue(one && one.expires > Date.now(), 'This link has expired. Sign in with your password.', 401)
    requireValue(!suspended(one.userId), 'Account suspended.', 403)
    return one.userId
  }
  function openSession(userId, panel = false) {
    const token = random()
    run('DELETE FROM sessions WHERE expires<=?', Date.now())
    run(
      'INSERT INTO sessions VALUES(?,?,?)',
      digest(token),
      userId,
      Date.now() + (panel ? 8 * 3600000 : 90 * 86400000),
    )
    if (panel) run('INSERT INTO admin_sessions VALUES(?)', digest(token))
    return { token }
  }
  async function login(body, registration, panel = false, ip = '') {
    if (!registration && !panel && body.code !== undefined) {
      const userId = takeHandOff(body.code)
      // The app asks with this name before it keeps the session.
      const { username } = get('SELECT username FROM users WHERE id=?', userId)
      return { ...openSession(userId), username }
    }
    const username = text(body.username, 32, 2)
    requireValue(/^[a-zA-Z0-9._-]+$/.test(username), 'Use letters A–Z, numbers, a dot, dash or underscore.')
    const { password, proof } = body
    requireValue(
      proof === undefined || password !== undefined
        ? typeof password === 'string' && password.length >= 8 && password.length <= 256
        : isProof(proof),
      'Use 8–256 password characters.',
    )
    requireValue(proof === undefined || isProof(proof))
    const email = registration && body.email !== undefined ? body.email : null
    requireValue(email === null || isAddress(email), 'Enter a valid email address.')
    let userId
    if (registration) {
      const invite = typeof body.invite === 'string' ? text(body.invite, 256, 0) : ''
      if (invite) {
        const firstCheck = !get('SELECT id FROM servers LIMIT 1')
        requireValue(
          firstCheck ? invite === config.INVITE : get('SELECT id FROM servers WHERE invite=?', invite),
          'Invalid invite code.',
        )
      }
      if (email) emailCodes.check(email, body.emailCode)
      requireValue(!get('SELECT id FROM users WHERE username=?', username), 'Username already in use.', 409)
      allow('register', ip, 'Too many new accounts from this network. Try again later.')
      const salt = random(16)
      const hash = await hashPassword(proof ?? password, salt, 64)
      userId = transaction(() => {
        const first = !get('SELECT id FROM servers LIMIT 1')
        const server = invite ? get('SELECT id FROM servers WHERE invite=?', invite) : undefined
        if (invite) requireValue(first ? invite === config.INVITE : server, 'Invalid invite code.')
        requireValue(!get('SELECT id FROM users WHERE username=?', username), 'Username already in use.', 409)
        if (email) emailCodes.use(email)
        const { lastInsertRowid: uid } = run(
          'INSERT INTO users(username,displayName,salt,hash,proof,email) VALUES(?,?,?,?,?,?)',
          username,
          username,
          salt,
          hash,
          proof ? 1 : 0,
          email,
        )
        run('INSERT INTO people(userId,joined) VALUES(?,?)', uid, Date.now())
        if (first) createServer(uid, 'The Hangout', invite || config.INVITE || random(16))
        else if (server) run("INSERT INTO members VALUES(?,?,'member')", server.id, uid)
        return uid
      })
      events.changed(audience(userId))
      if (email) emailCodes.greet(email, username, body.lang)
      if (body.handoff === true) return handOff(userId)
    } else {
      let user = get('SELECT id,salt,hash,proof FROM users WHERE username=?', username)
      // The app asks with the proof first, and sends the password only to an account from before.
      requireValue(
        !user || user.proof || password !== undefined,
        'This account needs its password once.',
        428,
      )
      requireValue(!user?.proof || proof, 'Update Lucid to sign in.', 409)
      const succeeded = attempt(username, ip)
      // A concurrent password change may have invalidated this hash during scrypt.
      requireValue(
        (await checkPassword(user, body)) &&
          get('SELECT 1 FROM users WHERE id=? AND salt=?', user.id, user.salt),
        'Incorrect username or password.',
        401,
      )
      succeeded()
      requireValue(!suspended(user.id), 'Account suspended.', 403)
      if (panel) requireValue(user.id === control.owner(), 'Only the current Lucid owner can sign in.', 403)
      if (proof && !user.proof) user = (await moveToProof(user, proof)) ?? user
      userId = user.id
    }
    return openSession(userId, panel)
  }

  function allow(rule, who, message = 'You are doing this too quickly. Wait a few seconds and try again.') {
    requireValue(!events.limits || events.limits.take(rule, who), message, 429)
  }
  // The members whose state shows this member. A change of this member concerns only them.
  function audience(uid) {
    return new Set([
      uid,
      ...all(
        `SELECT userId AS id FROM members WHERE serverId IN (SELECT serverId FROM members WHERE userId=?)
         UNION SELECT b FROM friends WHERE a=? UNION SELECT a FROM friends WHERE b=?
         UNION SELECT b FROM channels WHERE a=? UNION SELECT a FROM channels WHERE b=?
         UNION SELECT blockedId FROM blocks WHERE userId=? UNION SELECT userId FROM blocks WHERE blockedId=?`,
        ...Array(7).fill(uid),
      ).map((row) => row.id),
    ])
  }

  function member(uid, sid) {
    return get('SELECT role FROM members WHERE userId=? AND serverId=?', uid, sid)?.role
  }
  function admin(uid, sid) {
    const role = member(uid, sid)
    requireValue(role === 'admin' || role === 'owner', 'Administrator access required.', 403)
    return role
  }
  function voiceBitrate(sid, rate) {
    const boosts = get('SELECT count(*) AS n FROM boosts WHERE serverId=?', sid).n
    requireValue(
      [32, 48, 64, 96, 128, 192, 256].slice(0, 5 + boosts).includes(rate),
      'Choose a listed voice bitrate.',
    )
    return rate
  }
  function access(uid, cid) {
    const c = get('SELECT * FROM channels WHERE id=?', cid)
    if (c && (c.type === 'dm' ? c.a === uid || c.b === uid : member(uid, c.serverId))) return c
  }
  function channel(uid, cid) {
    const result = access(uid, id(cid))
    requireValue(result, 'You do not have access to this conversation.', 403)
    return result
  }
  const blocked = (x, y) =>
    !!get('SELECT 1 FROM blocks WHERE (userId=? AND blockedId=?) OR (userId=? AND blockedId=?)', x, y, y, x)
  /** They share a server, a conversation or a friend request, or one of them blocked the other. */
  const related = (x, y) =>
    !!get(
      `SELECT 1 WHERE EXISTS(SELECT 1 FROM members a JOIN members b USING(serverId) WHERE a.userId=?1 AND b.userId=?2)
       OR EXISTS(SELECT 1 FROM friends WHERE a=min(?1,?2) AND b=max(?1,?2))
       OR EXISTS(SELECT 1 FROM channels WHERE a=min(?1,?2) AND b=max(?1,?2))
       OR EXISTS(SELECT 1 FROM blocks WHERE (userId=?1 AND blockedId=?2) OR (userId=?2 AND blockedId=?1))`,
      x,
      y,
    )
  const blockedChannel = (c) => c.type === 'dm' && blocked(c.a, c.b)
  // Media signaling for a direct call also stops while either side blocks the other.
  function voiceAccess(uid, cid) {
    const c = access(uid, cid)
    if (c && c.type !== 'text' && !blockedChannel(c) && !suspended(uid)) return c
  }
  const voiceChannels = (sid) =>
    all("SELECT id FROM channels WHERE type='voice' AND serverId=?", sid).map((c) => c.id)
  // Runs inside a transaction. Returns large attachment keys to remove after commit.
  function purgeChannels(ids) {
    const list = JSON.stringify(ids)
    const messages = 'SELECT id FROM messages WHERE channelId IN (SELECT value FROM json_each(?))'
    const keys = all(`SELECT storageKey FROM large_files WHERE messageId IN (${messages})`, list)
    run(`DELETE FROM reactions WHERE messageId IN (${messages})`, list)
    run(`DELETE FROM large_files WHERE messageId IN (${messages})`, list)
    run('DELETE FROM messages WHERE channelId IN (SELECT value FROM json_each(?))', list)
    run('DELETE FROM channel_settings WHERE channelId IN (SELECT value FROM json_each(?))', list)
    run('DELETE FROM channels WHERE id IN (SELECT value FROM json_each(?))', list)
    return keys.map((f) => f.storageKey)
  }
  async function removeFiles(keys) {
    for (const key of keys)
      await unlink(join(storage, key)).catch((e) => console.warn('Attachment cleanup', e.code))
  }

  function state(me) {
    looks.refreshCards()
    const servers = all(
      `SELECT s.* FROM servers s JOIN members m ON m.serverId=s.id
      WHERE m.userId=? ORDER BY s.id`,
      me,
    )
    const known = new Set([me])
    const firstServer = get('SELECT min(id) AS id FROM servers').id
    for (const server of servers) {
      if (server.id === firstServer) server.protected = true
      const quality = get('SELECT audioBitrate,stream FROM server_quality WHERE serverId=?', server.id)
      Object.assign(server, looks.serverPage(server.id))
      server.nodeId = fleet.route(server.id)
      server.quality = {
        audioBitrate: quality?.audioBitrate ?? 64,
        stream: JSON.parse(quality?.stream ?? 'null'),
      }
      server.channels = all(
        `SELECT c.id,c.name,c.type,coalesce(s.topic,'') AS topic,s.audioBitrate
         FROM channels c LEFT JOIN channel_settings s ON c.id=s.channelId WHERE c.serverId=? ORDER BY c.id`,
        server.id,
      )
      server.members = all('SELECT userId,role FROM members WHERE serverId=?', server.id)
      for (const m of server.members) known.add(m.userId)
    }
    const dms = all(
      'SELECT id AS channelId,iif(a=?,b,a) AS userId FROM channels WHERE a=? OR b=?',
      me,
      me,
      me,
    )
    for (const dm of dms) {
      known.add(dm.userId)
      if (blocked(me, dm.userId)) dm.readOnly = true
    }
    const friends = [],
      incoming = [],
      outgoing = []
    for (const { a, b, sender } of all('SELECT * FROM friends WHERE a=? OR b=?', me, me)) {
      const uid = a === me ? b : a
      // Someone who has not accepted yet shows only a name and a picture, see below.
      if (sender !== me) known.add(uid)
      const list = sender === null ? friends : sender === me ? outgoing : incoming
      list.push(uid)
    }
    const blocks = all('SELECT blockedId FROM blocks WHERE userId=? ORDER BY blockedId', me).map(
      (r) => r.blockedId,
    )
    const strangers = new Set([...blocks, ...outgoing].filter((uid) => !known.has(uid)))
    const users = [...known, ...strangers].map((uid) => {
      const { user } = looks.card(uid)
      if (strangers.has(uid))
        return {
          ...user,
          status: '',
          online: false,
          voiceId: null,
          streaming: false,
          muted: false,
          deafened: false,
        }
      const { online, voice, game, listening } = events.presence(uid)
      const showActivity = uid === me || !blocked(me, uid)
      const visible = voice && access(me, voice.voiceId) && access(uid, voice.voiceId)
      return {
        ...user,
        online,
        ...(showActivity
          ? online
            ? { game, listening }
            : { lastSeen: get('SELECT lastSeen FROM user_activity WHERE userId=?', uid)?.lastSeen }
          : {}),
        voiceId: null,
        streaming: false,
        muted: false,
        deafened: false,
        ...(visible && voice),
      }
    })
    const view = looks.decorate(
      me,
      {
        me,
        users,
        servers,
        dms,
        friends,
        incoming,
        outgoing,
        blocked: blocks,
        nodes: fleet.publicNodes(),
        subscriptions: subscriptions.mine(me),
      },
      strangers,
    )
    return addons.decorate(me, view)
  }

  // One reaction query per page. Within a message the order matches the
  // earlier per-message lookup: by user, then emoji.
  function expandMessages(rows) {
    const reacts = new Map(rows.map((row) => [row.id, new Map()]))
    if (rows.length)
      for (const { messageId, emoji, userId } of all(
        `SELECT messageId,emoji,userId FROM reactions WHERE messageId IN (SELECT value FROM json_each(?))
         ORDER BY messageId,userId,emoji`,
        JSON.stringify(rows.map((row) => row.id)),
      )) {
        const list = reacts.get(messageId)
        if (!list.has(emoji)) list.set(emoji, [])
        list.get(emoji).push(userId)
      }
    return rows.map(({ filename, size, pinned, enc, ...row }) => ({
      ...row,
      ...(enc && { enc }),
      pinned: !!pinned,
      reactions: [...reacts.get(row.id)].map(([emoji, userIds]) => ({ emoji, userIds })),
      file: filename ? { name: filename, size } : null,
    }))
  }
  function history(me, body) {
    const cid = channel(me, body.channelId).id
    const filter = text(body.search ?? '', 4000, 0)
    const needle = filter.toLowerCase()
    const order = body.after ? 'ASC' : 'DESC'
    const rows = all(
      `SELECT ${messageFields} FROM messages
      WHERE channelId=? AND id<? AND id>? AND pinned>=?
      AND (?='' OR instr(fold(text),?) OR instr(fold(filename),?))
      ORDER BY id ${order} LIMIT 100`,
      cid,
      body.before ? id(body.before) : Number.MAX_SAFE_INTEGER,
      body.after ? id(body.after) : 0,
      body.pinned ? 1 : 0,
      filter,
      needle,
      needle,
    )
    if (!body.after) rows.reverse()
    return { messages: expandMessages(rows) }
  }
  function send(me, body, large) {
    const c = channel(me, body.channelId)
    requireValue(!blockedChannel(c), 'You cannot message this user.', 403)
    const cid = c.id
    const enc = encryption.accept(me, c, body)
    const value = enc ? ENCRYPTED_TEXT : text(body.text ?? '', 4000, body.file ? 0 : 1)
    const reply = body.replyTo == null ? null : id(body.replyTo)
    let replyToUserId = null
    if (reply) {
      const target = get('SELECT id, userId FROM messages WHERE id=? AND channelId=?', reply, cid)
      requireValue(target, 'Reply target unavailable.')
      replyToUserId = target.userId
    }
    let name = null,
      bytes = null
    if (body.file) {
      name = enc ? ENCRYPTED_FILE : text(body.file.name, 240)
      requireValue(!/[\\/\x00-\x1f:]/.test(name), 'Invalid filename.')
      // The name of an encrypted sticker is hidden, so the app says that it is one.
      if (enc ? body.expression === true : /^(sticker|emoji)-/i.test(name))
        entitlements.enforce(me, 'chat.expressions')
      if (!large) {
        const data = body.file.data
        requireValue(typeof data === 'string' && data.length <= 11184812, 'Attachment exceeds 8 MiB.')
        bytes = Buffer.from(data, 'base64')
        requireValue(
          bytes.length <= 8 * 1024 * 1024 && bytes.toString('base64') === data,
          'Invalid attachment or size exceeds 8 MiB.',
        )
        // Inside an encrypted file only the receiving app can look at the size of a picture.
        requireValue(!isPictureName(name) || !tooLarge(bytes), PICTURE_TOO_LARGE, 413)
        checkQuota(me, bytes.length)
        checkSpace(statfsSync(dirname(config.DB)), bytes.length)
      }
    }
    const mid = transaction(() => {
      const { lastInsertRowid: mid } = run(
        'INSERT INTO messages(userId,channelId,text,enc,createdAt,replyTo,filename,attachment) VALUES(?,?,?,?,?,?,?,?)',
        me,
        cid,
        value,
        enc,
        Date.now(),
        reply,
        name,
        bytes,
      )
      if (large) run('INSERT INTO large_files VALUES(?,?,?)', mid, large.storageKey, large.size)
      return mid
    })
    const preview = value ? value.slice(0, 240) : ''
    events.message(cid, me, mid, 'send', {
      ...(preview ? { preview } : {}),
      ...(name && !enc ? { filename: name } : {}),
      // The preview of an encrypted message is only a hint for versions that cannot read it.
      ...(enc ? { encrypted: true } : {}),
      ...(replyToUserId ? { replyToUserId } : {}),
    })
    return { message: expandMessages([get(`SELECT ${messageFields} FROM messages WHERE id=?`, mid)])[0] }
  }
  // Checked before a large upload streams to disk. The returned function
  // releases the reservation once the upload has been stored or refused.
  const uploading = new Map()
  const uploads = new Map()
  function checkQuota(uid, size) {
    const quota = byteLimit(config.USER_QUOTA_BYTES, 10e9)
    const used =
      get(
        `SELECT (SELECT coalesce(sum(f.size),0) FROM large_files f JOIN messages m ON m.id=f.messageId WHERE m.userId=?)
         + (SELECT coalesce(sum(length(attachment)),0) FROM messages WHERE userId=? AND attachment IS NOT NULL) AS n`,
        uid,
        uid,
      ).n + (uploading.get(uid) ?? 0)
    requireValue(
      used + size <= quota,
      `Files you share are limited to ${gigabytes(quota)} in total. Delete some of your files and try again.`,
      413,
    )
  }
  // Unfinished uploads of others do not count, or a few idle ones could stop everybody.
  // Instead a large upload asks again while it arrives, see `index.mjs`.
  function checkSpace({ bavail, bsize }, size = 0) {
    requireValue(
      Number(bavail) * Number(bsize) - size >= byteLimit(config.MIN_FREE_BYTES, 2e9),
      'The server is running low on storage space. Try a smaller file or try again later.',
      507,
    )
  }
  async function reserveUpload(uid, cid, size) {
    entitlements.enforce(uid, 'chat.largeFiles')
    const c = access(uid, cid)
    requireValue(c, 'Conversation unavailable.', 403)
    requireValue(!blockedChannel(c), 'You cannot message this user.', 403)
    await mkdir(storage, { recursive: true })
    const disk = await statfs(storage)
    requireValue(
      (uploads.get(uid) ?? 0) < MAX_UPLOADS,
      `You can upload ${MAX_UPLOADS} large files at the same time. Wait for one to finish.`,
      429,
    )
    checkQuota(uid, size)
    checkSpace(disk, size)
    uploading.set(uid, (uploading.get(uid) ?? 0) + size)
    uploads.set(uid, (uploads.get(uid) ?? 0) + 1)
    let released = false
    return () => {
      if (released) return
      released = true
      const left = uploading.get(uid) - size
      if (left > 0) uploading.set(uid, left)
      else uploading.delete(uid)
      const open = uploads.get(uid) - 1
      if (open) uploads.set(uid, open)
      else uploads.delete(uid)
    }
  }
  async function messageAction(me, action, body) {
    const mid = id(body.messageId)
    const row = get('SELECT userId,channelId,filename FROM messages WHERE id=?', mid)
    requireValue(row, 'Message not found.', 404)
    const c = channel(me, row.channelId)
    if (action !== 'file' && action !== 'delete')
      requireValue(!blockedChannel(c), 'This conversation is read-only.', 403)
    switch (action) {
      case 'file': {
        requireValue(row.filename, 'No attachment.', 404)
        const { attachment } = get('SELECT attachment FROM messages WHERE id=?', mid)
        requireValue(attachment, 'Update Lucid to download this large attachment.')
        return { name: row.filename, data: Buffer.from(attachment).toString('base64') }
      }
      case 'pin':
        run('UPDATE messages SET pinned=NOT pinned WHERE id=?', mid)
        break
      case 'react': {
        const emoji = text(body.emoji, 32)
        const removed = run(
          'DELETE FROM reactions WHERE messageId=? AND userId=? AND emoji=?',
          mid,
          me,
          emoji,
        )
        if (!removed.changes) {
          if (emoji.startsWith('!')) entitlements.enforce(me, 'chat.superReactions')
          requireValue(
            get('SELECT 1 FROM reactions WHERE messageId=? AND emoji=?', mid, emoji) ||
              get('SELECT count(DISTINCT emoji) AS n FROM reactions WHERE messageId=?', mid).n < 20,
            'A message can show up to 20 different reactions.',
          )
          run('INSERT INTO reactions VALUES(?,?,?)', mid, me, emoji)
        }
        break
      }
      case 'edit': {
        requireValue(row.userId === me, 'You can only edit your own messages.', 403)
        const enc = encryption.accept(me, c, body)
        run(
          'UPDATE messages SET text=?,enc=?,editedAt=? WHERE id=?',
          enc ? ENCRYPTED_TEXT : text(body.text, 4000, row.filename ? 0 : 1),
          enc,
          Date.now(),
          mid,
        )
        break
      }
      case 'delete': {
        if (row.userId !== me) admin(me, c.serverId)
        const file = get('SELECT storageKey FROM large_files WHERE messageId=?', mid)
        run('DELETE FROM messages WHERE id=?', mid)
        if (file) await removeFiles([file.storageKey])
        break
      }
    }
    events.message(c.id, me, mid, action)
  }

  const lastVoiceAction = new Map()
  const ruleFor = {
    send: 'send',
    edit: 'message',
    delete: 'message',
    pin: 'message',
    react: 'message',
    state: 'state',
  }
  // Reads and actions with their own limit. None of them makes others reload.
  const quiet = new Set([
    'admin',
    'logout',
    'logoutAll',
    'password',
    'picture',
    'file',
    'messages',
    'markRead',
    'seen',
    'musicLibrary',
    'inviteVoice',
    'moveVoice',
    'voice',
    'diagReport',
    'uploadPicture',
    'identitySet',
    'identities',
    'vault',
    'vaultSet',
    'channelKeys',
    'epochCreate',
    'epochPending',
    'epochShare',
    'epochUnreadable',
  ])
  const reads = new Set([
    'picture',
    'file',
    'messages',
    'markRead',
    'seen',
    'voice',
    'musicLibrary',
    'identities',
    'vault',
    'channelKeys',
    'epochPending',
    'epochUnreadable',
  ])
  async function api(session, action, body, via) {
    const { userId: me } = session
    let result = {}
    if (action in ruleFor) allow(ruleFor[action], me)
    else if (!quiet.has(action)) allow('change', me)
    if (reads.has(action)) allow('read', me)
    if (action === 'messages' && (body.search || body.pinned)) allow('search', me)
    const before = quiet.has(action) || action in ruleFor ? null : audience(me)
    switch (action) {
      case 'admin':
        return control.admin(session, body)
      case 'logout': {
        run('DELETE FROM sessions WHERE hash=?', session.hash)
        const remaining = get('SELECT 1 FROM sessions WHERE userId=? AND expires>?', me, Date.now())
        events.logout(session.hash)
        if (!remaining) events.endCalls(me)
        return
      }
      case 'logoutAll': {
        const hashes = transaction(() => {
          const rows = all('SELECT hash FROM sessions WHERE userId=?', me)
          run('DELETE FROM sessions WHERE userId=?', me)
          return rows
        })
        events.endCalls(me)
        for (const { hash } of hashes) events.logout(hash)
        return
      }
      case 'password': {
        // 403, not 401: the client treats 401 as an expired session.
        const { current, next, proof, nextProof } = body
        requireValue(nextProof === undefined ? typeof next === 'string' : isProof(nextProof))
        requireValue(nextProof || (next.length >= 8 && next.length <= 256), 'Use 8–256 password characters.')
        const user = get('SELECT username,salt,hash,proof FROM users WHERE id=?', me)
        requireValue(!user.proof || nextProof, 'Update Lucid to change your password.', 409)
        // Signed in already, so guesses from outside do not count here.
        const succeeded = attempt(user.username, 'password')
        requireValue(
          await checkPassword(user, { password: current, proof }),
          'Incorrect current password.',
          403,
        )
        succeeded()
        const salt = random(16)
        const hash = await hashPassword(nextProof ?? next, salt, 64)
        const others = transaction(() => {
          // The session may have ended while the new password was hashed.
          requireValue(
            get('SELECT 1 FROM sessions WHERE hash=? AND expires>?', session.hash, Date.now()),
            'Please sign in again.',
            401,
          )
          requireValue(
            get('SELECT 1 FROM users WHERE id=? AND salt=?', me, user.salt),
            'Your password has already changed. Try again.',
            409,
          )
          run('UPDATE users SET salt=?,hash=?,proof=? WHERE id=?', salt, hash, nextProof ? 1 : 0, me)
          if (nextProof && body.vault) encryption.storeVault(me, body, salt)
          const rows = all('SELECT hash FROM sessions WHERE userId=? AND hash!=?', me, session.hash)
          run('DELETE FROM sessions WHERE userId=? AND hash!=?', me, session.hash)
          return rows
        })
        // Someone with the old password may be in a call. The call of this session goes on.
        events.endCalls(me, events.voiceOf(session.hash))
        for (const row of others) events.logout(row.hash)
        return
      }
      case 'state':
        return state(me)
      case 'uploadPicture':
        allow('message', me)
        checkSpace(statfsSync(dirname(config.DB)), typeof body.data === 'string' ? body.data.length : 0)
        return looks.upload(me, body)
      case 'picture':
        return looks.picture(me, body)
      case 'profile':
        looks.update(me, body)
        break
      case 'vip':
        looks.grant(me, body)
        events.accessChanged?.()
        break
      case 'redeem': {
        const accepted = attempt('redeem:' + me, '', 'Too many wrong codes.')
        result = subscriptions.redeem(me, body.code)
        accepted()
        events.accessChanged?.()
        break
      }
      case 'pass':
        looks.pass(me, body)
        events.accessChanged?.()
        break
      case 'boost':
        looks.boost(me, body)
        break
      case 'createServer':
        text(body.name)
        requireValue(
          get("SELECT count(*) AS n FROM members WHERE userId=? AND role='owner'", me).n < MAX_OWNED_SERVERS,
          `You can own up to ${MAX_OWNED_SERVERS} servers.`,
        )
        allow('createServer', me, 'You created many servers. Try again later.')
        result.serverId = transaction(() => createServer(me, text(body.name)))
        break
      case 'editServer': {
        const sid = id(body.serverId)
        admin(me, sid)
        transaction(() => {
          if (body.nodeId !== undefined) fleet.setRoute(sid, body.nodeId)
          if (body.name !== undefined) run('UPDATE servers SET name=? WHERE id=?', text(body.name), sid)
          looks.editServerPage(me, sid, body)
          if (body.audioBitrate !== undefined || body.stream !== undefined)
            run('INSERT OR IGNORE INTO server_quality(serverId) VALUES(?)', sid)
          if (body.audioBitrate !== undefined) {
            const rate = voiceBitrate(sid, body.audioBitrate)
            if (rate > 96) entitlements.enforce(me, 'audio.highBitrate')
            run('UPDATE server_quality SET audioBitrate=? WHERE serverId=?', rate, sid)
          }
          if (body.stream !== undefined) {
            const encoded = streamSettings(body.stream)
            if (body.stream) {
              if (body.stream.height >= 2160) entitlements.enforce(me, 'stream.uhd4k')
              else if (body.stream.height >= 1440) entitlements.enforce(me, 'stream.qhd1440')
              else if (body.stream.height >= 1080) entitlements.enforce(me, 'stream.hd1080')
              if (body.stream.fps >= 60) entitlements.enforce(me, 'stream.fps60')
              if (body.stream.mbps > 8) entitlements.enforce(me, 'stream.highBitrate')
            }
            run('UPDATE server_quality SET stream=? WHERE serverId=?', encoded, sid)
          }
          if (body.applyToAll === true)
            run(
              `UPDATE channel_settings SET audioBitrate=0 WHERE channelId IN
               (SELECT id FROM channels WHERE serverId=? AND type='voice')`,
              sid,
            )
        })
        break
      }
      case 'join': {
        const server = get('SELECT id FROM servers WHERE invite=?', text(body.invite, 256))
        requireValue(server, 'Invalid invite code.')
        run("INSERT OR IGNORE INTO members VALUES(?,?,'member')", server.id, me)
        result.serverId = server.id
        break
      }
      case 'createChannel': {
        const sid = id(body.serverId)
        admin(me, sid)
        requireValue(body.type === 'text' || body.type === 'voice')
        requireValue(
          get('SELECT count(*) AS n FROM channels WHERE serverId=?', sid).n < MAX_SERVER_CHANNELS,
          `A server can have up to ${MAX_SERVER_CHANNELS} channels.`,
        )
        result.channelId = createChannel(sid, text(body.name), body.type)
        break
      }
      case 'editChannel': {
        const c = channel(me, body.channelId)
        admin(me, c.serverId)
        const name = text(body.name)
        const topic = text(body.topic ?? '', 240, 0)
        // Zero follows the server default while keeping this channel's topic.
        let rate = 64
        if (c.type === 'voice') {
          if (body.audioBitrate === undefined)
            rate = get('SELECT audioBitrate FROM channel_settings WHERE channelId=?', c.id)?.audioBitrate ?? 0
          else {
            rate = body.audioBitrate === 0 ? 0 : voiceBitrate(c.serverId, body.audioBitrate)
            if (rate > 96) entitlements.enforce(me, 'audio.highBitrate')
          }
        }
        transaction(() => {
          run('UPDATE channels SET name=? WHERE id=?', name, c.id)
          run(
            `INSERT INTO channel_settings(channelId,topic,audioBitrate) VALUES(?,?,?)
             ON CONFLICT(channelId) DO UPDATE SET topic=excluded.topic,audioBitrate=excluded.audioBitrate`,
            c.id,
            topic,
            rate,
          )
        })
        break
      }
      case 'deleteChannel': {
        const c = channel(me, body.channelId)
        requireValue(c.type !== 'dm', 'Direct messages cannot be deleted.')
        admin(me, c.serverId)
        const keys = transaction(() => {
          if (c.type === 'text')
            requireValue(
              get("SELECT count(*) AS n FROM channels WHERE serverId=? AND type='text'", c.serverId).n > 1,
              'A server needs at least one text channel.',
            )
          return purgeChannels([c.id])
        })
        if (c.type === 'voice') {
          addons.closeRoom(c.id)
          events.closeRooms([c.id])
        }
        await removeFiles(keys)
        break
      }
      case 'deleteServer': {
        const sid = id(body.serverId)
        requireValue(member(me, sid) === 'owner', 'Only the server owner can delete this server.', 403)
        requireValue(
          get('SELECT min(id) AS id FROM servers').id !== sid,
          'The first server cannot be deleted.',
          403,
        )
        const voices = voiceChannels(sid)
        const removeMusic = addons.leaving(sid)
        const keys = transaction(() => {
          const keys = purgeChannels(all('SELECT id FROM channels WHERE serverId=?', sid).map((c) => c.id))
          run('DELETE FROM boosts WHERE serverId=?', sid)
          run('DELETE FROM profiles WHERE serverId=?', sid)
          run('DELETE FROM members WHERE serverId=?', sid)
          run('DELETE FROM server_quality WHERE serverId=?', sid)
          run('DELETE FROM server_pages WHERE serverId=?', sid)
          run('DELETE FROM servers WHERE id=?', sid)
          return keys
        })
        events.closeRooms(voices)
        await removeFiles(keys)
        await removeMusic()
        break
      }
      case 'transfer': {
        const sid = id(body.serverId),
          uid = id(body.userId)
        requireValue(member(me, sid) === 'owner', 'Only the server owner can transfer ownership.', 403)
        requireValue(uid !== me && !suspended(uid) && member(uid, sid), 'Choose a member of this server.')
        transaction(() => {
          run("UPDATE members SET role='owner' WHERE serverId=? AND userId=?", sid, uid)
          run("UPDATE members SET role='admin' WHERE serverId=? AND userId=?", sid, me)
          if (sid === get('SELECT min(id) AS id FROM servers').id) run('DELETE FROM admin_sessions')
        })
        break
      }
      case 'leave': {
        const sid = id(body.serverId)
        const role = member(me, sid)
        requireValue(role, 'You are not a member of this server.', 403)
        requireValue(role !== 'owner', 'Transfer ownership or delete the server first.', 403)
        transaction(() => {
          run('DELETE FROM boosts WHERE serverId=? AND userId=?', sid, me)
          run('DELETE FROM profiles WHERE serverId=? AND userId=?', sid, me)
          run('DELETE FROM members WHERE serverId=? AND userId=?', sid, me)
        })
        events.kick(me, voiceChannels(sid))
        break
      }
      case 'role':
      case 'kick': {
        const sid = id(body.serverId),
          uid = id(body.userId)
        const role = admin(me, sid)
        const target = member(uid, sid)
        requireValue(
          target && target !== 'owner' && (role === 'owner' || (target === 'member' && action === 'kick')),
          'You cannot change this member.',
          403,
        )
        if (action === 'role') {
          requireValue(['admin', 'member'].includes(body.role))
          run('UPDATE members SET role=? WHERE serverId=? AND userId=?', body.role, sid, uid)
        } else {
          transaction(() => {
            run('DELETE FROM members WHERE serverId=? AND userId=?', sid, uid)
            run('DELETE FROM profiles WHERE serverId=? AND userId=?', sid, uid)
            run('UPDATE servers SET invite=? WHERE id=?', random(16), sid)
          })
          events.kick(uid, voiceChannels(sid))
        }
        break
      }
      case 'block': {
        const uid = id(body.userId)
        requireValue(typeof body.block === 'boolean')
        requireValue(uid !== me && get('SELECT id FROM users WHERE id=?', uid), 'Choose another user.')
        const a = Math.min(me, uid),
          b = Math.max(me, uid)
        // User IDs are consecutive. Nobody may walk through them to list the members of Lucid.
        requireValue(!body.block || related(me, uid), 'Choose another user.')
        if (!body.block) {
          run('DELETE FROM blocks WHERE userId=? AND blockedId=?', me, uid)
          break
        }
        transaction(() => {
          run('INSERT OR IGNORE INTO blocks VALUES(?,?)', me, uid)
          run('DELETE FROM friends WHERE a=? AND b=?', a, b)
        })
        const dm = get("SELECT id FROM channels WHERE type='dm' AND a=? AND b=?", a, b)
        if (dm) events.closeRooms([dm.id])
        break
      }
      case 'friend': {
        const user = get('SELECT id FROM users WHERE username=?', text(body.username, 32))
        requireValue(user && user.id !== me, 'Enter another account’s username.')
        requireValue(!blocked(me, user.id), 'You cannot add this user.', 403)
        const a = Math.min(me, user.id),
          b = Math.max(me, user.id)
        run(
          `INSERT INTO friends VALUES(?,?,?) ON CONFLICT(a,b)
          DO UPDATE SET sender=NULL WHERE sender!=excluded.sender`,
          a,
          b,
          me,
        )
        break
      }
      case 'unfriend': {
        const uid = id(body.userId)
        run('DELETE FROM friends WHERE a=? AND b=?', Math.min(me, uid), Math.max(me, uid))
        break
      }
      case 'dm': {
        const uid = id(body.userId)
        const a = Math.min(me, uid),
          b = Math.max(me, uid)
        requireValue(a !== b)
        const existing = get('SELECT id FROM channels WHERE a=? AND b=?', a, b)
        if (existing) return { channelId: existing.id }
        requireValue(!blocked(a, b), 'You cannot message this user.', 403)
        requireValue(
          get('SELECT 1 FROM friends WHERE a=? AND b=? AND sender IS NULL', a, b) ||
            get(
              'SELECT 1 FROM members x JOIN members y USING(serverId) WHERE x.userId=? AND y.userId=?',
              a,
              b,
            ),
          'Add this user as a friend first.',
          403,
        )
        result.channelId = createChannel(null, '', 'dm', a, b)
        break
      }
      case 'identitySet':
        allow('change', me)
        return encryption.publish(me, body, async () => {
          const user = get('SELECT username,salt,hash,proof FROM users WHERE id=?', me)
          const succeeded = attempt(user.username, 'password')
          requireValue(
            await checkPassword(user, body),
            body.replace === true
              ? 'Incorrect current password.'
              : 'This account already has encryption keys.',
            body.replace === true ? 403 : 409,
          )
          succeeded()
        })
      case 'vault': {
        const user = get('SELECT salt,proof FROM users WHERE id=?', me)
        return { legacy: !user.proof, vault: encryption.vault(me, user.salt) }
      }
      case 'vaultSet': {
        let user = get('SELECT id,username,salt,hash,proof FROM users WHERE id=?', me)
        requireValue(isProof(body.proof))
        const succeeded = attempt(user.username, 'password')
        requireValue(await checkPassword(user, body), 'Incorrect current password.', 403)
        succeeded()
        if (!user.proof) user = await moveToProof(user, body.proof)
        transaction(() => {
          requireValue(
            user && get('SELECT 1 FROM users WHERE id=? AND salt=?', me, user.salt),
            'Your password has changed. Try again.',
            409,
          )
          encryption.storeVault(me, body, user.salt)
        })
        events.keysChanged?.(new Set([me]))
        return {}
      }
      case 'identities':
        return encryption.identities(me, body)
      case 'channelKeys':
        return encryption.channelKeys(me, body)
      case 'epochCreate':
        allow('message', me)
        return encryption.createEpoch(me, body)
      case 'epochPending':
        return encryption.pending(me)
      case 'epochShare':
        allow('read', me)
        return encryption.share(me, body)
      case 'epochUnreadable':
        return encryption.unreadable(me, body)
      case 'messages':
        return history(me, body)
      case 'markRead': {
        const c = channel(me, body.channelId)
        const mid = id(body.messageId)
        requireValue(
          get('SELECT 1 FROM messages WHERE id=? AND channelId=?', mid, c.id),
          'Message not found.',
          404,
        )
        run(
          'INSERT INTO reads VALUES(?,?,?) ON CONFLICT(channelId,userId) DO UPDATE SET messageId=max(messageId,excluded.messageId)',
          c.id,
          me,
          mid,
        )
        return {}
      }
      case 'seen': {
        entitlements.enforce(me, 'chat.seen')
        const mid = id(body.messageId)
        const row = get('SELECT userId,channelId FROM messages WHERE id=?', mid)
        requireValue(row, 'Message not found.', 404)
        channel(me, row.channelId)
        const { n } = get(
          'SELECT count(*) AS n FROM reads WHERE channelId=? AND messageId>=? AND userId<>?',
          row.channelId,
          mid,
          row.userId,
        )
        return { count: n }
      }
      case 'send':
        return send(me, body)
      case 'file':
      case 'edit':
      case 'delete':
      case 'pin':
      case 'react':
        return messageAction(me, action, body)
      case 'inviteVoice':
      case 'moveVoice': {
        const to = channel(me, body.channelId)
        const uid = id(body.userId)
        requireValue(
          to.type === 'voice' && uid !== me && member(uid, to.serverId) && !blocked(me, uid),
          'Choose a member of this server.',
          403,
        )
        const move = action === 'moveVoice'
        const target = events.presence(uid)
        const from = target.voice?.voiceId
        if (move) {
          const role = admin(me, to.serverId)
          const theirRole = member(uid, to.serverId)
          requireValue(
            theirRole !== 'owner' && (role === 'owner' || theirRole === 'member'),
            'You cannot move this member.',
            403,
          )
          requireValue(
            from && from === body.from && from !== to.id && voiceChannels(to.serverId).includes(from),
            'They are no longer in that voice channel.',
            409,
          )
        } else requireValue(from !== to.id, 'Already in this channel.', 409)
        requireValue(target.online, 'This member is offline.', 409)
        const now = Date.now()
        const key = me + ':' + uid + ':' + action
        requireValue((lastVoiceAction.get(key) ?? 0) <= now, 'Wait before trying again.', 429)
        requireValue(
          events.deliver(uid, { type: action, channelId: to.id, userId: me, ...(move ? { from } : {}) }),
          'Member must update Lucid first.',
          409,
        )
        if (lastVoiceAction.size > 1000)
          for (const [k, v] of lastVoiceAction) if (v < now) lastVoiceAction.delete(k)
        lastVoiceAction.set(key, now + (move ? 3000 : 15000))
        return {}
      }
      case 'addonInstall':
        await addons.install(me, body)
        break
      case 'player':
        addons.control(me, body)
        break
      case 'musicLibrary':
        return addons.library(me, body)
      case 'musicDelete':
        await addons.deleteTrack(me, body)
        break
      case 'spotifyApp':
        addons.setSpotifyApp(me, body)
        break
      case 'diagReport': {
        entitlements.enforce(me, 'app.diagnostics')
        return diagnostics.submit(me, body)
      }
      case 'voice': {
        const c = channel(me, body.channelId)
        requireValue(c.type !== 'text', 'Select a voice channel.')
        // An app that cannot encrypt would hear nothing and send its own voice openly.
        requireValue(body.encrypted === true, UPDATE_TO_CALL, 409)
        requireValue(!blockedChannel(c), 'You cannot call this user.', 403)
        const { displayName } = get('SELECT displayName FROM users WHERE id=?', me)
        const route = fleet.select(
          me,
          c,
          body.pings,
          body.smart === true ? { via, alternate: body.alternate === true, avoid: body.avoid } : undefined,
        )
        const token = new AccessToken(route.lk, route.secret, {
          identity: String(me),
          name: displayName,
          ttl: '5m',
          metadata: loginTag(session.hash),
        })
        token.addGrant({
          roomJoin: true,
          room: `channel-${c.id}`,
          canPublish: true,
          canSubscribe: true,
          ...tokenSources(callGrant(me)),
        })
        return { token: await token.toJwt(), host: route.host, nodeId: route.node, turn: route.turn }
      }
      default:
        throw new RequestError('Unknown action.', 404)
    }
    // These can change members or an owner that this member shares no server with.
    const wide = action === 'vip' || action === 'pass' || action === 'transfer'
    events.changed(wide || !before ? undefined : before.union(audience(me)))
    return result
  }
  function download(me, mid) {
    const file = get(
      'SELECT f.storageKey,f.size,m.channelId FROM large_files f JOIN messages m ON m.id=f.messageId WHERE f.messageId=?',
      id(mid),
    )
    requireValue(file, 'File unavailable.', 404)
    channel(me, file.channelId)
    return { size: file.size, path: join(storage, file.storageKey) }
  }
  return {
    fleet,
    entitlements,
    subscriptions,
    addons,
    allow,
    checkSpace: async () => checkSpace(await statfs(dirname(config.DB))),
    panel: (session) => !!get('SELECT 1 FROM admin_sessions WHERE hash=?', session.hash),
    callGrant,
    traffic,
    portal,
    login,
    sendEmailCode,
    setEmail,
    resetAccounts,
    resetPassword,
    authenticate,
    api,
    access,
    member,
    audience,
    forgetCards: looks.forgetCards,
    blocked,
    entranceSound: looks.entranceSound,
    voiceAccess,
    callLogin,
    lastSeen(uid) {
      run(
        'INSERT INTO user_activity VALUES(?,?) ON CONFLICT(userId) DO UPDATE SET lastSeen=excluded.lastSeen',
        uid,
        Date.now(),
      )
    },
    blockedChannel,
    storage,
    reserveUpload,
    download,
    send,
    close: () => {
      traffic.stop()
      addons.close()
      fleet.close()
      portal.close()
      db.close()
    },
  }
}
