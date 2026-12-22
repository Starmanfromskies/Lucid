import { createHash, randomBytes } from 'node:crypto'

export const DEFAULT_LAUNCH_PHRASES = [
  'Lucid Dreams',
  'Lucid Games',
  'Chat in lucidity',
  'Lucid Nights',
  'Lucid Mornings',
  'Lucid Moments',
  'Lucid Voices',
  'Lucid Lobbies',
  'Lucid After Dark',
  'A little more Lucid',
  'Get Lucid together',
  'Stay Lucid, stay close',
  'See you in Lucid',
  'Meet me on Lucid',
  'Lucid by moonlight',
  'A Lucid state of play',
  'Dream in stereo',
  'One more round?',
  'Save me a spot',
  'Same crew, new game',
  'Take the scenic route',
  'Co-op starts here',
  'Side quests welcome',
  'Your turn to host',
  'Ready when you are',
  'Bring the whole party',
  'Meet you at spawn',
  'Good game, great company',
  'Make room for one more',
  'Every night is game night',
  'Somewhere between matches',
  'The lobby is half the fun',
  'From hello to overtime',
  'Long calls, short nights',
  'Talk past midnight',
  'Just one more story',
  'Catch up in a whisper',
  'Come as you sound',
  'Say it out loud',
  'Find your frequency',
  'Same wavelength',
  'Laughter travels fast',
  'Miles apart, one room',
  'A voice away',
  'Home is a familiar voice',
  'Make a little noise',
  'Share the good bits',
  'Show us your screen',
  'Give us the play-by-play',
  'Tell me everything',
  'Did you see that?',
  'Put the kettle on',
  'Where were we?',
]

export const PORTAL_SECTIONS = [
  'frame',
  'scene',
  'nameStyle',
  'effect',
  'profileTheme',
  'appTheme',
  'patchNote',
  'announcement',
  'cameraBackground',
  'expression',
  'game',
]

const SECTION_TO_MANIFEST_KEY = {
  frame: 'frames',
  scene: 'scenes',
  nameStyle: 'nameStyles',
  effect: 'effects',
  profileTheme: 'profileThemes',
  appTheme: 'appThemes',
  patchNote: 'patchNotes',
  announcement: 'announcements',
  cameraBackground: 'cameraBackgrounds',
  expression: 'expressions',
  game: 'games',
}

const FIELD_TO_SECTION = {
  decoration: 'frame',
  scene: 'scene',
  nameStyle: 'nameStyle',
  effect: 'effect',
}

const ALLOWED_MIMES = new Set(['image/png', 'image/webp', 'image/gif', 'image/jpeg', 'image/svg+xml'])
const MAX_ASSET_BYTES = 4 * 1024 * 1024
const MAX_CONFIG_BYTES = 32 * 1024
const ITEM_ID_RE = /^[A-Za-z0-9_-]{2,40}$/
const PHRASE_ID_RE = /^[A-Za-z0-9_-]{1,40}$/
const ASSET_ID_RE = /^[A-Za-z0-9_-]{4,64}$/

const schema = `
CREATE TABLE IF NOT EXISTS portal_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_phrases (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  weight INTEGER NOT NULL DEFAULT 10,
  sortOrder INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  isNew INTEGER NOT NULL DEFAULT 0,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_items (
  id TEXT PRIMARY KEY,
  section TEXT NOT NULL,
  label TEXT NOT NULL,
  groupName TEXT NOT NULL DEFAULT 'Portal',
  config TEXT NOT NULL DEFAULT '{}',
  assetId TEXT NOT NULL DEFAULT '',
  vip INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  isNew INTEGER NOT NULL DEFAULT 1,
  newUntil INTEGER NOT NULL DEFAULT 0,
  sortOrder INTEGER NOT NULL DEFAULT 0,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_assets (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  createdAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS portal_items_section_order ON portal_items(section, sortOrder, createdAt);
CREATE INDEX IF NOT EXISTS portal_assets_sha256 ON portal_assets(sha256);
`

