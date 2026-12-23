import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Ban,
  Check,
  ChevronRight,
  EyeOff,
  KeyRound,
  LockKeyhole,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  UserCog,
} from 'lucide-react'
import {
  BADGE_EMOJIS,
  BADGE_STYLES,
  DEFAULT_ROLE_ID,
  FEATURES,
  FEATURE_GROUPS,
  type AppRole,
  type BadgePlacement,
  type BadgeSize,
  type FeatureGroupId,
  type FeatureKey,
  type FeatureMap,
  type FeatureState,
  type RoleBadgeInfo,
} from '../../server/features.mjs'
import { RoleBadge } from '../../src/RoleBadge'
import { MemberSubscription, SubscriptionsView, type AccountSubscription } from './Subscriptions'

export type AppAccount = {
  id: number
  username: string
  displayName: string
  online: boolean
  suspended: number
  status: string
  // The role that applies now, and the one that stays when a subscription ends.
  roleId?: string
  permanentRoleId?: string
  subscriptions?: AccountSubscription[]
  role?: RoleBadgeInfo | null
  featureOverrides?: Partial<Record<FeatureKey, FeatureState>>
}

type Props = {
  roles: AppRole[]
  supported?: boolean
  users: AppAccount[]
  busy: string
  initialUserId?: number
  onAction: (op: string, body: Record<string, unknown>, confirmTitle?: string) => void
  // For operations that answer with data of their own. Resolves to null after an error.
  onQuery: (op: string, body?: Record<string, unknown>) => Promise<any>
  subscriptionsSupported?: boolean
  onOpenNewRole: () => void
  onUpgradeCore?: () => void
}

const stateMeta: { id: FeatureState; label: string; hint: string; icon: typeof Check }[] = [
  { id: 'enabled', label: 'Enabled', hint: 'Visible and usable', icon: Check },
  { id: 'locked', label: 'Locked', hint: 'Shows lock icon on feature', icon: LockKeyhole },
  {
    id: 'disabled',
    label: 'Disabled',
    hint: 'Shows "This feature is currently unavailable."',
    icon: Ban,
  },
  { id: 'hidden', label: 'Hidden', hint: 'Completely hidden from UI', icon: EyeOff },
]

function summarizeStates(features: Partial<Record<FeatureKey, FeatureState>>) {
  const counts = { enabled: 0, locked: 0, disabled: 0, hidden: 0 }
  for (const f of FEATURES) {
    const s = features[f.key] ?? 'enabled'
    counts[s]++
  }
  return counts
}

