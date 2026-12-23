import {
  BADGE_PLACEMENTS,
  BADGE_SIZES,
  BADGE_STYLE_MAP,
  DEFAULT_ROLES,
  DEFAULT_ROLE_ID,
  FEATURE_KEYS,
  FEATURE_MAP,
  FEATURE_STATES,
  FOUNDER_ROLE_ID,
  VIP_ROLE_ID,
  featureMessage,
  normalizeRoleFeatures,
  resolveFeatures,
} from './features.mjs'
import type {
  AppRole,
  BadgePlacement,
  BadgeSize,
  FeatureKey,
  FeatureMap,
  FeatureState,
  RoleBadgeInfo,
} from './features.mjs'
import type { FeatureStates, Row, StoreContext } from './types.d.mts'

const schema = `
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 0,
  isDefault INTEGER NOT NULL DEFAULT 0,
  badgeStyle TEXT NOT NULL DEFAULT 'titanium-crest',
  badgeEmoji TEXT NOT NULL DEFAULT '👤',
  badgeText TEXT NOT NULL DEFAULT '',
  badgePlacement TEXT NOT NULL DEFAULT 'profile',
  badgeSize TEXT NOT NULL DEFAULT 'standard',
  features TEXT NOT NULL DEFAULT '{}',
  updatedAt INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS user_roles (
  userId INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  roleId TEXT NOT NULL REFERENCES app_roles(id)
);
CREATE TABLE IF NOT EXISTS user_feature_overrides (
  userId INTEGER REFERENCES users ON DELETE CASCADE,
  feature TEXT NOT NULL,
  state TEXT NOT NULL,
  PRIMARY KEY(userId, feature)
);
`

function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
}

export type Entitlements = ReturnType<typeof createEntitlements>