function decodeXmlEntities(value) {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/&#([0-9]+);?/g, (_, dec) => {
      const code = Number.parseInt(dec, 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/&colon;/gi, ':')
    .replace(/&tab;/gi, '\t')
    .replace(/&newline;/gi, '\n')
    .replace(/&amp;/gi, '&')
}

function hasDangerousUri(value) {
  const decoded = decodeXmlEntities(String(value || ''))
  const compact = decoded.replace(/[\x00-\x20]+/g, '').toLowerCase()
  return (
    /(?:javascript|vbscript):/.test(compact) ||
    /data:(?:text\/html|application\/xhtml)/.test(compact)
  )
}

function isUnsafeUseAttrs(attrs) {
  const hrefRe = /(?:^|\s)(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi
  let match
  while ((match = hrefRe.exec(attrs))) {
    const raw = match[1] ?? match[2] ?? match[3] ?? ''
    const decoded = decodeXmlEntities(raw).replace(/[\x00-\x20]+/g, '')
    if (decoded && !decoded.startsWith('#')) return true
  }
  return false
}

export function sanitizeSvg(svgText) {
  if (typeof svgText !== 'string' || !svgText.trim() || svgText.includes('\0')) {
    throw new Error('Invalid SVG markup.')
  }
  let out = svgText
    .replace(/^\uFEFF/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE\b[\s\S]*?(?:\[[\s\S]*?\]\s*)?>/gi, '')
    .replace(/<!ENTITY\b[\s\S]*?>/gi, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .trim()

  if (!/^<svg(?=[\s/>])/i.test(out) || !/(?:<\/svg\s*>|\/>)$/i.test(out)) {
    throw new Error('Invalid SVG markup: root element must be <svg>.')
  }

  const pairedDangerous =
    /<(script|foreignObject|iframe|object|embed|applet|base|link|meta)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/\s*\1\s*>/gi
  const singleDangerous =
    /<\/?(?:script|foreignObject|iframe|object|embed|applet|base|link|meta)\b(?:[^>"']|"[^"]*"|'[^']*')*\/?>/gi
  const usePaired = /<use\b((?:[^>"']|"[^"]*"|'[^']*')*)>[\s\S]*?<\/\s*use\s*>/gi
  const useSingle = /<use\b((?:[^>"']|"[^"]*"|'[^']*')*)\/?>/gi
  const styleBlock = /(<style\b(?:[^>"']|"[^"]*"|'[^']*')*>)([\s\S]*?)(<\/\s*style\s*>)/gi
  const tagRe = /<([A-Za-z][A-Za-z0-9:_-]*)(\s(?:[^>"']|"[^"]*"|'[^']*')*)?(\/?)>/g
  const attrRe = /\s+([A-Za-z_:][A-Za-z0-9:._-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

  for (let pass = 0; pass < 10; pass++) {
    const prev = out
    out = out
      .replace(pairedDangerous, '')
      .replace(singleDangerous, '')
      .replace(usePaired, (full, attrs) => (isUnsafeUseAttrs(attrs) ? '' : full))
      .replace(useSingle, (full, attrs) => (isUnsafeUseAttrs(attrs) ? '' : full))
      .replace(styleBlock, (_full, open, css, close) => {
        const cleanCss = css
          .replace(/@import\b[^;]*;?/gi, '')
          .replace(/expression\s*\([^)]*\)/gi, '')
          .replace(/(?:javascript|vbscript)\s*:/gi, '')
          .replace(/data\s*:\s*(?:text\/html|application\/xhtml)/gi, '')
        return open + cleanCss + close
      })
      .replace(tagRe, (_full, name, attrs = '', selfClose = '') => {
        if (!attrs) return `<${name}${selfClose}>`
        const cleanAttrs = attrs.replace(attrRe, (attrFull, attrName, dq, sq, uq) => {
          if (/^on[a-z]+$/i.test(attrName)) return ''
          const val = dq ?? sq ?? uq ?? ''
          if (hasDangerousUri(val)) return ''
          if (attrName.toLowerCase() === 'style' && /(?:expression\s*\(|@import)/i.test(val)) return ''
          return attrFull
        })
        return `<${name}${cleanAttrs}${selfClose}>`
      })
    if (out === prev) break
  }

  out = out
    .replace(/(?:javascript|vbscript)\s*:/gi, '')
    .replace(/data\s*:\s*(?:text\/html|application\/xhtml)/gi, '')
    .trim()

  if (!/^<svg(?=[\s/>])/i.test(out) || !/(?:<\/svg\s*>|\/>)$/i.test(out)) {
    throw new Error('Invalid SVG markup: root element must be <svg>.')
  }
  return out
}

function parseConfig(raw) {
  try {
    const parsed = JSON.parse(raw || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function parseTimestamp(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  if (typeof value === 'string' && value.trim()) {
    const asNum = Number(value)
    if (Number.isFinite(asNum) && asNum > 0) return asNum
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  }
  return 0
}

const MAX_TIMER_MS = 2 ** 31 - 1

export function createPortal({
  db,
  run,
  get,
  all,
  transaction,
  requireValue: check,
  text,
  onChange: announce,
}) {
  db.exec(schema)
  let scheduleTimer
  let closed = false

  function onChange(revision) {
    scheduleAnnouncements()
    announce?.(revision)
  }

  // The manifest leaves out announcements before their start and after their end, so clients
  // that are already open need a push at those moments.
  function scheduleAnnouncements() {
    clearTimeout(scheduleTimer)
    if (closed) return
    const now = Date.now()
    let next = Infinity
    for (const row of all("SELECT config FROM portal_items WHERE enabled=1 AND section='announcement'")) {
      const config = parseConfig(row.config)
      for (const at of [parseTimestamp(config.startsAt), parseTimestamp(config.expiresAt)])
        if (at > now && at < next) next = at
    }
    if (next === Infinity) return
    scheduleTimer = setTimeout(
      () => {
        if (Date.now() < next) scheduleAnnouncements()
        else bumpRevision()
      },
      Math.min(next - now, MAX_TIMER_MS),
    )
    scheduleTimer.unref?.()
  }

  function close() {
    closed = true
    clearTimeout(scheduleTimer)
  }

  function meta(key, fallback = '') {
    return get('SELECT value FROM portal_meta WHERE key=?', key)?.value ?? fallback
  }

  function setMeta(key, value) {
    run('INSERT OR REPLACE INTO portal_meta(key,value) VALUES(?,?)', key, String(value))
  }

  if (!get("SELECT value FROM portal_meta WHERE key='revision'")) {
    const now = Date.now()
    transaction(() => {
      run("INSERT OR IGNORE INTO portal_meta(key,value) VALUES('revision','1')")
      run("INSERT OR IGNORE INTO portal_meta(key,value) VALUES('launch_mode','random')")
      run("INSERT OR IGNORE INTO portal_meta(key,value) VALUES('launch_interval_ms','1700')")
      run("INSERT OR IGNORE INTO portal_meta(key,value) VALUES('updated_at',?)", String(now))
      if ((get('SELECT count(*) AS c FROM portal_phrases')?.c ?? 0) === 0) {
        for (let i = 0; i < DEFAULT_LAUNCH_PHRASES.length; i++) {
          run(
            'INSERT INTO portal_phrases(id,text,weight,sortOrder,enabled,isNew,createdAt,updatedAt) VALUES(?,?,?,?,1,0,?,?)',
            'builtin-' + i,
            DEFAULT_LAUNCH_PHRASES[i],
            10,
            i,
            now,
            now,
          )
        }
      }
    })
  }

  function incrementRevision(now = Date.now()) {
    const nextRev = (Number(meta('revision', '0')) || 0) + 1
    setMeta('revision', nextRev)
    setMeta('updated_at', now)
    return nextRev
  }

  function bumpRevision() {
    const nextRev = transaction(() => incrementRevision())
    onChange(nextRev)
    return nextRev
  }

  function formatPhrase(row, includeAdmin = false) {
    const base = {
      id: row.id,
      text: row.text,
      weight: Number(row.weight) || 10,
      sortOrder: Number(row.sortOrder) || 0,
      isNew: !!row.isNew,
    }
    if (!includeAdmin) return base
    return {
      ...base,
      enabled: !!row.enabled,
      createdAt: Number(row.createdAt) || 0,
      updatedAt: Number(row.updatedAt) || 0,
    }
  }

  function formatItem(row, now, includeAdmin = false) {
    const config = parseConfig(row.config)
    const newUntil = Number(row.newUntil) || 0
    const isNew = !!row.isNew && (!newUntil || newUntil > now)
    const base = {
      id: row.id,
      section: row.section,
      label: row.label,
      group: row.groupName,
      config,
      assetId: row.assetId || undefined,
      assetUrl: row.assetId ? '/portal/asset/' + row.assetId : undefined,
      vip: !!row.vip,
      isNew,
      newUntil,
      sortOrder: Number(row.sortOrder) || 0,
      createdAt: Number(row.createdAt) || 0,
      updatedAt: Number(row.updatedAt) || 0,
    }
    if (!includeAdmin) return base
    return {
      ...base,
      enabled: !!row.enabled,
    }
  }

  function manifest() {
    const now = Date.now()
    const revision = Number(meta('revision', '1')) || 1
    const updatedAt = Number(meta('updated_at', '0')) || 0
    const mode = meta('launch_mode', 'random') === 'sequential' ? 'sequential' : 'random'
    const intervalMs = Number(meta('launch_interval_ms', '1700')) || 1700
    const phrases = all(
      'SELECT id,text,weight,sortOrder,isNew FROM portal_phrases WHERE enabled=1 ORDER BY sortOrder ASC, createdAt ASC, id ASC',
    ).map((row) => formatPhrase(row, false))

    const out = {
      revision,
      updatedAt,
      launch: {
        mode,
        intervalMs,
        phrases,
      },
      frames: [],
      scenes: [],
      nameStyles: [],
      effects: [],
      profileThemes: [],
      appThemes: [],
      patchNotes: [],
      announcements: [],
      cameraBackgrounds: [],
      expressions: [],
      games: [],
    }

    const rows = all(
      'SELECT * FROM portal_items WHERE enabled=1 ORDER BY sortOrder ASC, createdAt ASC, id ASC',
    )
    for (const row of rows) {
      const key = SECTION_TO_MANIFEST_KEY[row.section]
      if (!key) continue
      const item = formatItem(row, now, false)
      if (row.section === 'announcement') {
        const startsAt = parseTimestamp(item.config.startsAt)
        const expiresAt = parseTimestamp(item.config.expiresAt)
        if ((startsAt && startsAt > now) || (expiresAt && expiresAt <= now)) continue
      }
      out[key].push(item)
    }

    return out
  }

  function adminState() {
    const now = Date.now()
    const revision = Number(meta('revision', '1')) || 1
    const updatedAt = Number(meta('updated_at', '0')) || 0
    const mode = meta('launch_mode', 'random') === 'sequential' ? 'sequential' : 'random'
    const intervalMs = Number(meta('launch_interval_ms', '1700')) || 1700
    const phrases = all(
      'SELECT * FROM portal_phrases ORDER BY sortOrder ASC, createdAt ASC, id ASC',
    ).map((row) => formatPhrase(row, true))
    const items = all(
      'SELECT * FROM portal_items ORDER BY section ASC, sortOrder ASC, createdAt ASC, id ASC',
    ).map((row) => formatItem(row, now, true))
    const assets = all(
      'SELECT id,mime,size,sha256,createdAt FROM portal_assets ORDER BY createdAt DESC, id ASC',
    ).map((row) => ({
      id: row.id,
      mime: row.mime,
      size: Number(row.size),
      sha256: row.sha256,
      assetUrl: '/portal/asset/' + row.id,
      createdAt: Number(row.createdAt) || 0,
    }))

    return {
      revision,
      updatedAt,
      launch: {
        mode,
        intervalMs,
        phrases,
      },
      items,
      assets,
    }
  }

  function isPremium(field, value) {
    if (!value || typeof value !== 'string') return false
    const section = FIELD_TO_SECTION[field]
    if (!section) return false
    return !!get('SELECT 1 FROM portal_items WHERE section=? AND id=? AND vip=1', section, value)
  }

  function getAsset(id) {
    if (typeof id !== 'string' || !ASSET_ID_RE.test(id)) return null
    const row = get('SELECT id,mime,data,size,sha256 FROM portal_assets WHERE id=?', id)
    if (!row) return null
    return {
      id: row.id,
      mime: row.mime,
      data: Buffer.from(row.data),
      size: Number(row.size),
      sha256: row.sha256,
    }
  }

  function setLaunchSettings(input = {}) {
    check(input && typeof input === 'object' && !Array.isArray(input), 'Invalid launch settings.')
    const mode = input.mode !== undefined ? input.mode : meta('launch_mode', 'random')
    check(mode === 'random' || mode === 'sequential', 'Choose random or sequential launch mode.')
    const intervalMs =
      input.intervalMs !== undefined ? Number(input.intervalMs) : Number(meta('launch_interval_ms', '1700'))
    check(
      Number.isInteger(intervalMs) && intervalMs >= 600 && intervalMs <= 15000,
      'Launch interval must be an integer between 600 and 15000 ms.',
    )
    const now = Date.now()
    const nextRev = transaction(() => {
      setMeta('launch_mode', mode)
      setMeta('launch_interval_ms', intervalMs)
      return incrementRevision(now)
    })
    onChange(nextRev)
    return { mode, intervalMs }
  }

  function savePhrase(input = {}) {
    check(input && typeof input === 'object' && !Array.isArray(input), 'Invalid phrase payload.')
    const phraseText = text(input.text, 80, 1)
    let phraseId
    if (input.id !== undefined && input.id !== null && input.id !== '') {
      check(
        typeof input.id === 'string' && PHRASE_ID_RE.test(input.id),
        'Phrase ID must be 1–40 safe characters.',
      )
      phraseId = input.id
    } else {
      phraseId = 'ph_' + randomBytes(6).toString('hex')
    }
    const existing = get('SELECT * FROM portal_phrases WHERE id=?', phraseId)
    const weight = input.weight === undefined ? (existing ? Number(existing.weight) : 10) : Number(input.weight)
    check(Number.isInteger(weight) && weight >= 1 && weight <= 100, 'Phrase weight must be between 1 and 100.')
    let sortOrder
    if (input.sortOrder !== undefined && input.sortOrder !== null) {
      sortOrder = Number(input.sortOrder)
      check(
        Number.isInteger(sortOrder) && sortOrder >= -100000 && sortOrder <= 100000,
        'Invalid phrase sort order.',
      )
    } else if (existing) {
      sortOrder = Number(existing.sortOrder) || 0
    } else {
      sortOrder = (get('SELECT coalesce(max(sortOrder),-1) AS m FROM portal_phrases')?.m ?? -1) + 1
    }
    const enabled = input.enabled === undefined ? (existing ? !!existing.enabled : true) : !!input.enabled
    const isNew = input.isNew === undefined ? (existing ? !!existing.isNew : false) : !!input.isNew
    const now = Date.now()
    const createdAt = existing ? Number(existing.createdAt) || now : now

    const nextRev = transaction(() => {
      run(
        `INSERT INTO portal_phrases(id,text,weight,sortOrder,enabled,isNew,createdAt,updatedAt)
         VALUES(?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           text=excluded.text,
           weight=excluded.weight,
           sortOrder=excluded.sortOrder,
           enabled=excluded.enabled,
           isNew=excluded.isNew,
           updatedAt=excluded.updatedAt`,
        phraseId,
        phraseText,
        weight,
        sortOrder,
        enabled ? 1 : 0,
        isNew ? 1 : 0,
        createdAt,
        now,
      )
      return incrementRevision(now)
    })
    onChange(nextRev)
    return formatPhrase(get('SELECT * FROM portal_phrases WHERE id=?', phraseId), true)
  }

  function deletePhrase(id) {
    check(typeof id === 'string' && PHRASE_ID_RE.test(id), 'Invalid phrase ID.')
    const now = Date.now()
    const nextRev = transaction(() => {
      const res = run('DELETE FROM portal_phrases WHERE id=?', id)
      check(res.changes > 0, 'Phrase not found.', 404)
      return incrementRevision(now)
    })
    onChange(nextRev)
  }

  function reorderPhrases(order) {
    check(Array.isArray(order) && order.length > 0 && order.length <= 1000, 'Provide a phrase order array.')
    const updates = order.map((entry, idx) => {
      if (typeof entry === 'string') {
        check(PHRASE_ID_RE.test(entry), 'Invalid phrase ID in order.')
        return { id: entry, sortOrder: idx }
      }
      check(entry && typeof entry === 'object' && typeof entry.id === 'string' && PHRASE_ID_RE.test(entry.id), 'Invalid phrase order entry.')
      const so = entry.sortOrder === undefined ? idx : Number(entry.sortOrder)
      check(Number.isInteger(so) && so >= -100000 && so <= 100000, 'Invalid phrase sort order.')
      return { id: entry.id, sortOrder: so }
    })
    const now = Date.now()
    const nextRev = transaction(() => {
      for (const { id, sortOrder } of updates) {
        run('UPDATE portal_phrases SET sortOrder=?, updatedAt=? WHERE id=?', sortOrder, now, id)
      }
      return incrementRevision(now)
    })
    onChange(nextRev)
  }

  function resetDefaultPhrases(options = {}) {
    const replaceAll = options?.replaceAll === true
    const now = Date.now()
    const nextRev = transaction(() => {
      if (replaceAll) run('DELETE FROM portal_phrases')
      for (let i = 0; i < DEFAULT_LAUNCH_PHRASES.length; i++) {
        run(
          `INSERT INTO portal_phrases(id,text,weight,sortOrder,enabled,isNew,createdAt,updatedAt)
           VALUES(?,?,10,?,1,0,?,?)
           ON CONFLICT(id) DO UPDATE SET
             text=excluded.text,
             weight=10,
             sortOrder=excluded.sortOrder,
             enabled=1,
             isNew=0,
             updatedAt=excluded.updatedAt`,
          'builtin-' + i,
          DEFAULT_LAUNCH_PHRASES[i],
          i,
          now,
          now,
        )
      }
      return incrementRevision(now)
    })
    onChange(nextRev)
  }

  function generateItemId(label, section) {
    const slug =
      label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 28) || section.toLowerCase().slice(0, 12)
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = `p_${slug}_${randomBytes(2).toString('hex')}`
      if (!get('SELECT 1 FROM portal_items WHERE id=?', candidate)) return candidate
    }
    return `p_${randomBytes(6).toString('hex')}`
  }

  function saveItem(input = {}) {
    check(input && typeof input === 'object' && !Array.isArray(input), 'Invalid portal item.')
    let itemId
    let existing = null
    if (input.id !== undefined && input.id !== null && input.id !== '') {
      check(
        typeof input.id === 'string' && ITEM_ID_RE.test(input.id),
        'Item ID must be 2–40 characters (letters, numbers, _ or -).',
      )
      itemId = input.id
      existing = get('SELECT * FROM portal_items WHERE id=?', itemId)
    }

    const section = input.section !== undefined ? input.section : existing?.section
    check(PORTAL_SECTIONS.includes(section), 'Invalid portal section.')

    const cleanLabel =
      input.label !== undefined ? text(input.label, 64, 1) : existing ? existing.label : text(input.label, 64, 1)

    if (!itemId) itemId = generateItemId(cleanLabel, section)

    const rawGroup =
      input.groupName !== undefined
        ? input.groupName
        : input.group !== undefined
          ? input.group
          : (existing?.groupName ?? 'Portal')
    const cleanGroup = text(rawGroup, 32, 1)

    const configObj =
      input.config !== undefined ? input.config : existing ? parseConfig(existing.config) : {}
    check(
      configObj && typeof configObj === 'object' && !Array.isArray(configObj),
      'Portal item config must be a plain object.',
    )
    const configJson = JSON.stringify(configObj)
    check(
      Buffer.byteLength(configJson, 'utf8') <= MAX_CONFIG_BYTES,
      'Portal item config exceeds 32 KiB limit.',
    )

    let assetId = existing?.assetId ?? ''
    if (input.assetId !== undefined) {
      if (input.assetId === null || input.assetId === '') {
        assetId = ''
      } else {
        check(
          typeof input.assetId === 'string' && ASSET_ID_RE.test(input.assetId),
          'Invalid portal asset ID.',
        )
        check(get('SELECT 1 FROM portal_assets WHERE id=?', input.assetId), 'Referenced asset not found.')
        assetId = input.assetId
      }
    }

    const vip = input.vip === undefined ? (existing ? !!existing.vip : false) : !!input.vip
    const enabled = input.enabled === undefined ? (existing ? !!existing.enabled : true) : !!input.enabled
    const isNew = input.isNew === undefined ? (existing ? !!existing.isNew : true) : !!input.isNew
    const newUntil =
      input.newUntil === undefined
        ? existing
          ? Number(existing.newUntil) || 0
          : 0
        : Number(input.newUntil || 0)
    check(Number.isSafeInteger(newUntil) && newUntil >= 0, 'Invalid newUntil timestamp.')

    const sortOrder =
      input.sortOrder === undefined
        ? existing
          ? Number(existing.sortOrder) || 0
          : 0
        : Number(input.sortOrder)
    check(
      Number.isInteger(sortOrder) && sortOrder >= -100000 && sortOrder <= 100000,
      'Invalid item sort order.',
    )

    const now = Date.now()
    const createdAt = existing ? Number(existing.createdAt) || now : now

    const nextRev = transaction(() => {
      run(
        `INSERT INTO portal_items(id,section,label,groupName,config,assetId,vip,enabled,isNew,newUntil,sortOrder,createdAt,updatedAt)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           section=excluded.section,
           label=excluded.label,
           groupName=excluded.groupName,
           config=excluded.config,
           assetId=excluded.assetId,
           vip=excluded.vip,
           enabled=excluded.enabled,
           isNew=excluded.isNew,
           newUntil=excluded.newUntil,
           sortOrder=excluded.sortOrder,
           updatedAt=excluded.updatedAt`,
        itemId,
        section,
        cleanLabel,
        cleanGroup,
        configJson,
        assetId,
        vip ? 1 : 0,
        enabled ? 1 : 0,
        isNew ? 1 : 0,
        newUntil,
        sortOrder,
        createdAt,
        now,
      )
      return incrementRevision(now)
    })
    onChange(nextRev)
    return formatItem(get('SELECT * FROM portal_items WHERE id=?', itemId), now, true)
  }

  function deleteItem(id) {
    check(typeof id === 'string' && ITEM_ID_RE.test(id), 'Invalid portal item ID.')
    const now = Date.now()
    const nextRev = transaction(() => {
      const res = run('DELETE FROM portal_items WHERE id=?', id)
      check(res.changes > 0, 'Portal item not found.', 404)
      return incrementRevision(now)
    })
    onChange(nextRev)
  }

  function toggleItemNew(id, isNew, newUntil = 0) {
    check(typeof id === 'string' && ITEM_ID_RE.test(id), 'Invalid portal item ID.')
    const until = newUntil == null || newUntil === '' ? 0 : Number(newUntil)
    check(Number.isSafeInteger(until) && until >= 0, 'Invalid newUntil timestamp.')
    const now = Date.now()
    const nextRev = transaction(() => {
      const res = run(
        'UPDATE portal_items SET isNew=?, newUntil=?, updatedAt=? WHERE id=?',
        isNew ? 1 : 0,
        until,
        now,
        id,
      )
      check(res.changes > 0, 'Portal item not found.', 404)
      return incrementRevision(now)
    })
    onChange(nextRev)
  }

  function uploadAsset(input = {}) {
    check(input && typeof input === 'object' && !Array.isArray(input), 'Invalid asset upload.')
    const rawData = input.data
    check(typeof rawData === 'string' && rawData.length > 0, 'Missing asset data.')

    let resolvedMime = typeof input.mime === 'string' ? input.mime.trim().toLowerCase() : ''
    let base64Part = rawData.trim()

    if (/^data:/i.test(base64Part)) {
      const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;[^,]*)?;base64,([\s\S]*)$/i.exec(base64Part)
      check(match, 'Invalid data URL asset encoding.')
      const urlMime = match[1].toLowerCase()
      if (resolvedMime && resolvedMime !== urlMime) {
        check(false, 'Asset MIME type does not match data URL.')
      }
      resolvedMime = urlMime
      base64Part = match[2]
    }

    check(
      ALLOWED_MIMES.has(resolvedMime),
      'Unsupported asset type. Allowed: PNG, WebP, GIF, JPEG, SVG.',
    )

    const cleanB64 = base64Part.replace(/\s+/g, '')
    check(cleanB64.length > 0, 'Asset data is empty.')
    check(cleanB64.length <= 5592412, 'Asset exceeds 4 MiB limit.', 413)
    check(
      cleanB64.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(cleanB64),
      'Invalid base64 asset data.',
    )

    let buf = Buffer.from(cleanB64, 'base64')
    check(buf.length > 0, 'Asset data is empty.')
    check(buf.length <= MAX_ASSET_BYTES, 'Asset exceeds 4 MiB limit.', 413)

    if (resolvedMime === 'image/svg+xml') {
      let sanitized
      try {
        sanitized = sanitizeSvg(buf.toString('utf8'))
      } catch (err) {
        check(false, err?.message || 'Invalid SVG markup.', 400)
      }
      buf = Buffer.from(sanitized, 'utf8')
      check(buf.length > 0 && buf.length <= MAX_ASSET_BYTES, 'Asset exceeds 4 MiB limit.', 413)
    }

    const sha256 = createHash('sha256').update(buf).digest('hex')
    const existing = get('SELECT id,mime,size,sha256 FROM portal_assets WHERE sha256=?', sha256)
    if (existing) {
      return {
        id: existing.id,
        mime: existing.mime,
        size: Number(existing.size),
        sha256: existing.sha256,
        assetUrl: '/portal/asset/' + existing.id,
      }
    }

    const id = 'pa_' + sha256.slice(0, 16)
    const now = Date.now()
    const nextRev = transaction(() => {
      run(
        'INSERT INTO portal_assets(id,mime,data,size,sha256,createdAt) VALUES(?,?,?,?,?,?)',
        id,
        resolvedMime,
        buf,
        buf.length,
        sha256,
        now,
      )
      return incrementRevision(now)
    })
    onChange(nextRev)
    return {
      id,
      mime: resolvedMime,
      size: buf.length,
      sha256,
      assetUrl: '/portal/asset/' + id,
    }
  }

  function deleteAsset(id) {
    check(typeof id === 'string' && ASSET_ID_RE.test(id), 'Invalid portal asset ID.')
    const existing = get('SELECT id FROM portal_assets WHERE id=?', id)
    check(existing, 'Portal asset not found.', 404)
    const inUse = get('SELECT id,label FROM portal_items WHERE assetId=? LIMIT 1', id)
    check(
      !inUse,
      `Asset is still in use by portal item "${inUse?.label || inUse?.id}". Remove or update that item first.`,
      409,
    )
    const now = Date.now()
    const nextRev = transaction(() => {
      run('DELETE FROM portal_assets WHERE id=?', id)
      return incrementRevision(now)
    })
    onChange(nextRev)
  }

  scheduleAnnouncements()

  return {
    manifest,
    adminState,
    isPremium,
    getAsset,
    bumpRevision,
    setLaunchSettings,
    savePhrase,
    deletePhrase,
    reorderPhrases,
    resetDefaultPhrases,
    saveItem,
    deleteItem,
    toggleItemNew,
    uploadAsset,
    deleteAsset,
    close,
  }
}
