import { firstFrame, moves, tooLarge } from './pictures.mts'

const day = 86400000
// A friend can try VIP once in this period. Taking a pass back within an hour does not count.
const PASS_REST = 90 * day
const PASS_UNDO = 3600000
const premium = { decoration: 'royal', effect: 'eclipse', nameStyle: 'prism' }
const cosmeticFields = ['decoration', 'scene', 'nameStyle', 'effect']
const media = ['avatar', 'banner', 'background']
// The feature behind each visible part of a profile.
const lookFeature = {
  decoration: 'profile.frames',
  scene: 'profile.scenes',
  nameStyle: 'profile.nameStyles',
  effect: 'profile.effects',
  accent: 'profile.colors',
  color: 'profile.colors',
  avatar: 'profile.avatar',
  banner: 'profile.banner',
  background: 'profile.background',
}
// Added to a picture ID in place of an animation its owner may not show.
const STILL = '.still'
const STILLS_KEPT = 16 * 1024 * 1024
// Per member: unsaved uploads and the decoded size of every stored image.
const UNSAVED_PICTURES = 12
const UNSAVED_GRACE = 10 * 60000
const PICTURE_BYTES = 64 * 1024 * 1024
const unreferenced = `userId=? AND NOT EXISTS (SELECT 1 FROM profiles p WHERE p.userId=pictures.userId AND
 pictures.id IN (json_extract(p.data,'$.avatar'),json_extract(p.data,'$.banner'),json_extract(p.data,'$.background')))
 AND NOT EXISTS (SELECT 1 FROM server_pages s WHERE s.picture=pictures.id)`