export function NewRoleModal({
  roles,
  busy,
  onCancel,
  onCreate,
}: {
  roles: AppRole[]
  busy: string
  onCancel: () => void
  onCreate: (payload: Record<string, unknown>) => void
}) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState(40)
  const [badgeStyle, setBadgeStyle] = useState(BADGE_STYLES[2].id)
  const [badgeEmoji, setBadgeEmoji] = useState(BADGE_STYLES[2].emoji)
  const [badgeText, setBadgeText] = useState('')
  const [badgePlacement, setBadgePlacement] = useState<BadgePlacement>('profile')
  const [badgeSize, setBadgeSize] = useState<BadgeSize>('standard')
  const [templateId, setTemplateId] = useState(roles[0]?.id ?? DEFAULT_ROLE_ID)

  const previewRole: RoleBadgeInfo = {
    id: 'preview',
    name: name.trim() || 'Custom Role',
    badgeStyle,
    badgeEmoji,
    badgeText: badgeText.trim() || name.trim() || 'Custom Role',
    badgePlacement,
    badgeSize,
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    const tpl = roles.find((r) => r.id === templateId)
    onCreate({
      name: name.trim(),
      description: description.trim(),
      priority,
      badgeStyle,
      badgeEmoji: badgeEmoji.trim(),
      badgeText: badgeText.trim() || name.trim(),
      badgePlacement,
      badgeSize,
      features: tpl ? { ...tpl.features } : undefined,
    })
  }

  return (
    <form className="app-modal-form" onSubmit={submit}>
      <h2>Create role</h2>
      <p>Define a new role with its own animated profile badge and feature permissions.</p>
      <div className="app-live-banner">
        <span>Badge preview</span>
        <RoleBadge role={previewRole} forceShow />
      </div>
      <div className="app-form-grid">
        <label>
          Role name
          <input
            required
            maxLength={32}
            placeholder="e.g. Sponsor, Streamer, Early Supporter"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Priority (0–999)
          <input
            type="number"
            min={0}
            max={999}
            value={priority}
            onChange={(e) => setPriority(Number(e.target.value) || 0)}
          />
        </label>
      </div>
      <label>
        Description
        <input
          maxLength={180}
          placeholder="Short summary of who receives this role"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <div className="app-form-grid">
        <label>
          Copy feature permissions from
          <select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Badge style (20 animated presets)
          <select
            value={badgeStyle}
            onChange={(e) => {
              const next = e.target.value
              setBadgeStyle(next)
              const preset = BADGE_STYLES.find((s) => s.id === next)
              if (preset) setBadgeEmoji(preset.emoji)
            }}
          >
            {BADGE_STYLES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.emoji} {s.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="app-form-grid three">
        <label>
          Emoji
          <input
            maxLength={16}
            value={badgeEmoji}
            onChange={(e) => setBadgeEmoji(e.target.value)}
            placeholder="✨"
          />
        </label>
        <label>
          Profile display
          <select
            value={badgePlacement}
            onChange={(e) => setBadgePlacement(e.target.value as BadgePlacement)}
          >
            <option value="profile">Profile card</option>
            <option value="everywhere">Profile &amp; roster</option>
            <option value="hidden">Hidden</option>
          </select>
        </label>
        <label>
          Badge size
          <select value={badgeSize} onChange={(e) => setBadgeSize(e.target.value as BadgeSize)}>
            <option value="compact">Compact</option>
            <option value="standard">Standard</option>
            <option value="prominent">Prominent</option>
          </select>
        </label>
      </div>
      <label>
        Custom badge label (optional)
        <input
          maxLength={28}
          placeholder={name.trim() || 'Defaults to role name'}
          value={badgeText}
          onChange={(e) => setBadgeText(e.target.value)}
        />
      </label>
      <div className="row">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" disabled={!!busy || !name.trim()}>
          <Plus />
          Create role
        </button>
      </div>
    </form>
  )
}

