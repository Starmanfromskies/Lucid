import { useId, useState, type FormEvent } from 'react'
import { api } from './api'
import { RoleBadge } from './RoleBadge'
import type { State, SubscriptionInfo } from './model'

const day = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric' })

/** The server decides what is active. This card only shows it and sends a code. */
export function SubscriptionCard({ state, refresh }: { state: State; refresh: () => Promise<void> }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string }>()
  const id = useId()
  // A server before 1.0.50 has no subscriptions.
  if (!state.subscriptions) return null
  const now = Date.now()
  const list = state.subscriptions.filter((s) => s.expires > now)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || !code.trim()) return
    setBusy(true)
    setResult(undefined)
    try {
      const answer = await api<{ role: { name: string }; days: number; subscriptions: SubscriptionInfo[] }>(
        'redeem',
        { code },
      )
      const added = answer.days === 1 ? '1 day' : answer.days + ' days'
      setCode('')
      setResult({ ok: true, text: `Code accepted. Added ${added} of ${answer.role.name}.` })
      await refresh()
    } catch (error) {
      setResult({ ok: false, text: (error as Error).message || 'Could not activate the code. Try again.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="st-card st-form" onSubmit={submit} noValidate aria-labelledby={id + 'title'}>
      <header className="st-card-head">
        <h3 id={id + 'title'}>Subscription</h3>
      </header>
      {list.map((s) => (
        <div className="st-row" key={s.role.id}>
          <div className="st-row-text">
            <b>{s.role.name}</b>
            <small>
              {s.starts > now
                ? `Starts ${day.format(s.starts)} and ends ${day.format(s.expires)}.`
                : `Active until ${day.format(s.expires)}.`}
            </small>
          </div>
          <RoleBadge role={s.role} forceShow compact />
        </div>
      ))}
      {!!state.passUntil && (
        <div className="st-row">
          <div className="st-row-text">
            <b>VIP pass from a friend</b>
            <small>Active until {day.format(state.passUntil)}.</small>
          </div>
        </div>
      )}
      {!list.length && !state.passUntil && <p className="st-card-text">You have no active subscription.</p>}
      <label htmlFor={id + 'code'}>
        Activation code
        <input
          id={id + 'code'}
          value={code}
          disabled={busy}
          maxLength={64}
          autoComplete="off"
          spellCheck={false}
          placeholder="LUCID-XXXXX-XXXXX-XXXXX-XXXXX"
          onChange={(e) => {
            setCode(e.target.value)
            if (result) setResult(undefined)
          }}
        />
      </label>
      {result && (
        <p className={'st-note ' + (result.ok ? 'ok' : 'error')} role={result.ok ? 'status' : 'alert'}>
          {result.text}
        </p>
      )}
      <div className="st-actions">
        <button className="st-button accent" disabled={busy || !code.trim()}>
          {busy ? 'Activating…' : 'Activate code'}
        </button>
      </div>
    </form>
  )
}