const schema = `
CREATE TABLE IF NOT EXISTS profiles (
 userId INTEGER REFERENCES users, serverId INTEGER, data TEXT NOT NULL, PRIMARY KEY(userId,serverId)
);
CREATE TABLE IF NOT EXISTS pictures (
 id TEXT PRIMARY KEY, userId INTEGER REFERENCES users, created INTEGER, data TEXT
);
CREATE TABLE IF NOT EXISTS people (
 userId INTEGER PRIMARY KEY REFERENCES users, joined INTEGER, vip INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS passes (
 sender INTEGER REFERENCES users, userId INTEGER PRIMARY KEY REFERENCES users, expires INTEGER
);
CREATE TABLE IF NOT EXISTS pass_history (
 userId INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE, last INTEGER NOT NULL
);
INSERT OR IGNORE INTO pass_history SELECT userId,expires-${14 * day} FROM passes;
CREATE TABLE IF NOT EXISTS server_pages (
 serverId INTEGER PRIMARY KEY REFERENCES servers ON DELETE CASCADE,
 picture TEXT NOT NULL DEFAULT '', bio TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS server_page_pictures ON server_pages(picture);
CREATE TABLE IF NOT EXISTS boosts (
 id INTEGER PRIMARY KEY, serverId INTEGER REFERENCES servers, userId INTEGER REFERENCES users,
 FOREIGN KEY(serverId,userId) REFERENCES members(serverId,userId) ON DELETE CASCADE
);
`
export function customization({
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
}) {
  db.exec(schema)
  // Every look is open to everyone since VIP left the app.
  const isPremiumCosmetic = () => false
  function publicLook(data, isVip) {
    const look = JSON.parse(data || '{}')
    if (!isVip) for (const k of cosmeticFields) if (isPremiumCosmetic(k, look[k])) look[k] = ''
    return look
  }
  // Pictures never change under their ID, so one look at the first bytes is enough.
  const motion = new Map()
  function animated(key) {
    if (!motion.has(key)) {
      const head = get('SELECT substr(data,1,90000) AS head FROM pictures WHERE id=?', key)?.head ?? ''
      motion.set(key, moves(Buffer.from(head.slice(head.indexOf(',') + 1), 'base64')))
    }
    return motion.get(key)
  }
  // What others see. A locked choice is hidden here and stays saved, so it returns with the access.
  function shownLook(look, features) {
    if (!features) return look
    const out = { ...look }
    for (const [k, feature] of Object.entries(lookFeature))
      if (out[k] && features[feature] !== 'enabled') out[k] = ''
    if (features['profile.vipCosmetics'] !== 'enabled')
      for (const k of cosmeticFields) if (isPremiumCosmetic(k, out[k])) out[k] = ''
    if (features['profile.animatedMedia'] !== 'enabled')
      for (const k of media) if (out[k] && animated(out[k])) out[k] += STILL
    return out
  }
  const ownerId = () => get("SELECT userId FROM members WHERE role='owner' ORDER BY serverId LIMIT 1")?.userId
  const permanent = (uid) => uid === ownerId() || !!get('SELECT vip FROM people WHERE userId=?', uid)?.vip
  const vip = (uid) =>
    entitlements
      ? entitlements.allowed(uid, 'profile.vipCosmetics')
      : permanent(uid) || !!get('SELECT 1 FROM passes WHERE userId=? AND expires>?', uid, Date.now())
  // What everyone sees of one member, apart from presence. A state reads this for every
  // member it shows, so it is kept until something other than presence changes.
  // A subscription or a pass that starts or ends by itself ends the card at that moment.
  const CARD_MS = 5000
  const cards = new Map()
  let outside
  // Keeps its value until another program writes to the database file.
  const outsideWrites = () => get('PRAGMA data_version').data_version
  function card(uid) {
    const now = Date.now()
    const known = cards.get(uid)
    if (known && known.until > now) return known
    const features = entitlements?.featuresFor(uid)
    const isVip = features ? features['profile.vipCosmetics'] === 'enabled' : vip(uid)
    const turn = get(
      `SELECT min(at) AS at FROM (SELECT starts AS at FROM subscriptions WHERE userId=?
       UNION ALL SELECT expires FROM subscriptions WHERE userId=?
       UNION ALL SELECT expires FROM passes WHERE userId=?) WHERE at>?`,
      uid,
      uid,
      uid,
      now,
    ).at
    const made = {
      until: Math.min(now + CARD_MS, turn ?? Infinity),
      user: get('SELECT id,username,displayName,status FROM users WHERE id=?', uid),
      extra: { vip: isVip },
      looks: [],
    }
    const joined = get('SELECT joined FROM people WHERE userId=?', uid)?.joined
    if (joined) made.extra.joined = joined
    if (entitlements) made.extra.role = entitlements.roleBadge(entitlements.userRole(uid))
    for (const p of all('SELECT serverId,data FROM profiles WHERE userId=?', uid)) {
      const look = features ? shownLook(JSON.parse(p.data || '{}'), features) : publicLook(p.data, isVip)
      if (!p.serverId) Object.assign(made.extra, look)
      else if (!features || features['profile.serverProfiles'] === 'enabled')
        made.looks.push([p.serverId, look])
    }
    if (cards.size >= 20000) cards.clear()
    cards.set(uid, made)
    return made
  }
  function refreshCards() {
    const writes = outsideWrites()
    if (writes !== outside) cards.clear()
    outside = writes
  }
  // `strangers` are people this member only blocked or asked. They show a name and a picture.
  function decorate(me, state, strangers) {
    state.ownerId = ownerId()
    state.passes = all('SELECT userId,expires FROM passes WHERE sender=? AND expires>?', me, Date.now())
    if (entitlements) state.features = entitlements.featuresFor(me)
    const scopes = new Map()
    for (const server of state.servers) {
      server.boosts = all('SELECT userId FROM boosts WHERE serverId=? ORDER BY id', server.id).map(
        (r) => r.userId,
      )
      const max = server.boosts.length >= 2 ? 256 : server.boosts.length ? 192 : 128
      server.quality.audioBitrate = Math.min(server.quality.audioBitrate, max)
      for (const channel of server.channels) {
        if (channel.type === 'voice') {
          channel.usesServerBitrate = !channel.audioBitrate
          channel.audioBitrate = Math.min(channel.audioBitrate || server.quality.audioBitrate, max)
        } else channel.audioBitrate ??= 64
      }
      for (const m of server.members) scopes.set(server.id + '/' + m.userId, m)
    }
    for (const u of state.users) {
      const { extra, looks } = card(u.id)
      if (strangers?.has(u.id)) {
        if (extra.avatar) u.avatar = extra.avatar
        continue
      }
      Object.assign(u, extra)
      if (u.id === me) {
        state.canShare = permanent(me) && (!entitlements || entitlements.allowed(me, 'app.friendPasses'))
        state.passUntil = get(
          'SELECT expires FROM passes WHERE userId=? AND expires>?',
          me,
          Date.now(),
        )?.expires
      }
      for (const [serverId, look] of looks) {
        const m = scopes.get(serverId + '/' + u.id)
        if (m) m.look = look
      }
    }
    return state
  }
  function upload(me, body) {
    if (
      entitlements &&
      !entitlements.allowed(me, 'profile.avatar') &&
      !entitlements.allowed(me, 'profile.banner') &&
      !entitlements.allowed(me, 'profile.background') &&
      !entitlements.allowed(me, 'app.serverPage')
    ) {
      entitlements.enforce(me, 'profile.avatar')
    }
    const data = body.data
    requireValue(typeof data === 'string' && data.length <= 11184850, 'Choose an image up to 8 MiB.')
    const match = /^data:image\/(gif|png|jpeg|webp);base64,/i.exec(data)
    requireValue(match, 'Choose a GIF, PNG, JPEG or WebP image.')
    const encoded = data.slice(match[0].length)
    const bytes = Buffer.from(encoded, 'base64')
    const fmt = match[1].toLowerCase()
    if (entitlements && moves(bytes)) entitlements.enforce(me, 'profile.animatedMedia')
    const signature = { gif: '47494638', png: '89504e470d0a1a0a', jpeg: 'ffd8ff', webp: '52494646' }[fmt]
    requireValue(
      bytes.length <= 8388608 &&
        bytes.toString('base64') === encoded &&
        bytes.subarray(0, 8).toString('hex').startsWith(signature) &&
        (fmt !== 'webp' || bytes.toString('ascii', 8, 12) === 'WEBP'),
      'Invalid image.',
    )
    requireValue(
      !tooLarge(bytes, bytes.length, true),
      'This image has too many pixels. Choose one up to 25 megapixels, or an animation up to 4K.',
      413,
    )
    const key = random(18)
    transaction(() => {
      run(`DELETE FROM pictures WHERE ${unreferenced} AND created<?`, me, Date.now() - UNSAVED_GRACE)
      requireValue(
        get(`SELECT count(*) AS n FROM pictures WHERE ${unreferenced}`, me).n < UNSAVED_PICTURES,
        'Save your profile before adding more images, or try again in 10 minutes.',
        429,
      )
      // Both supported prefix lengths (22 and 23) give the same integer quartet
      // count after subtracting 22. Deduct one decoded byte per padding character.
      const stored = get(
        `SELECT coalesce(sum(((octet_length(data)-22)/4)*3 - (2-length(rtrim(substr(data,-2),'=')))),0) AS n
         FROM pictures WHERE userId=?`,
        me,
      ).n
      requireValue(
        stored + bytes.length <= PICTURE_BYTES,
        'Your profile images are limited to 64 MiB in total. Remove images you no longer use first.',
        413,
      )
      run('INSERT INTO pictures VALUES(?,?,?,?)', key, me, Date.now(), data)
    })
    return { id: key }
  }
  // Still versions made before. Cutting one out of a large animation takes the whole core a moment.
  const stills = new Map()
  let stillBytes = 0
  function picture(me, body) {
    const asked = text(body.id, 32)
    const still = asked.endsWith(STILL)
    const key = still ? asked.slice(0, -STILL.length) : asked
    const owner = get('SELECT userId FROM pictures WHERE id=?', key)?.userId
    if (owner !== me) {
      const linked = all('SELECT serverId,data FROM profiles WHERE userId=?', owner || 0).some((p) => {
        const look = JSON.parse(p.data)
        if (!media.some((k) => look[k] === key)) return false
        if (p.serverId) return member(me, p.serverId) && member(owner, p.serverId)
        return (
          get(
            'SELECT 1 FROM members a JOIN members b USING(serverId) WHERE a.userId=? AND b.userId=?',
            me,
            owner,
          ) ||
          get('SELECT 1 FROM friends WHERE a=? AND b=?', Math.min(me, owner), Math.max(me, owner)) ||
          get(
            "SELECT 1 FROM channels WHERE type='dm' AND a=? AND b=?",
            Math.min(me, owner),
            Math.max(me, owner),
          )
        )
      })
      // A server's picture is open to the members of that server.
      requireValue(
        linked ||
          get(
            `SELECT 1 FROM server_pages s JOIN members m ON m.serverId=s.serverId
             WHERE s.picture=? AND m.userId=?`,
            key,
            me,
          ),
        'Image unavailable.',
        404,
      )
    }
    const stored = get('SELECT data FROM pictures WHERE id=?', key)
    if (!still || !stored) return stored
    const kept = stills.get(key)
    if (kept) {
      stills.delete(key)
      stills.set(key, kept)
      return kept
    }
    const comma = stored.data.indexOf(',')
    const frame = firstFrame(Buffer.from(stored.data.slice(comma + 1), 'base64'))
    requireValue(frame, 'Image unavailable.', 404)
    const cut = { data: stored.data.slice(0, comma + 1) + frame.toString('base64') }
    stills.set(key, cut)
    stillBytes += cut.data.length
    for (const [old, { data }] of stills) {
      if (stillBytes <= STILLS_KEPT) break
      stills.delete(old)
      stillBytes -= data.length
    }
    return cut
  }
  function update(me, body, internal = false) {
    // Older clients sent the current serverId even for a global status edit.
    const sid = body.scope === 'server' ? id(body.serverId) : 0
    if (sid) requireValue(member(me, sid), 'Join this server first.', 403)
    if (sid && body.reset === true) {
      run('DELETE FROM profiles WHERE userId=? AND serverId=?', me, sid)
      return
    }
    if (!internal && entitlements && sid) entitlements.enforce(me, 'profile.serverProfiles')
    const saved = get('SELECT data FROM profiles WHERE userId=? AND serverId=?', me, sid)?.data
    const look = entitlements ? JSON.parse(saved || '{}') : publicLook(saved, vip(me))
    const seen = shownLook(look, entitlements?.featuresFor(me))
    // Clients send the whole profile. A value the member did not touch keeps what is saved,
    // also when a lock hides it at the moment.
    const same = (k, value) => value === (seen[k] ?? '') || value === (look[k] ?? '')
    const fieldFeature = {
      bio: 'profile.bioAndPronouns',
      pronouns: 'profile.bioAndPronouns',
      decoration: 'profile.frames',
      nameStyle: 'profile.nameStyles',
      effect: 'profile.effects',
      scene: 'profile.scenes',
      entranceSound: 'audio.customSounds',
    }
    for (const [k, max] of Object.entries({
      bio: 320,
      pronouns: 40,
      decoration: 48,
      nameStyle: 48,
      effect: 48,
      scene: 48,
      entranceSound: 48,
    })) {
      if (body[k] === undefined) continue
      const value = text(body[k], max, 0)
      if (same(k, value)) continue
      if (!internal && value) {
        if (entitlements) {
          entitlements.enforce(me, fieldFeature[k])
          if (isPremiumCosmetic(k, value)) entitlements.enforce(me, 'profile.vipCosmetics')
        } else {
          requireValue(!isPremiumCosmetic(k, value) || vip(me), 'This style needs VIP.', 403)
        }
      }
      look[k] = value
    }
    for (const k of ['accent', 'color'])
      if (body[k] !== undefined) {
        requireValue(typeof body[k] === 'string' && /^(#[0-9a-f]{6})?$/i.test(body[k]), 'Invalid color.')
        if (same(k, body[k])) continue
        if (!internal && entitlements && body[k]) {
          entitlements.enforce(me, 'profile.colors')
        }
        look[k] = body[k]
      }
    for (const k of media)
      if (body[k] !== undefined) {
        const key = text(body[k], 32, 0)
        if (same(k, key)) continue
        if (key) {
          const own = get('SELECT 1 FROM pictures WHERE id=? AND userId=?', key, me)
          requireValue(own, 'Upload your own image first.', 403)
          if (!internal && entitlements) {
            entitlements.enforce(me, 'profile.' + k)
            if (animated(key)) entitlements.enforce(me, 'profile.animatedMedia')
          }
        }
        look[k] = key
      }
    if (!internal && entitlements && body.status != null) {
      const nextStatus = text(body.status, 100, 0)
      const currentStatus = sid
        ? (look.status ?? '')
        : (get('SELECT status FROM users WHERE id=?', me)?.status ?? '')
      if (nextStatus && nextStatus !== currentStatus) entitlements.enforce(me, 'profile.bioAndPronouns')
    }
    transaction(() => {
      if (sid) {
        if (body.displayName != null) look.displayName = text(body.displayName)
        if (body.status != null) look.status = text(body.status, 100, 0)
      } else {
        if (body.displayName != null)
          run('UPDATE users SET displayName=? WHERE id=?', text(body.displayName), me)
        if (body.status != null) run('UPDATE users SET status=? WHERE id=?', text(body.status, 100, 0), me)
      }
      run('INSERT OR REPLACE INTO profiles VALUES(?,?,?)', me, sid, JSON.stringify(look))
      run(
        "DELETE FROM pictures WHERE userId=? AND created<? AND NOT EXISTS (SELECT 1 FROM profiles p WHERE p.userId=? AND pictures.id IN (json_extract(data,'$.avatar'),json_extract(data,'$.banner'),json_extract(data,'$.background'))) AND NOT EXISTS (SELECT 1 FROM server_pages s WHERE s.picture=pictures.id)",
        me,
        Date.now() - day,
        me,
      )
    })
  }
  const serverPage = (sid) =>
    get('SELECT picture,bio FROM server_pages WHERE serverId=?', sid) ?? { picture: '', bio: '' }
  /** The picture and the bio of a server. The caller has checked that `me` may edit it. */
  function editServerPage(me, sid, body) {
    const saved = serverPage(sid)
    const next = {
      picture: body.picture === undefined ? saved.picture : text(body.picture, 32, 0),
      bio: body.bio === undefined ? saved.bio : text(body.bio, 320, 0),
    }
    if (next.picture === saved.picture && next.bio === saved.bio) return
    const adds = (next.picture && next.picture !== saved.picture) || (next.bio && next.bio !== saved.bio)
    if (adds && entitlements) entitlements.enforce(me, 'app.serverPage')
    if (next.picture && next.picture !== saved.picture) {
      const own = get('SELECT 1 FROM pictures WHERE id=? AND userId=?', next.picture, me)
      requireValue(own, 'Upload your own image first.', 403)
      if (entitlements && animated(next.picture)) entitlements.enforce(me, 'profile.animatedMedia')
    }
    run('INSERT OR REPLACE INTO server_pages VALUES(?,?,?)', sid, next.picture, next.bio)
  }
  function revokeStyle(uid) {
    if (vip(uid)) return
    for (const p of all('SELECT serverId,data FROM profiles WHERE userId=?', uid))
      run(
        'UPDATE profiles SET data=? WHERE serverId=? AND userId=?',
        JSON.stringify(publicLook(p.data, false)),
        p.serverId,
        uid,
      )
  }
  function grant(me, body) {
    const uid = id(body.userId)
    requireValue(me === ownerId() && uid !== me, 'Only the original server owner can assign VIP.', 403)
    requireValue(typeof body.vip === 'boolean' && get('SELECT id FROM users WHERE id=?', uid))
    transaction(() => {
      run(
        'INSERT INTO people(userId,vip) VALUES(?,?) ON CONFLICT(userId) DO UPDATE SET vip=excluded.vip',
        uid,
        +body.vip,
      )
      run('DELETE FROM passes WHERE userId=?', uid)
      if (entitlements) entitlements.syncLegacyVip(uid, body.vip)
      if (!body.vip) {
        revokeStyle(uid)
        const guests = all('SELECT userId FROM passes WHERE sender=?', uid)
        run('DELETE FROM passes WHERE sender=?', uid)
        for (const g of guests) revokeStyle(g.userId)
      }
    })
  }
  function pass(me, body) {
    const uid = id(body.userId)
    requireValue(permanent(me), 'Only permanent VIP members can share passes.', 403)
    if (body.revoke) {
      if (run('DELETE FROM passes WHERE sender=? AND userId=?', me, uid).changes)
        run('DELETE FROM pass_history WHERE userId=? AND last>?', uid, Date.now() - PASS_UNDO)
      revokeStyle(uid)
      return
    }
    if (entitlements) entitlements.enforce(me, 'app.friendPasses')
    requireValue(
      get('SELECT 1 FROM friends WHERE a=? AND b=? AND sender IS NULL', Math.min(me, uid), Math.max(me, uid)),
      'Choose a friend.',
    )
    run('DELETE FROM passes WHERE expires<=?', Date.now())
    // A pass can exist without VIP access when an admin has turned that access off.
    requireValue(
      !vip(uid) && !get('SELECT 1 FROM passes WHERE userId=?', uid),
      'Your friend already has VIP.',
    )
    requireValue(
      get('SELECT count(*) n FROM passes WHERE sender=?', me).n < 3,
      'All three friend passes are in use.',
    )
    const next = (get('SELECT last FROM pass_history WHERE userId=?', uid)?.last ?? 0) + PASS_REST
    requireValue(
      next <= Date.now(),
      `Your friend already tried VIP. They can get another pass from ${new Date(next).toISOString().slice(0, 10)}.`,
    )
    run('INSERT INTO passes VALUES(?,?,?)', me, uid, Date.now() + 14 * day)
    run('INSERT OR REPLACE INTO pass_history VALUES(?,?)', uid, Date.now())
  }
  function boost(me, body, internal = false) {
    const sid = id(body.serverId)
    requireValue(member(me, sid), 'Join this server first.', 403)
    if (body.remove)
      run(
        'DELETE FROM boosts WHERE id=(SELECT id FROM boosts WHERE userId=? AND serverId=? LIMIT 1)',
        me,
        sid,
      )
    else {
      if (!internal && entitlements) entitlements.enforce(me, 'app.boosts')
      requireValue(
        get('SELECT count(*) n FROM boosts WHERE userId=?', me).n < 2,
        'Move one of your two boosts first.',
      )
      run('INSERT INTO boosts(serverId,userId) VALUES(?,?)', sid, me)
    }
  }
  function entranceSound(uid, serverId = 0) {
    if (entitlements && !entitlements.allowed(uid, 'audio.customSounds')) return ''
    if (serverId) {
      const serverLook = JSON.parse(
        get('SELECT data FROM profiles WHERE userId=? AND serverId=?', uid, serverId)?.data || '{}',
      )
      if (typeof serverLook.entranceSound === 'string' && serverLook.entranceSound)
        return serverLook.entranceSound
    }
    const globalLook = JSON.parse(
      get('SELECT data FROM profiles WHERE userId=? AND serverId=0', uid)?.data || '{}',
    )
    return typeof globalLook.entranceSound === 'string' ? globalLook.entranceSound : ''
  }
  return {
    decorate,
    card,
    forgetCards: () => cards.clear(),
    refreshCards,
    upload,
    picture,
    update,
    grant,
    pass,
    boost,
    revokeStyle,
    serverPage,
    editServerPage,
    entranceSound,
  }
}
