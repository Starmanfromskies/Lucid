import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { Avatar } from './Avatar'
import { Check, Copy, Download, KeyRound, LockKeyhole, ShieldAlert, ShieldCheck, X } from 'lucide-react'
import type { User } from './model'
import {
  acceptChangedKey,
  contact,
  encryptionStatus,
  encryptionVersion,
  enterPassword,
  enterRecoveryKey,
  peers,
  recoveryKey,
  recoveryKeySaved,
  replaceIdentity,
  safetyNumberWith,
  setVerified,
  watchEncryption,
} from './secure/identity'
import './encryption.css'

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')

/** Renders again when my keys or the keys of a contact change. */
export function useEncryption() {
  useSyncExternalStore(watchEncryption, encryptionVersion)
  return encryptionStatus()
}

function Dialog({
  title,
  note,
  icon,
  danger,
  onClose,
  children,
}: {
  title: string
  note: string
  icon: ReactNode
  danger?: boolean
  onClose: () => void
  children: ReactNode
}) {
  const node = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    node.current?.showModal()
    node.current?.querySelector('input')?.focus()
  }, [])
  return (
    <dialog
      ref={node}
      className="en-dialog"
      data-danger={danger || undefined}
      aria-label={title}
      onClose={onClose}
      onKeyDown={(e) => e.key === 'Escape' && e.stopPropagation()}
      onPointerDown={(e) => e.target === node.current && node.current?.close()}
    >
      <div className="en-body">
        <header>
          <span className="en-icon" aria-hidden>
            {icon}
          </span>
          <div>
            <h2>{title}</h2>
            <p dir="auto">{note}</p>
          </div>
          <button type="button" className="en-close" aria-label="Close" onClick={() => node.current?.close()}>
            <X size={18} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

/** The recovery key with the two ways to keep it. */
function RecoveryKey({ username, onSaved }: { username: string; onSaved?: () => void }) {
  const [copied, mark] = useState(false)
  const [error, fail] = useState('')
  const key = recoveryKey()
  async function copy() {
    await window.drift.copy(key)
    mark(true)
  }
  async function file() {
    fail('')
    try {
      if (await window.drift.encryptionKey?.export(key, username)) onSaved?.()
    } catch (e) {
      fail(errorText(e))
    }
  }
  return (
    <>
      <code className="en-key" aria-label="Recovery key">
        {key}
      </code>
      <div className="en-actions">
        <button type="button" onClick={() => void copy()}>
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" onClick={() => void file()}>
          <Download size={15} />
          Save as a file
        </button>
      </div>
      {error && (
        <p className="en-error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

function SaveDialog({ username, onClose }: { username: string; onClose: () => void }) {
  return (
    <Dialog
      title="Your recovery key"
      note="A spare way into your chats"
      icon={<KeyRound size={20} />}
      onClose={onClose}
    >
      <p>
        You need it only if you forget your password. It then brings back your encrypted chats. Save it
        outside this PC, for example on your phone, and show it to nobody.
      </p>
      <RecoveryKey username={username} />
      <div className="en-foot">
        <span />
        <button type="button" className="en-primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  )
}

type Way = 'password' | 'key' | 'reset'
const ways = {
  password: {
    title: 'Enter your password',
    action: 'Continue',
    label: 'Password',
  },
  key: { title: 'Enter your recovery key', action: 'Open chats', label: 'Recovery key' },
  reset: { title: 'Start without your old chats', action: 'Start fresh', label: 'Password' },
}
/** Opens the chats on this PC, or links a PC that has them open to the password. */
function OpenDialog({
  linked,
  password,
  onClose,
}: {
  linked: boolean
  password: boolean
  onClose: () => void
}) {
  const [way, take] = useState<Way>(linked || password ? 'password' : 'key')
  const [value, type] = useState('')
  const [busy, work] = useState(false)
  const [error, fail] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    work(true)
    fail('')
    try {
      await { password: enterPassword, key: enterRecoveryKey, reset: replaceIdentity }[way](value)
      onClose()
    } catch (e) {
      fail(errorText(e))
      work(false)
    }
  }
  const change = (next: Way) => {
    take(next)
    type('')
    fail('')
  }
  const { title, action, label } = ways[way]
  return (
    <Dialog
      title={title}
      note={way === 'reset' ? 'This cannot be undone' : 'To open your encrypted chats'}
      danger={way === 'reset'}
      icon={way === 'reset' ? <ShieldAlert size={20} /> : <KeyRound size={20} />}
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <p>
          {way === 'reset'
            ? 'Your old encrypted chats stay closed for good. New ones work as usual. Your contacts see that your key changed.'
            : way === 'key'
              ? 'Your password was reset, or this account is not linked to it yet. The recovery key opens your chats. You can also open Lucid on a PC where you can read them and enter your password there.'
              : linked
                ? 'Your chats are now end-to-end encrypted. Enter your password once, and they open on every PC where you sign in.'
                : 'Your password opens your encrypted chats on this PC.'}
        </p>
        <input
          key={way}
          autoFocus
          className={way === 'key' ? 'en-input-key' : ''}
          type={way === 'key' ? 'text' : 'password'}
          autoComplete={way === 'key' ? 'off' : 'current-password'}
          spellCheck={false}
          maxLength={way === 'key' ? 80 : 256}
          aria-label={label}
          placeholder={way === 'key' ? '30 letters and digits' : label}
          value={value}
          disabled={busy}
          onChange={(e) => type(e.target.value)}
        />
        {error && (
          <p className="en-error" role="alert">
            {error}
          </p>
        )}
        <div className="en-foot">
          {linked ? (
            <span />
          ) : (
            <button
              type="button"
              className="en-link"
              disabled={busy}
              onClick={() => change(way === 'key' ? 'reset' : 'key')}
            >
              {way === 'key' ? 'I have neither' : 'Use my recovery key'}
            </button>
          )}
          <button
            className={'en-primary' + (way === 'reset' ? ' en-danger' : '')}
            disabled={busy || !value.trim()}
          >
            {busy ? 'One moment…' : action}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

/** A strip for what the member has to do. */
export function EncryptionNotice({ username }: { username: string }) {
  const status = useEncryption()
  const [open, show] = useState<'chats' | 'key' | null>(null)
  const closed = status.step === 'recovery'
  // Without the key nothing can be read, so this one opens by itself.
  useEffect(() => {
    if (closed) show('chats')
  }, [closed])
  const unlinked = status.step === 'ready' && status.unlinked
  const remind = status.step === 'ready' && status.unsaved && !unlinked
  const waits = closed || unlinked || remind
  // Another PC may have done it meanwhile.
  const asking = open === 'chats' && (closed || unlinked)
  if (!waits && !open) return null
  return (
    <>
      {waits && (
        <div className="en-strip" data-tone={closed ? 'warn' : undefined} role="status">
          <KeyRound size={16} />
          <span>
            {closed
              ? 'Your encrypted chats are still closed on this PC.'
              : unlinked
                ? 'Enter your password once, so your chats open on every PC where you sign in.'
                : 'Forgot your password one day? A recovery key brings your chats back.'}
          </span>
          <button type="button" onClick={() => show(remind ? 'key' : 'chats')}>
            {closed ? 'Open chats' : unlinked ? 'Enter password' : 'Show key'}
          </button>
          {remind && (
            <button
              type="button"
              className="en-close"
              aria-label="Close"
              title="You always find it in Settings"
              onClick={recoveryKeySaved}
            >
              <X size={15} />
            </button>
          )}
        </div>
      )}
      {asking && (
        <OpenDialog
          linked={unlinked}
          password={status.step === 'recovery' && status.password}
          onClose={() => show(null)}
        />
      )}
      {open === 'key' && (
        <SaveDialog
          username={username}
          onClose={() => {
            show(null)
            recoveryKeySaved()
          }}
        />
      )}
    </>
  )
}

/** Settings → Privacy & safety. */
export function EncryptionSettings({ username }: { username: string }) {
  const status = useEncryption()
  const [shown, show] = useState(false)
  if (status.step !== 'ready')
    return (
      <p className="en-quiet">
        {status.step === 'recovery'
          ? 'Your chats are still closed on this PC. Use “Open chats” at the top of the window.'
          : (status.problem ?? 'Starting…')}
      </p>
    )
  return (
    <div className="en-settings">
      <p>
        Messages, files, calls, cameras and screen shares are encrypted on your PC and opened only on the PCs
        of the people in the conversation.
      </p>
      <p className="en-quiet">
        Your password opens them on a new PC. If you forget it, only your recovery key brings them back.
      </p>
      {shown ? (
        <RecoveryKey username={username} onSaved={recoveryKeySaved} />
      ) : (
        <div className="en-actions">
          <button type="button" onClick={() => show(true)}>
            <KeyRound size={15} />
            Show recovery key
          </button>
        </div>
      )}
    </div>
  )
}

/** The lock above a conversation: who can read it, and the numbers to compare. */
export function ConversationSecurity({
  users,
  members,
  me,
  onClose,
}: {
  users: User[]
  members: number[]
  me: number
  onClose: () => void
}) {
  useEncryption()
  const others = members.filter((id) => id !== me)
  const [chosen, choose] = useState<number | null>(others.length === 1 ? others[0] : null)
  const [withKeys, found] = useState<Set<number>>()
  const [digits, count] = useState<string[]>()
  const [error, fail] = useState('')
  const list = others.join()
  useEffect(() => {
    let active = true
    peers(others).then(
      (keys) => active && found(new Set(keys.keys())),
      (e) => active && fail(errorText(e)),
    )
    return () => {
      active = false
    }
  }, [list])
  useEffect(() => {
    count(undefined)
    if (chosen === null || !withKeys?.has(chosen)) return
    let active = true
    safetyNumberWith(chosen).then(
      (value) => active && count(value),
      (e) => active && fail(errorText(e)),
    )
    return () => {
      active = false
    }
  }, [chosen, withKeys, chosen === null ? '' : contact(chosen)?.key])
  const person = (id: number) => users.find((user) => user.id === id)
  const name = (id: number) => person(id)?.displayName ?? 'Member'
  const tone = (id: number) =>
    contact(id)?.changed ? 'warn' : contact(id)?.verified && withKeys?.has(id) ? 'good' : undefined
  const state = (id: number) =>
    withKeys && !withKeys.has(id)
      ? 'Needs to update Lucid'
      : contact(id)?.changed
        ? 'Key changed'
        : contact(id)?.verified
          ? 'Compared'
          : 'Encrypted'
  const known = chosen === null ? undefined : contact(chosen)
  return (
    <Dialog
      title="End-to-end encrypted"
      note={
        others.length === 1 ? 'You and ' + name(others[0]) : members.length + ' people in this conversation'
      }
      icon={<LockKeyhole size={20} />}
      onClose={onClose}
    >
      <p>
        Only the people in this conversation can read new messages and files. Lucid’s servers store them
        locked and have no key. They still see who writes, when, how much, and reactions.
      </p>
      {error && (
        <p className="en-error" role="alert">
          {error}
        </p>
      )}
      {others.length > 1 && (
        <ul className="en-people">
          {others.map((id) => (
            <li key={id}>
              <button
                type="button"
                aria-expanded={chosen === id}
                onClick={() => choose(chosen === id ? null : id)}
              >
                {person(id) && <Avatar user={person(id)!} size={28} />}
                <span dir="auto">{name(id)}</span>
                <small data-tone={tone(id)}>{state(id)}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {chosen !== null && (
        <section className="en-safety">
          <header>
            {others.length === 1 && person(chosen) && <Avatar user={person(chosen)!} size={36} />}
            <h3 dir="auto">{others.length === 1 ? name(chosen) : 'Safety number with ' + name(chosen)}</h3>
            {others.length === 1 && <small data-tone={tone(chosen)}>{state(chosen)}</small>}
          </header>
          {withKeys && !withKeys.has(chosen) ? (
            <p>
              This person still has an older version of Lucid. Your messages wait encrypted and open for them
              after the update, once you are online.
            </p>
          ) : (
            <>
              {known?.changed && (
                <p className="en-warn">
                  <ShieldAlert size={16} />
                  This person has a new key. That happens after a lost recovery key. If you did not expect it,
                  ask them in person.
                </p>
              )}
              <code className="en-digits" aria-label="Safety number">
                {(digits ?? Array<string>(12).fill('·····')).map((part, i) => (
                  <span key={i}>{part}</span>
                ))}
              </code>
              <p className="en-quiet">
                Compare this number in person or on another app. If both of you see the same one, nobody is in
                between.
              </p>
              <div className="en-actions">
                <button
                  type="button"
                  className={known?.verified ? undefined : 'en-primary'}
                  disabled={!digits}
                  onClick={() => setVerified(chosen, !known?.verified)}
                >
                  <ShieldCheck size={15} />
                  {known?.verified ? 'Undo “compared”' : 'The numbers match'}
                </button>
                {known?.changed && (
                  <button type="button" onClick={() => acceptChangedKey(chosen)}>
                    Go on without comparing
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      )}
    </Dialog>
  )
}
