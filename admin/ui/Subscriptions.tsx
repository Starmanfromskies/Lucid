import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Copy, Gift, KeyRound, X } from 'lucide-react'
import { DEFAULT_ROLE_ID, FOUNDER_ROLE_ID, type AppRole } from '../../server/features.mjs'
import type { AppAccount } from './AppControl'

export type AccountSubscription = { roleId: string; starts: number; expires: number; source: string }
type ActivationCode = {
  id: number
  hint: string
  roleId: string
  days: number
  note: string
  created: number
  usedAt: number | null
  revokedAt: number | null
  usedBy: number | null
  username: string | null
}
type Ask = (op: string, body: Record<string, unknown>, confirmTitle?: string) => void
type Query = (op: string, body?: Record<string, unknown>) => Promise<any>

const date = (at: number) =>
  new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const sellable = (roles: AppRole[]) =>
  roles.filter((r) => r.id !== DEFAULT_ROLE_ID && r.id !== FOUNDER_ROLE_ID)
const roleName = (roles: AppRole[], id: string) => roles.find((r) => r.id === id)?.name ?? id

function RoleAndDays({ roles, days }: { roles: AppRole[]; days: number }) {
  return (
    <>
      <label>
        Role
        <select name="roleId" defaultValue={sellable(roles).find((r) => r.id === 'pro')?.id}>
          {sellable(roles).map((r) => (
            <option key={r.id} value={r.id}>
              {r.badgeEmoji ? r.badgeEmoji + ' ' : ''}
              {r.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Days
        <input name="days" type="number" min={1} max={3660} required defaultValue={days} />
      </label>
    </>
  )
}

function SubscriptionRows({
  user,
  roles,
  busy,
  onAction,
  showUser,
}: {
  user: AppAccount
  roles: AppRole[]
  busy: string
  onAction: Ask
  showUser?: boolean
}) {
  const now = Date.now()
  return (user.subscriptions ?? []).map((s) => {
    const ended = s.expires <= now
    return (
      <div className="app-feature-row" key={user.id + s.roleId}>
        <div className="app-feature-info">
          <strong>
            {showUser ? `${user.displayName} · ` : ''}
            {roleName(roles, s.roleId)}
          </strong>
          <small>
            {ended
              ? `Ended ${date(s.expires)}`
              : s.starts > now
                ? `Starts ${date(s.starts)}, ends ${date(s.expires)}`
                : `Active until ${date(s.expires)}`}
            {' · '}
            {s.source.startsWith('code') ? 'Activation code' : 'Added in Admin'}
          </small>
        </div>
        {!ended && (
          <button
            type="button"
            className="danger"
            disabled={!!busy}
            aria-label={`End ${roleName(roles, s.roleId)} for @${user.username}`}
            onClick={() =>
              onAction(
                'subscriptionEnd',
                { userId: user.id, roleId: s.roleId },
                `End the ${roleName(roles, s.roleId)} subscription of @${user.username} now? The time left is lost.`,
              )
            }
          >
            <X />
            End
          </button>
        )}
      </div>
    )
  })
}

/** Part of the per-user view: what this account has, and time added by hand. */
export function MemberSubscription(props: {
  user: AppAccount
  roles: AppRole[]
  busy: string
  onAction: Ask
}) {
  const { user, roles, busy, onAction } = props
  if (!user.subscriptions) return null
  function grant(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    onAction('subscriptionGrant', {
      userId: user.id,
      roleId: String(f.get('roleId')),
      days: Number(f.get('days')),
    })
  }
  return (
    <>
      <h3>Subscription</h3>
      <p>
        A subscription gives its role until the end date. The role with the higher priority applies. Time
        added to a running subscription extends it.
      </p>
      {user.subscriptions.length > 0 && (
        <div className="app-feature-list">
          <SubscriptionRows {...props} />
        </div>
      )}
      <form className="app-user-role-box" aria-label="Add subscription" onSubmit={grant}>
        <RoleAndDays roles={roles} days={30} />
        <button type="submit" disabled={!!busy}>
          <Gift />
          Add time
        </button>
      </form>
    </>
  )
}

export function SubscriptionsView({
  roles,
  users,
  busy,
  onAction,
  onQuery,
}: {
  roles: AppRole[]
  users: AppAccount[]
  busy: string
  onAction: Ask
  onQuery: Query
}) {
  const [codes, setCodes] = useState<ActivationCode[]>()
  const [fresh, setFresh] = useState<string[]>([])
  const [note, setNote] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  const query = useRef(onQuery)
  query.current = onQuery

  // Reads the list again after an operation of this panel has finished.
  useEffect(() => {
    if (busy) return
    let live = true
    void query.current('codesList').then((reply) => {
      if (live && Array.isArray(reply?.codes)) setCodes(reply.codes)
    })
    return () => {
      live = false
    }
  }, [busy, fresh])

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setNote('')
    const reply = await onQuery('codesCreate', {
      roleId: String(f.get('roleId')),
      days: Number(f.get('days')),
      count: Number(f.get('count')),
      note: String(f.get('note') ?? ''),
    })
    if (Array.isArray(reply?.codes)) setFresh(reply.codes)
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(fresh.join('\n'))
      setNote('Copied.')
    } catch {
      box.current?.select()
      setNote('Press Ctrl+C to copy the selected codes.')
    }
  }

  const paying = users.filter((u) => u.subscriptions?.some((s) => s.expires > Date.now()))
  return (
    <div className="app-subscriptions">
      <section className="detail app-editor" aria-label="Create activation codes">
        <h2>Create activation codes</h2>
        <p>Each code works once. A member enters it in Lucid under Settings, My account.</p>
        <form className="app-user-role-box" onSubmit={create}>
          <RoleAndDays roles={roles} days={30} />
          <label>
            Number of codes
            <input name="count" type="number" min={1} max={200} required defaultValue={1} />
          </label>
          <label>
            Note
            <input name="note" maxLength={80} placeholder="For example, who bought them" />
          </label>
          <button type="submit" className="primary" disabled={!!busy}>
            <KeyRound />
            Create codes
          </button>
        </form>
        {fresh.length > 0 && (
          <div className="app-fresh-codes">
            <label>
              New codes
              <textarea ref={box} readOnly rows={Math.min(fresh.length, 8)} value={fresh.join('\n')} />
            </label>
            <p role="status">
              {note || 'Copy these now. The server keeps only a fingerprint and cannot show them again.'}
            </p>
            <div className="row">
              <button type="button" onClick={() => void copy()}>
                <Copy />
                Copy all
              </button>
              <button
                type="button"
                onClick={() => {
                  setFresh([])
                  setNote('')
                }}
              >
                Done
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="detail app-editor" aria-label="Active subscriptions">
        <h2>Active subscriptions</h2>
        {paying.length ? (
          <div className="app-feature-list">
            {paying.map((u) => (
              <SubscriptionRows key={u.id} user={u} roles={roles} busy={busy} onAction={onAction} showUser />
            ))}
          </div>
        ) : (
          <p>Nobody has a subscription yet.</p>
        )}
      </section>

      <section className="detail app-editor" aria-label="Activation codes">
        <h2>Codes</h2>
        {codes?.length ? (
          <div className="app-feature-list">
            {codes.map((c) => (
              <div className="app-feature-row" key={c.id}>
                <div className="app-feature-info">
                  <strong>
                    …{c.hint} · {roleName(roles, c.roleId)}, {c.days} {c.days === 1 ? 'day' : 'days'}
                  </strong>
                  <small>
                    {c.usedAt
                      ? `Used by ${c.username ? '@' + c.username : 'a removed account'} on ${date(c.usedAt)}`
                      : c.revokedAt
                        ? `Cancelled on ${date(c.revokedAt)}`
                        : `Unused, created ${date(c.created)}`}
                    {c.note && ' · ' + c.note}
                  </small>
                </div>
                {!c.usedAt && !c.revokedAt && (
                  <button
                    type="button"
                    className="danger"
                    disabled={!!busy}
                    aria-label={'Cancel code ' + c.hint}
                    onClick={() =>
                      onAction('codeRevoke', { codeId: c.id }, `Cancel the unused code ending in ${c.hint}?`)
                    }
                  >
                    <X />
                    Cancel code
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p>{codes ? 'No codes yet.' : 'Loading codes…'}</p>
        )}
      </section>
    </div>
  )
}