export function AppControl({
  roles,
  supported = true,
  users,
  busy,
  initialUserId,
  onAction,
  onQuery,
  subscriptionsSupported = false,
  onOpenNewRole,
  onUpgradeCore,
}: Props) {
  const [subtab, setSubtab] = useState<'roles' | 'members' | 'subscriptions'>(initialUserId ? 'members' : 'roles')
  const [selectedRoleId, setSelectedRoleId] = useState<string>(roles[0]?.id ?? DEFAULT_ROLE_ID)
  const [selectedUserId, setSelectedUserId] = useState<number>(initialUserId ?? users[0]?.id ?? 0)
  const [featureQuery, setFeatureQuery] = useState('')
  const [groupFilter, setGroupFilter] = useState<'all' | FeatureGroupId>('all')
  const [memberQuery, setMemberQuery] = useState('')
  const [memberFeatureQuery, setMemberFeatureQuery] = useState('')
  const [memberGroupFilter, setMemberGroupFilter] = useState<'all' | FeatureGroupId>('all')

  useEffect(() => {
    if (initialUserId) {
      setSubtab('members')
      setSelectedUserId(initialUserId)
    }
  }, [initialUserId])

  const selectedRole = useMemo(
    () => roles.find((r) => r.id === selectedRoleId) ?? roles[0],
    [roles, selectedRoleId],
  )

  const [draft, setDraft] = useState<AppRole | null>(selectedRole ? { ...selectedRole } : null)

  useEffect(() => {
    if (selectedRole) {
      setDraft({ ...selectedRole, features: { ...selectedRole.features } })
    } else {
      setDraft(null)
    }
  }, [selectedRole?.id, selectedRole?.updatedAt])

  const dirty = useMemo(() => {
    if (!draft || !selectedRole) return false
    if (
      draft.name !== selectedRole.name ||
      draft.description !== selectedRole.description ||
      draft.priority !== selectedRole.priority ||
      draft.badgeStyle !== selectedRole.badgeStyle ||
      draft.badgeEmoji !== selectedRole.badgeEmoji ||
      draft.badgeText !== selectedRole.badgeText ||
      draft.badgePlacement !== selectedRole.badgePlacement ||
      draft.badgeSize !== selectedRole.badgeSize
    )
      return true
    return FEATURES.some((f) => draft.features[f.key] !== selectedRole.features[f.key])
  }, [draft, selectedRole])

  const filteredFeatures = useMemo(() => {
    const q = featureQuery.trim().toLowerCase()
    return FEATURES.filter(
      (f) =>
        (groupFilter === 'all' || f.group === groupFilter) &&
        (!q || (f.label + ' ' + f.description + ' ' + f.key).toLowerCase().includes(q)),
    )
  }, [featureQuery, groupFilter])

  const filteredUsers = useMemo(() => {
    const q = memberQuery.trim().toLowerCase()
    return users.filter(
      (u) => !q || (u.displayName + ' ' + u.username + ' ' + u.id).toLowerCase().includes(q),
    )
  }, [users, memberQuery])

  const selectedUser = useMemo(
    () => filteredUsers.find((u) => u.id === selectedUserId) ?? filteredUsers[0] ?? users[0],
    [filteredUsers, selectedUserId, users],
  )

  const selectedUserRole = useMemo(
    () =>
      roles.find((r) => r.id === (selectedUser?.roleId ?? DEFAULT_ROLE_ID)) ??
      roles.find((r) => r.id === DEFAULT_ROLE_ID),
    [roles, selectedUser],
  )

  const memberFeatures = useMemo(() => {
    const q = memberFeatureQuery.trim().toLowerCase()
    return FEATURES.filter(
      (f) =>
        (memberGroupFilter === 'all' || f.group === memberGroupFilter) &&
        (!q || (f.label + ' ' + f.description + ' ' + f.key).toLowerCase().includes(q)),
    )
  }, [memberFeatureQuery, memberGroupFilter])

  function setFeatureState(key: FeatureKey, state: FeatureState) {
    setDraft((prev) => (prev ? { ...prev, features: { ...prev.features, [key]: state } } : prev))
  }

  function bulkSet(state: FeatureState) {
    setDraft((prev) => {
      if (!prev) return prev
      const next: FeatureMap = { ...prev.features }
      for (const f of filteredFeatures) next[f.key] = state
      return { ...prev, features: next }
    })
  }

  function saveRole() {
    if (!draft) return
    onAction('roleUpdate', {
      roleId: draft.id,
      name: draft.name,
      description: draft.description,
      priority: draft.priority,
      badgeStyle: draft.badgeStyle,
      badgeEmoji: draft.badgeEmoji,
      badgeText: draft.badgeText,
      badgePlacement: draft.badgePlacement,
      badgeSize: draft.badgeSize,
      features: draft.features,
    })
  }

  const missingDefaults = roles.length < 7

  if (!supported) {
    return (
      <div className="app-control">
        <div className="empty" style={{ padding: '40px 24px', textAlign: 'center', maxWidth: 560, margin: '24px auto' }}>
          <h2 style={{ marginBottom: 8 }}>Core server upgrade required</h2>
          <p style={{ marginBottom: 16 }}>
            Your connected Lucid core server is still running an older backend without APP roles and
            feature controls. Run <b>Servers → Upgrade core</b> first to initialize the default roles
            (Founder, Co-Founder, VIP, Pro, Plus, Beta-Tester, User) and enable role &amp; feature
            management.
          </p>
          {onUpgradeCore && (
            <button type="button" className="primary" onClick={onUpgradeCore}>
              Open Upgrade core
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="app-control">
      <div className="app-subbar">
        <div className="app-subtabs" role="tablist" aria-label="APP management views">
          <button
            type="button"
            role="tab"
            aria-selected={subtab === 'roles'}
            className={subtab === 'roles' ? 'active' : ''}
            onClick={() => setSubtab('roles')}
          >
            <Sparkles />
            Roles &amp; Feature Matrix
            <span className="app-chip">{roles.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subtab === 'members'}
            className={subtab === 'members' ? 'active' : ''}
            onClick={() => setSubtab('members')}
          >
            <UserCog />
            Per-User Access &amp; Overrides
            <span className="app-chip">{users.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subtab === 'subscriptions'}
            className={subtab === 'subscriptions' ? 'active' : ''}
            onClick={() => setSubtab('subscriptions')}
          >
            <KeyRound />
            Subscriptions &amp; Codes
          </button>
        </div>
        <div className="row">
          {missingDefaults && subtab === 'roles' && (
            <button
              type="button"
              disabled={!!busy}
              onClick={() =>
                onAction(
                  'roleRestoreDefaults',
                  {},
                  'Restore missing default roles (VIP, Pro, Plus, Co-Founder, Beta-Tester, Founder, User)? Existing customized roles are kept.',
                )
              }
            >
              <RotateCcw />
              Restore defaults
            </button>
          )}
          <button type="button" className="primary" disabled={!!busy} onClick={onOpenNewRole}>
            <Plus />
            New role
          </button>
        </div>
      </div>

      {subtab === 'roles' && (
        <div className="app-split">
          <section className="list app-role-list" aria-label="Application roles">
            <div className="app-list-head">
              <strong>Roles ({roles.length})</strong>
              <small>New sign-ups automatically receive User</small>
            </div>
            {roles.map((r) => {
              const counts = summarizeStates(r.features)
              return (
                <button
                  type="button"
                  key={r.id}
                  className={selectedRole?.id === r.id ? 'selected' : ''}
                  onClick={() => setSelectedRoleId(r.id)}
                >
                  <div className="app-role-row">
                    <div className="app-role-top">
                      <RoleBadge role={r} compact forceShow />
                      {r.isDefault && <span className="app-tag">Default</span>}
                      <span className="app-member-count">
                        {r.memberCount ?? 0} {(r.memberCount ?? 0) === 1 ? 'user' : 'users'}
                      </span>
                    </div>
                    <div className="app-role-stats">
                      <span className="st-ok">{counts.enabled} on</span>
                      {counts.locked > 0 && <span className="st-lock">{counts.locked} locked</span>}
                      {counts.disabled > 0 && <span className="st-dis">{counts.disabled} unavailable</span>}
                      {counts.hidden > 0 && <span className="st-hid">{counts.hidden} hidden</span>}
                    </div>
                  </div>
                  <ChevronRight />
                </button>
              )
            })}
          </section>

          {draft && selectedRole ? (
            <section className="detail app-editor" key={selectedRole.id}>
              <div className="app-editor-head">
                <div>
                  <div className="app-title-line">
                    <h2>{draft.name || selectedRole.name}</h2>
                    {selectedRole.isDefault && <em>Default signup role</em>}
                  </div>
                  <small>
                    ID: {selectedRole.id} · {selectedRole.memberCount ?? 0} assigned{' '}
                    {(selectedRole.memberCount ?? 0) === 1 ? 'account' : 'accounts'}
                  </small>
                </div>
                <div className="row">
                  {dirty && (
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => setDraft({ ...selectedRole, features: { ...selectedRole.features } })}
                    >
                      Discard
                    </button>
                  )}
                  <button
                    type="button"
                    className="primary"
                    disabled={!!busy || !dirty || !draft.name.trim()}
                    onClick={saveRole}
                  >
                    <Check />
                    Save role
                  </button>
                  {!selectedRole.isDefault && (
                    <button
                      type="button"
                      className="danger"
                      disabled={!!busy}
                      onClick={() =>
                        onAction(
                          'roleDelete',
                          { roleId: selectedRole.id },
                          `Delete role "${selectedRole.name}"? Assigned users will automatically return to the default User role.`,
                        )
                      }
                    >
                      <Trash2 />
                      Delete
                    </button>
                  )}
                </div>
              </div>

              <div className="app-profile-preview" aria-label="Profile badge preview">
                <div className="app-preview-card">
                  <div className="app-preview-banner" />
                  <div className="app-preview-body">
                    <div className="app-preview-top">
                      <div className="app-preview-avatar">L</div>
                      {draft.badgePlacement !== 'hidden' ? (
                        <RoleBadge role={draft} forceShow />
                      ) : (
                        <span className="app-hidden-note">Badge hidden on profile</span>
                      )}
                    </div>
                    <strong>Lucid Member</strong>
                    <small>@member · Preview of profile appearance</small>
                  </div>
                </div>
                <div className="app-preview-meta">
                  <div className="app-form-grid">
                    <label>
                      Role name
                      <input
                        maxLength={32}
                        value={draft.name}
                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                      />
                    </label>
                    <label>
                      Priority
                      <input
                        type="number"
                        min={0}
                        max={999}
                        value={draft.priority}
                        onChange={(e) => setDraft({ ...draft, priority: Number(e.target.value) || 0 })}
                      />
                    </label>
                  </div>
                  <label>
                    Description
                    <input
                      maxLength={180}
                      value={draft.description}
                      onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    />
                  </label>
                </div>
              </div>

              <h3>Profile badge customization (20 animated styles)</h3>
              <div className="app-form-grid three">
                <label>
                  Badge label
                  <input
                    maxLength={28}
                    value={draft.badgeText}
                    placeholder={draft.name}
                    onChange={(e) => setDraft({ ...draft, badgeText: e.target.value })}
                  />
                </label>
                <label>
                  Profile display
                  <select
                    aria-label="Profile display"
                    value={draft.badgePlacement}
                    onChange={(e) => setDraft({ ...draft, badgePlacement: e.target.value as BadgePlacement })}
                  >
                    <option value="profile">Profile card</option>
                    <option value="everywhere">Profile &amp; roster</option>
                    <option value="hidden">Hidden on profile</option>
                  </select>
                </label>
                <label>
                  Badge size
                  <select
                    aria-label="Badge size"
                    value={draft.badgeSize}
                    onChange={(e) => setDraft({ ...draft, badgeSize: e.target.value as BadgeSize })}
                  >
                    <option value="compact">Compact</option>
                    <option value="standard">Standard</option>
                    <option value="prominent">Prominent</option>
                  </select>
                </label>
              </div>

              <div className="app-emoji-bar">
                <label className="app-emoji-input">
                  Emoji
                  <input
                    maxLength={16}
                    value={draft.badgeEmoji}
                    onChange={(e) => setDraft({ ...draft, badgeEmoji: e.target.value })}
                    placeholder="👑"
                  />
                </label>
                <div className="app-emoji-grid" role="group" aria-label="Premium emojis">
                  {BADGE_EMOJIS.map((em) => (
                    <button
                      type="button"
                      key={em}
                      className={draft.badgeEmoji === em ? 'active' : ''}
                      onClick={() => setDraft({ ...draft, badgeEmoji: em })}
                      title={'Use ' + em}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              <div className="app-badge-gallery" role="group" aria-label="Animated badge styles">
                {BADGE_STYLES.map((style) => {
                  const chosen = draft.badgeStyle === style.id
                  return (
                    <button
                      type="button"
                      key={style.id}
                      className={'app-style-card' + (chosen ? ' chosen' : '')}
                      aria-pressed={chosen}
                      title={style.description}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          badgeStyle: style.id,
                          badgeEmoji: draft.badgeEmoji || style.emoji,
                        })
                      }
                    >
                      <RoleBadge
                        forceShow
                        role={{
                          id: style.id,
                          name: style.name,
                          badgeStyle: style.id,
                          badgeEmoji: style.emoji,
                          badgeText: draft.badgeText || draft.name || style.name,
                          badgePlacement: 'profile',
                          badgeSize: 'compact',
                        }}
                      />
                      <small>{style.name}</small>
                    </button>
                  )
                })}
              </div>

              <div className="app-matrix-head">
                <h3>Feature permissions ({FEATURES.length})</h3>
                <div className="app-bulk">
                  <span>Set shown:</span>
                  {stateMeta.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      className={'st-btn-' + s.id}
                      onClick={() => bulkSet(s.id)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="app-filter-bar">
                <div className="app-search-box">
                  <Search size={15} />
                  <input
                    aria-label="Search features"
                    placeholder="Filter features (e.g. 4K, banner, DeepFilterNet, soundboard…)"
                    value={featureQuery}
                    onChange={(e) => setFeatureQuery(e.target.value)}
                  />
                </div>
                <div className="app-group-chips" role="group" aria-label="Feature categories">
                  <button
                    type="button"
                    className={groupFilter === 'all' ? 'active' : ''}
                    onClick={() => setGroupFilter('all')}
                  >
                    All ({FEATURES.length})
                  </button>
                  {FEATURE_GROUPS.map((g) => (
                    <button
                      type="button"
                      key={g.id}
                      className={groupFilter === g.id ? 'active' : ''}
                      onClick={() => setGroupFilter(g.id)}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="app-feature-list">
                {filteredFeatures.map((feat) => {
                  const current = draft.features[feat.key] ?? 'enabled'
                  return (
                    <div className="app-feature-row" key={feat.key} data-feature-key={feat.key}>
                      <div className="app-feature-info">
                        <strong>{feat.label}</strong>
                        <small>{feat.description}</small>
                      </div>
                      <div className="app-state-group" role="group" aria-label={feat.label + ' state'}>
                        {stateMeta.map(({ id, label, hint, icon: Icon }) => (
                          <button
                            type="button"
                            key={id}
                            title={hint}
                            aria-pressed={current === id}
                            className={'st-' + id + (current === id ? ' active' : '')}
                            onClick={() => setFeatureState(feat.key, id)}
                          >
                            <Icon size={13} />
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                })}
                {!filteredFeatures.length && <div className="empty">No matching features</div>}
              </div>
            </section>
          ) : (
            <div className="empty">Select a role to configure</div>
          )}
        </div>
      )}

      {subtab === 'subscriptions' &&
        (subscriptionsSupported ? (
          <SubscriptionsView
            roles={roles}
            users={users}
            busy={busy}
            onAction={onAction}
            onQuery={onQuery}
          />
        ) : (
          <div className="empty">
            <p>This core has no subscriptions yet. Upgrade it first.</p>
            {onUpgradeCore && (
              <button type="button" className="primary" onClick={onUpgradeCore}>
                Open Upgrade core
              </button>
            )}
          </div>
        ))}

      {subtab === 'members' && (
        <div className="app-split">
          <section className="list app-role-list" aria-label="Members">
            <div className="tools">
              <Search />
              <input
                placeholder="Search user name or ID"
                value={memberQuery}
                onChange={(e) => setMemberQuery(e.target.value)}
              />
            </div>
            {filteredUsers.map((u) => {
              const overrideCount = Object.keys(u.featureOverrides ?? {}).length
              return (
                <button
                  type="button"
                  key={u.id}
                  className={selectedUser?.id === u.id ? 'selected' : ''}
                  onClick={() => setSelectedUserId(u.id)}
                >
                  <div className="avatar">{u.displayName.slice(0, 1)}</div>
                  <div>
                    <b>{u.displayName}</b>
                    <small>@{u.username}</small>
                  </div>
                  <div className="app-user-right">
                    {u.role && <RoleBadge role={u.role} compact forceShow />}
                    {overrideCount > 0 && <span className="app-tag">{overrideCount} custom</span>}
                  </div>
                  <ChevronRight />
                </button>
              )
            })}
            {!filteredUsers.length && <div className="empty">No matching accounts</div>}
          </section>

          {selectedUser ? (
            <section className="detail app-editor" key={selectedUser.id}>
              <div className="app-editor-head">
                <div className="identity">
                  <div className="avatar">{selectedUser.displayName.slice(0, 1)}</div>
                  <div>
                    <h2>{selectedUser.displayName}</h2>
                    <small>
                      @{selectedUser.username} · ID {selectedUser.id}
                    </small>
                  </div>
                </div>
                {selectedUser.role && <RoleBadge role={selectedUser.role} forceShow />}
              </div>

              <div className="app-user-role-box">
                <label>
                  Assigned role
                  <select
                    aria-label="Assigned role"
                    disabled={!!busy}
                    value={selectedUser.permanentRoleId ?? selectedUser.roleId ?? DEFAULT_ROLE_ID}
                    onChange={(e) =>
                      onAction('userRole', { userId: selectedUser.id, roleId: e.target.value })
                    }
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.badgeEmoji ? r.badgeEmoji + ' ' : ''}
                        {r.name}
                        {r.isDefault ? ' (Default)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {Object.keys(selectedUser.featureOverrides ?? {}).length > 0 && (
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() =>
                      onAction(
                        'userFeatureReset',
                        { userId: selectedUser.id },
                        `Reset all personal feature overrides for @${selectedUser.username} back to their role defaults?`,
                      )
                    }
                  >
                    <RotateCcw />
                    Reset overrides
                  </button>
                )}
              </div>

              <MemberSubscription user={selectedUser} roles={roles} busy={busy} onAction={onAction} />

              <h3>Per-user feature overrides</h3>
              <p>
                Overrides apply only to <b>@{selectedUser.username}</b> on top of their{' '}
                <b>{selectedUserRole?.name ?? 'User'}</b> role. Choose <b>Inherit</b> to follow the role.
              </p>

              <div className="app-filter-bar">
                <div className="app-search-box">
                  <Search size={15} />
                  <input
                    aria-label="Filter user features"
                    placeholder="Filter features…"
                    value={memberFeatureQuery}
                    onChange={(e) => setMemberFeatureQuery(e.target.value)}
                  />
                </div>
                <div className="app-group-chips">
                  <button
                    type="button"
                    className={memberGroupFilter === 'all' ? 'active' : ''}
                    onClick={() => setMemberGroupFilter('all')}
                  >
                    All
                  </button>
                  {FEATURE_GROUPS.map((g) => (
                    <button
                      type="button"
                      key={g.id}
                      className={memberGroupFilter === g.id ? 'active' : ''}
                      onClick={() => setMemberGroupFilter(g.id)}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="app-feature-list">
                {memberFeatures.map((feat) => {
                  const roleDefault = selectedUserRole?.features[feat.key] ?? 'enabled'
                  const override = selectedUser.featureOverrides?.[feat.key]
                  const effective = override ?? roleDefault
                  return (
                    <div className="app-feature-row" key={feat.key}>
                      <div className="app-feature-info">
                        <strong>
                          {feat.label}
                          {override && <span className="app-override-dot">Custom</span>}
                        </strong>
                        <small>
                          Role default: <b>{roleDefault}</b> · Effective: <b>{effective}</b>
                        </small>
                      </div>
                      <div className="app-state-group" role="group" aria-label={feat.label + ' override'}>
                        <button
                          type="button"
                          disabled={!!busy}
                          aria-pressed={!override}
                          className={!override ? 'st-inherit active' : 'st-inherit'}
                          onClick={() =>
                            override &&
                            onAction('userFeatureOverride', {
                              userId: selectedUser.id,
                              feature: feat.key,
                              state: 'inherit',
                            })
                          }
                        >
                          Inherit
                        </button>
                        {stateMeta.map(({ id, label, hint, icon: Icon }) => (
                          <button
                            type="button"
                            key={id}
                            disabled={!!busy}
                            title={hint}
                            aria-pressed={override === id}
                            className={'st-' + id + (override === id ? ' active' : '')}
                            onClick={() =>
                              onAction('userFeatureOverride', {
                                userId: selectedUser.id,
                                feature: feat.key,
                                state: id,
                              })
                            }
                          >
                            <Icon size={13} />
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          ) : (
            <div className="empty">No user selected</div>
          )}
        </div>
      )}
    </div>
  )
}