export function createEntitlements({ db, get, all, run, transaction, text, requireValue, id }: StoreContext) {
  db.exec(schema)

  function insertRole(role: AppRole, now = Date.now()) {
    run(
      `INSERT OR IGNORE INTO app_roles(
        id,name,description,priority,isDefault,badgeStyle,badgeEmoji,badgeText,badgePlacement,badgeSize,features,updatedAt
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      role.id,
      role.name,
      role.description || '',
      role.priority ?? 0,
      role.isDefault ? 1 : 0,
      role.badgeStyle || 'titanium-crest',
      role.badgeEmoji || '👤',
      role.badgeText || role.name,
      role.badgePlacement || 'profile',
      role.badgeSize || 'standard',
      JSON.stringify(normalizeRoleFeatures(role.features, role.id)),
      now,
    )
  }

  function seedDefaults(restoreMissing = false) {
    const now = Date.now()
    const seeded = get("SELECT value FROM app_meta WHERE key='roles_seeded'")
    if (!seeded || restoreMissing) {
      transaction(() => {
        for (const role of DEFAULT_ROLES) insertRole(role, now)
        run("INSERT OR REPLACE INTO app_meta(key,value) VALUES('roles_seeded','1')")
      })
    } else {
      // Guarantee the fallback 'user' default role always exists.
      const fallback = DEFAULT_ROLES.find((r) => r.id === DEFAULT_ROLE_ID)
      if (fallback) insertRole(fallback, now)
    }
  }

  seedDefaults(false)

  const ownerId = (): number | undefined =>
    get("SELECT userId FROM members WHERE role='owner' ORDER BY serverId LIMIT 1")?.userId

  function parseRole(row: Row | undefined): AppRole | null {
    if (!row) return null
    return {
      id: row.id,
      name: row.name,
      description: row.description || '',
      priority: Number(row.priority) || 0,
      isDefault: !!row.isDefault || row.id === DEFAULT_ROLE_ID,
      badgeStyle: BADGE_STYLE_MAP[row.badgeStyle] ? row.badgeStyle : 'titanium-crest',
      badgeEmoji: row.badgeEmoji || '',
      badgeText: row.badgeText || row.name,
      badgePlacement: BADGE_PLACEMENTS.includes(row.badgePlacement) ? row.badgePlacement : 'profile',
      badgeSize: BADGE_SIZES.includes(row.badgeSize) ? row.badgeSize : 'standard',
      features: normalizeRoleFeatures(JSON.parse(row.features || '{}'), row.id),
      updatedAt: Number(row.updatedAt) || 0,
    }
  }

  function roleBadge(role: AppRole | null | undefined): RoleBadgeInfo | null {
    if (!role) return null
    return {
      id: role.id,
      name: role.name,
      badgeStyle: role.badgeStyle,
      badgeEmoji: role.badgeEmoji,
      badgeText: role.badgeText || role.name,
      badgePlacement: role.badgePlacement,
      badgeSize: role.badgeSize,
    }
  }

  function getRole(roleId: string) {
    const row = get('SELECT * FROM app_roles WHERE id=?', roleId)
    return parseRole(row)
  }

  /** The role an account keeps without a subscription. */
  function permanentRoleId(uid: number): string {
    const explicit = get('SELECT roleId FROM user_roles WHERE userId=?', uid)?.roleId
    if (explicit && get('SELECT 1 FROM app_roles WHERE id=?', explicit)) return explicit
    if (uid === ownerId() && get('SELECT 1 FROM app_roles WHERE id=?', FOUNDER_ROLE_ID))
      return FOUNDER_ROLE_ID
    if (
      get('SELECT vip FROM people WHERE userId=?', uid)?.vip &&
      get('SELECT 1 FROM app_roles WHERE id=?', VIP_ROLE_ID)
    )
      return VIP_ROLE_ID
    return DEFAULT_ROLE_ID
  }

  /** A running subscription applies while its role has the higher priority. */
  function effectiveRoleId(uid: number): string {
    const permanent = permanentRoleId(uid)
    const now = Date.now()
    const paid = get(
      `SELECT r.id,r.priority FROM subscriptions s JOIN app_roles r ON r.id=s.roleId
       WHERE s.userId=? AND s.starts<=? AND s.expires>? ORDER BY r.priority DESC LIMIT 1`,
      uid,
      now,
      now,
    )
    if (!paid) return permanent
    const held = get('SELECT priority FROM app_roles WHERE id=?', permanent)?.priority ?? 0
    return paid.priority > held ? paid.id : permanent
  }

  function userRole(uid: number) {
    return getRole(effectiveRoleId(uid)) ?? getRole(DEFAULT_ROLE_ID)
  }

  function hasActivePass(uid: number) {
    return !!get('SELECT 1 FROM passes WHERE userId=? AND expires>?', uid, Date.now())
  }

  function userOverrides(uid: number) {
    const out: FeatureStates = {}
    for (const row of all('SELECT feature,state FROM user_feature_overrides WHERE userId=?', uid)) {
      if (FEATURE_MAP[row.feature as FeatureKey] && FEATURE_STATES.includes(row.state))
        out[row.feature as FeatureKey] = row.state
    }
    return out
  }

  function allUserOverrides() {
    const map = new Map<number, FeatureStates>()
    for (const row of all('SELECT userId,feature,state FROM user_feature_overrides')) {
      if (!FEATURE_MAP[row.feature as FeatureKey] || !FEATURE_STATES.includes(row.state)) continue
      if (!map.has(row.userId)) map.set(row.userId, {})
      map.get(row.userId)![row.feature as FeatureKey] = row.state
    }
    return map
  }

  function featuresFor(uid: number): FeatureMap {
    const role = userRole(uid)
    const overrides = userOverrides(uid)
    const extra: FeatureKey[] = hasActivePass(uid) ? ['profile.vipCosmetics'] : []
    return resolveFeatures(role?.features, overrides, extra)
  }

  function stateOf(uid: number, key: FeatureKey): FeatureState {
    if (!FEATURE_MAP[key]) return 'enabled'
    return featuresFor(uid)[key] ?? 'enabled'
  }

  function allowed(uid: number, key: FeatureKey) {
    return stateOf(uid, key) === 'enabled'
  }

  function enforce(uid: number, key: FeatureKey) {
    const state = stateOf(uid, key)
    if (state !== 'enabled') {
      requireValue(false, featureMessage(state, FEATURE_MAP[key]?.label), 403)
    }
  }

  function listRoles() {
    const rows = all('SELECT * FROM app_roles ORDER BY priority DESC, isDefault ASC, name COLLATE NOCASE ASC')
    const users = all('SELECT id FROM users')
    const counts = new Map<string, number>()
    for (const u of users) {
      const rid = effectiveRoleId(u.id)
      counts.set(rid, (counts.get(rid) ?? 0) + 1)
    }
    return rows.map((row) => {
      const role = parseRole(row)!
      role.memberCount = counts.get(role.id) ?? 0
      return role
    })
  }

  function validateRolePayload(body: Row, existing: AppRole | null = null) {
    const name = body.name !== undefined ? text(body.name, 32, 1) : existing?.name!
    requireValue(name, 'Enter a role name.')
    const description =
      body.description !== undefined ? text(body.description, 180, 0) : (existing?.description ?? '')
    const priority = body.priority !== undefined ? Number(body.priority) : (existing?.priority ?? 20)
    requireValue(Number.isInteger(priority) && priority >= 0 && priority <= 999, 'Priority must be 0–999.')
    const badgeStyle =
      body.badgeStyle !== undefined ? String(body.badgeStyle) : (existing?.badgeStyle ?? 'titanium-crest')
    requireValue(BADGE_STYLE_MAP[badgeStyle], 'Choose a valid badge style.')
    const badgeEmoji =
      body.badgeEmoji !== undefined
        ? text(String(body.badgeEmoji), 16, 0)
        : (existing?.badgeEmoji ?? BADGE_STYLE_MAP[badgeStyle].emoji)
    const badgeText =
      body.badgeText !== undefined ? text(String(body.badgeText), 28, 0) : (existing?.badgeText ?? name)
    const badgePlacement =
      body.badgePlacement !== undefined
        ? (String(body.badgePlacement) as BadgePlacement)
        : (existing?.badgePlacement ?? 'profile')
    requireValue(BADGE_PLACEMENTS.includes(badgePlacement), 'Choose a valid badge placement.')
    const badgeSize =
      body.badgeSize !== undefined
        ? (String(body.badgeSize) as BadgeSize)
        : (existing?.badgeSize ?? 'standard')
    requireValue(BADGE_SIZES.includes(badgeSize), 'Choose a valid badge size.')
    const features = existing ? { ...existing.features } : normalizeRoleFeatures(null, 'custom')
    if (body.features !== undefined) {
      requireValue(
        body.features && typeof body.features === 'object' && !Array.isArray(body.features),
        'Invalid feature settings.',
      )
      for (const [k, v] of Object.entries(body.features)) {
        if (!FEATURE_MAP[k as FeatureKey]) continue
        requireValue(FEATURE_STATES.includes(v as FeatureState), `Invalid state for ${k}.`)
        features[k as FeatureKey] = v as FeatureState
      }
    }
    return {
      name,
      description,
      priority,
      badgeStyle,
      badgeEmoji,
      badgeText: badgeText || name,
      badgePlacement,
      badgeSize,
      features,
    }
  }

  function createRole(body: Row) {
    const data = validateRolePayload(body)
    let roleId = body.id ? slugify(String(body.id)) : slugify(data.name)
    if (!roleId) roleId = 'role-' + Date.now().toString(36)
    requireValue(roleId !== DEFAULT_ROLE_ID, 'The default User role already exists.')
    if (get('SELECT 1 FROM app_roles WHERE id=?', roleId)) {
      let suffix = 2
      while (get('SELECT 1 FROM app_roles WHERE id=?', `${roleId.slice(0, 26)}-${suffix}`)) suffix++
      roleId = `${roleId.slice(0, 26)}-${suffix}`
    }
    requireValue(
      !get('SELECT 1 FROM app_roles WHERE lower(name)=lower(?)', data.name),
      'A role with this name already exists.',
      409,
    )
    const now = Date.now()
    run(
      `INSERT INTO app_roles(
        id,name,description,priority,isDefault,badgeStyle,badgeEmoji,badgeText,badgePlacement,badgeSize,features,updatedAt
      ) VALUES(?,?,?,?,0,?,?,?,?,?,?,?)`,
      roleId,
      data.name,
      data.description,
      data.priority,
      data.badgeStyle,
      data.badgeEmoji,
      data.badgeText,
      data.badgePlacement,
      data.badgeSize,
      JSON.stringify(data.features),
      now,
    )
    return getRole(roleId)
  }

  function updateRole(body: Row) {
    const roleId = text(body.roleId, 48, 1)
    const existing = getRole(roleId)!
    requireValue(existing, 'Role not found.', 404)
    const data = validateRolePayload(body, existing)
    const dup = get('SELECT id FROM app_roles WHERE lower(name)=lower(?) AND id!=?', data.name, roleId)
    requireValue(!dup, 'Another role already uses this name.', 409)
    run(
      `UPDATE app_roles
       SET name=?,description=?,priority=?,badgeStyle=?,badgeEmoji=?,badgeText=?,badgePlacement=?,badgeSize=?,features=?,updatedAt=?
       WHERE id=?`,
      data.name,
      data.description,
      data.priority,
      data.badgeStyle,
      data.badgeEmoji,
      data.badgeText,
      data.badgePlacement,
      data.badgeSize,
      JSON.stringify(data.features),
      Date.now(),
      roleId,
    )
    return getRole(roleId)
  }

  function deleteRole(body: Row) {
    const roleId = text(body.roleId, 48, 1)
    const existing = getRole(roleId)!
    requireValue(existing, 'Role not found.', 404)
    requireValue(
      !existing.isDefault && roleId !== DEFAULT_ROLE_ID,
      'The default User role cannot be deleted.',
    )
    requireValue(
      !get('SELECT 1 FROM subscriptions WHERE roleId=? AND expires>?', roleId, Date.now()),
      'End the subscriptions that use this role first.',
      409,
    )
    requireValue(
      !get('SELECT 1 FROM activation_codes WHERE roleId=? AND usedAt IS NULL AND revokedAt IS NULL', roleId),
      'Cancel the unused activation codes for this role first.',
      409,
    )
    transaction(() => {
      run('UPDATE user_roles SET roleId=? WHERE roleId=?', DEFAULT_ROLE_ID, roleId)
      run('DELETE FROM subscriptions WHERE roleId=?', roleId)
      run('DELETE FROM app_roles WHERE id=?', roleId)
    })
    return existing.name
  }

  function assignRole(userId: unknown, roleId: unknown) {
    const uid = id(userId)
    requireValue(get('SELECT 1 FROM users WHERE id=?', uid), 'Account not found.', 404)
    const rid = text(roleId, 48, 1)
    requireValue(get('SELECT 1 FROM app_roles WHERE id=?', rid), 'Role not found.', 404)
    transaction(() => {
      run('INSERT OR REPLACE INTO user_roles(userId,roleId) VALUES(?,?)', uid, rid)
      if (rid === VIP_ROLE_ID) {
        run('INSERT INTO people(userId,vip) VALUES(?,1) ON CONFLICT(userId) DO UPDATE SET vip=1', uid)
        run('DELETE FROM passes WHERE userId=?', uid)
      } else if (rid === DEFAULT_ROLE_ID) {
        run('INSERT INTO people(userId,vip) VALUES(?,0) ON CONFLICT(userId) DO UPDATE SET vip=0', uid)
      }
    })
    return rid
  }

  function syncLegacyVip(userId: number, isVip: boolean) {
    const current = get('SELECT roleId FROM user_roles WHERE userId=?', userId)?.roleId
    if (isVip) {
      if (!current || current === DEFAULT_ROLE_ID) {
        if (get('SELECT 1 FROM app_roles WHERE id=?', VIP_ROLE_ID))
          run('INSERT OR REPLACE INTO user_roles(userId,roleId) VALUES(?,?)', userId, VIP_ROLE_ID)
      }
    } else if (current === VIP_ROLE_ID) {
      run('INSERT OR REPLACE INTO user_roles(userId,roleId) VALUES(?,?)', userId, DEFAULT_ROLE_ID)
    }
  }

  function setUserOverrides(userId: unknown, body: Row) {
    const uid = id(userId)
    requireValue(get('SELECT 1 FROM users WHERE id=?', uid), 'Account not found.', 404)
    const entries: [string, any][] | null =
      body.overrides && typeof body.overrides === 'object' && !Array.isArray(body.overrides)
        ? Object.entries(body.overrides)
        : body.feature
          ? [[body.feature, body.state]]
          : null
    requireValue(entries && entries.length > 0, 'Specify at least one feature override.')
    transaction(() => {
      for (const [feature, state] of entries!) {
        requireValue(FEATURE_MAP[feature as FeatureKey], `Unknown feature: ${feature}`)
        if (state === null || state === '' || state === 'inherit') {
          run('DELETE FROM user_feature_overrides WHERE userId=? AND feature=?', uid, feature)
        } else {
          requireValue(FEATURE_STATES.includes(state), `Invalid feature state: ${state}`)
          run(
            'INSERT OR REPLACE INTO user_feature_overrides(userId,feature,state) VALUES(?,?,?)',
            uid,
            feature,
            state,
          )
        }
      }
    })
  }

  function resetUserOverrides(userId: unknown) {
    const uid = id(userId)
    requireValue(get('SELECT 1 FROM users WHERE id=?', uid), 'Account not found.', 404)
    run('DELETE FROM user_feature_overrides WHERE userId=?', uid)
  }

  return {
    listRoles,
    getRole,
    permanentRoleId,
    effectiveRoleId,
    userRole,
    roleBadge,
    userOverrides,
    allUserOverrides,
    featuresFor,
    stateOf,
    allowed,
    enforce,
    createRole,
    updateRole,
    deleteRole,
    restoreDefaultRoles: () => seedDefaults(true),
    assignRole,
    syncLegacyVip,
    setUserOverrides,
    resetUserOverrides,
    FEATURE_KEYS,
  }
}
