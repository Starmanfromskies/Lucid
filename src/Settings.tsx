import { gameConfig, gameHistory, saveGameConfig, playtime } from './activity'
import { SpotifyAccount } from './SpotifyAccount'
import { Clearwave } from './Clearwave'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import {
  Activity,
  AppWindow,
  AtSign,
  Bell,
  BellOff,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Hash,
  IdCard,
  Info,
  Keyboard,
  LogOut,
  Mic,
  Palette,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  UserRound,
  X,
  type LucideIcon,
} from 'lucide-react'
import { api } from './api'
import { cueNames, type Cue } from './cues'
import { playCue, setSoundVolume, soundVolume, subscribeSoundSettings } from './sounds'
import { getNotificationPrefs, saveNotificationPrefs, subscribeNotificationPrefs } from './notifications'
import { Avatar, DisplayName, lightColor } from './Avatar'
import { AppearancePage, type useAppearance } from './Appearance'
import type { State, User } from './model'
import {
  defaults,
  getPreferences,
  keyName,
  savePreferences,
  subscribePreferences,
  type Preferences,
} from './preferences'
import { ProfileBanner, themes as profileThemes } from './ProfileArt'
import { RoleBadge } from './RoleBadge'
import { SubscriptionCard } from './Subscription'
import { FeatureBadge, FeatureGuard, FeatureNotice, useFeature } from './FeatureGate'
import { checkForUpdates, installEndsCall, installUpdate, megabytes, useInCall, useUpdates } from './updates'
import { PATCH_NOTES, type PatchChange, type PatchChangeKind } from './patchNotes'
import { diagnostics, saveAutoDiagnostics, subscribeDiagnostics } from './diagnostics'
import { VoiceSettingsForm } from './VoiceSettings'
import { isPortalItemNew, usePortal, type PortalItem } from './portal'
import { EncryptionSettings } from './Encryption'
import { changePassword } from './secure/identity'
import { passwordProblem } from './secure/password'
import './settings.css'

export type SettingsSection =
  'account' | 'profile' | 'appearance' | 'voice' | 'notifications' | 'keybinds' | 'privacy' | 'app' | 'about'
export type SettingsPageProps = {
  state: State
  me: User
  appearance: ReturnType<typeof useAppearance>
  section?: SettingsSection
  onClose: () => void
  onEditProfile: () => void
  onLogout: () => void
  refresh: () => Promise<void>
}

const linux = window.drift?.platform === 'linux'
const platformName = linux ? 'Linux' : 'Windows'
type Entry = { id: SettingsSection; label: string; icon: LucideIcon; blurb: string }
const groups: { title: string; items: Entry[] }[] = [
  {
    title: 'User',
    items: [
      {
        id: 'account',
        label: 'My account',
        icon: UserRound,
        blurb: 'Your sign-in details, subscription, password and sessions.',
      },
      { id: 'profile', label: 'Profile', icon: IdCard, blurb: 'How other people see you across Lucid.' },
      {
        id: 'privacy',
        label: 'Privacy & safety',
        icon: ShieldCheck,
        blurb: 'Encryption, game activity and blocked people.',
      },
    ],
  },
  {
    title: 'App',
    items: [
      {
        id: 'appearance',
        label: 'Appearance',
        icon: Palette,
        blurb: 'Text size, interface size, colors and the window icon on this PC.',
      },
      {
        id: 'voice',
        label: 'Voice & video',
        icon: Mic,
        blurb: 'Microphone, speakers, camera and noise suppression on this PC.',
      },
      {
        id: 'notifications',
        label: 'Notifications',
        icon: Bell,
        blurb: 'Call sounds and desktop alerts on this PC.',
      },
      {
        id: 'keybinds',
        label: 'Keybinds',
        icon: Keyboard,
        blurb: 'Push to talk and the key you hold to speak.',
      },
    ],
  },
  {
    title: 'Desktop',
    items: [
      {
        id: 'app',
        label: platformName,
        icon: AppWindow,
        blurb: 'How Lucid starts and closes on this PC.',
      },
      { id: 'about', label: 'About', icon: Info, blurb: 'Version, updates and release notes.' },
    ],
  },
]
const entries = groups.flatMap((g) => g.items)
const releases = 'https://github.com/Starmanfromskies/Lucid/releases'
const focusable =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), ' +
  'textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

// Old servers answer new actions with "Unknown action." Explain that instead.
function failure(error: unknown, task: string) {
  const text = (error as Error)?.message || 'Request failed. Please try again.'
  return /unknown (action|route)/i.test(text) ? 'Update the Lucid server to ' + task + ' from the app.' : text
}

export default function SettingsPage(props: SettingsPageProps) {
  const { state, me, appearance } = props
  const [section, setSection] = useState<SettingsSection>(props.section ?? 'account')
  const { version } = useUpdates()
  const root = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLDivElement>(null)
  const close = useRef(props.onClose)
  close.current = props.onClose
  const titleId = useId()
  const current = entries.find((e) => e.id === section) ?? entries[0]

  useEffect(() => {
    if (props.section) setSection(props.section)
  }, [props.section])

  useEffect(() => {
    main.current?.scrollTo({ top: 0 })
  }, [section])

  // Start on the chosen section and give focus back to whatever opened the page.
  useLayoutEffect(() => {
    const page = root.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    page?.querySelector<HTMLElement>('.st-tab[aria-current="page"]')?.focus({ preventScroll: true })
    return () => {
      const active = document.activeElement
      const lost = !active || active === document.body || !!page?.contains(active)
      if (lost && opener?.isConnected && !page?.contains(opener)) opener.focus({ preventScroll: true })
    }
  }, [])

  // Escape closes the page unless a dialog above it should handle the key first.
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      const page = root.current
      if (e.key !== 'Escape' || e.defaultPrevented || !page) return
      const above = document.querySelectorAll('dialog[open], .backdrop, .update-confirm')
      if ([...above].some((layer) => !layer.contains(page))) return
      e.preventDefault()
      close.current()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [])

  // Keep Tab inside the page. The title bar above stays usable with the mouse.
  function trap(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Tab' || !root.current) return
    const items = [...root.current.querySelectorAll<HTMLElement>(focusable)].filter(
      (el) => el.getClientRects().length > 0,
    )
    if (!items.length) return
    const first = items[0],
      last = items[items.length - 1]
    const active = document.activeElement
    if (e.shiftKey && (active === first || !root.current.contains(active))) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  // Up and down arrows, Home and End move between sections in the navigation.
  function moveFocus(e: ReactKeyboardEvent<HTMLElement>) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const tabs = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('.st-tab')]
    const index = tabs.indexOf(document.activeElement as HTMLButtonElement)
    if (index < 0) return
    e.preventDefault()
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? tabs.length - 1
          : (index + (e.key === 'ArrowDown' ? 1 : -1) + tabs.length) % tabs.length
    tabs[next].focus()
  }

  return (
    <div
      className="st-page"
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={trap}
    >
      <nav className="st-nav" aria-label="Settings sections" onKeyDown={moveFocus}>
        <h1 id={titleId}>Settings</h1>
        {groups.map((group) => (
          <div className="st-group" role="group" aria-label={group.title} key={group.title}>
            <h4 aria-hidden>{group.title}</h4>
            {group.items.map(({ id, label, icon: Icon }) => (
              <button
                type="button"
                key={id}
                className="st-tab"
                aria-current={id === section ? 'page' : undefined}
                onClick={() => setSection(id)}
              >
                <Icon size={17} />
                {label}
              </button>
            ))}
          </div>
        ))}
        <small className="st-nav-foot">Lucid{version ? ' ' + version + ' Beta' : ' Beta'}</small>
      </nav>
      <div className="st-main" ref={main}>
        <div className="st-content" key={section}>
          <header className="st-head">
            <h2>{current.label}</h2>
            <p>{current.blurb}</p>
          </header>
          {section === 'account' && (
            <AccountSection
              me={me}
              state={state}
              refresh={props.refresh}
              onLogout={props.onLogout}
              onEditProfile={props.onEditProfile}
            />
          )}
          {section === 'profile' && <ProfileSection me={me} onEditProfile={props.onEditProfile} />}
          {section === 'privacy' && (
            <>
              <FeatureGuard feature="app.gameActivity" label="Game activity status">
                <GameSettings id={me.id} current={me.game?.name} />
              </FeatureGuard>
              {state.spotifyClientId !== undefined && (
                <FeatureGuard feature="addons.spotify" label="Spotify">
                  <Card title="Spotify">
                    <SpotifyAccount clientId={state.spotifyClientId} />
                  </Card>
                </FeatureGuard>
              )}
              <Card title="End-to-end encryption">
                <EncryptionSettings username={me.username} />
              </Card>
              <PrivacySection state={state} refresh={props.refresh} />
            </>
          )}
          {section === 'appearance' && <AppearancePage {...appearance} />}
          {section === 'voice' && <VoiceSection />}
          {section === 'notifications' && <NotificationsSection state={state} me={me} />}
          {section === 'keybinds' && <KeybindsSection />}
          {section === 'app' && <DesktopSection />}
          {section === 'about' && <AboutSection />}
        </div>
      </div>
      <button
        type="button"
        className="st-close"
        aria-label="Close settings"
        title="Close settings (Esc)"
        onClick={() => close.current()}
      >
        <X />
        <span aria-hidden>Esc</span>
      </button>
    </div>
  )
}

function Card({
  title,
  aside,
  children,
  className,
}: {
  title?: string
  aside?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={className ? 'st-card ' + className : 'st-card'}>
      {(title || aside) && (
        <header className="st-card-head">
          {title && <h3>{title}</h3>}
          {aside}
        </header>
      )}
      {children}
    </section>
  )
}

function Row({ title, detail, children }: { title: ReactNode; detail?: ReactNode; children?: ReactNode }) {
  return (
    <div className="st-row">
      <div className="st-row-text">
        <b>{title}</b>
        {detail && <small>{detail}</small>}
      </div>
      {children}
    </div>
  )
}

function Switch({
  checked,
  onChange,
  disabled,
  label,
  id,
  describedBy,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
  label?: string
  id?: string
  describedBy?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      className="st-switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <i />
    </button>
  )
}

function Toggle({
  title,
  detail,
  checked,
  onChange,
  disabled,
}: {
  title: string
  detail?: string
  checked: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="st-row">
      <div className="st-row-text">
        <label htmlFor={id}>{title}</label>
        {detail && <small id={id + 'detail'}>{detail}</small>}
      </div>
      <Switch
        id={id}
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        describedBy={detail && id + 'detail'}
      />
    </div>
  )
}

function Note({ tone, children }: { tone?: 'error' | 'ok' | 'warn'; children: ReactNode }) {
  return (
    <p className={tone ? 'st-note ' + tone : 'st-note'} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </p>
  )
}

function AccountSection({
  me,
  state,
  refresh,
  onLogout,
  onEditProfile,
}: {
  me: User
  state: State
  refresh: () => Promise<void>
  onLogout: () => void
  onEditProfile: () => void
}) {
  return (
    <>
      <section className="st-card st-identity">
        <Avatar user={me} size={64} />
        <div>
          <b>
            <DisplayName user={me} />
          </b>
          <small>
            @{me.username}
            <RoleBadge role={me.role} compact />
          </small>
        </div>
        <button type="button" className="st-button" onClick={onEditProfile}>
          <Pencil size={15} />
          Edit profile
        </button>
      </section>
      <Card>
        <dl className="st-facts">
          <div>
            <dt>Display name</dt>
            <dd dir="auto">{me.displayName}</dd>
          </div>
          <div>
            <dt>Username</dt>
            <dd>{me.username}</dd>
          </div>
        </dl>
      </Card>
      <SubscriptionCard state={state} refresh={refresh} />
      <PasswordForm username={me.username} />
      <Sessions onLogout={onLogout} />
    </>
  )
}

function PasswordForm({ username }: { username: string }) {
  const empty = { current: '', next: '', confirm: '' }
  const [fields, setFields] = useState(empty)
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string }>()
  const id = useId()
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const problem = !fields.current
      ? 'Enter your current password.'
      : fields.next !== fields.confirm
        ? 'The new passwords do not match.'
        : passwordProblem(username, fields.next)
    if (problem) return setResult({ ok: false, text: problem })
    setBusy(true)
    setResult(undefined)
    try {
      await changePassword(fields.current, fields.next)
      setFields(empty)
      setResult({ ok: true, text: 'Password changed. Your other devices have been signed out.' })
    } catch (error) {
      setResult({ ok: false, text: failure(error, 'change your password') })
    } finally {
      setBusy(false)
    }
  }
  const field = (key: keyof typeof empty, label: string, complete: string) => (
    <label htmlFor={id + key}>
      {label}
      <input
        id={id + key}
        type={show ? 'text' : 'password'}
        autoComplete={complete}
        maxLength={256}
        value={fields[key]}
        disabled={busy}
        onChange={(e) => {
          setFields({ ...fields, [key]: e.target.value })
          if (result) setResult(undefined)
        }}
      />
    </label>
  )
  return (
    <form className="st-card st-form" onSubmit={submit} noValidate aria-labelledby={id + 'title'}>
      <header className="st-card-head">
        <h3 id={id + 'title'}>Change password</h3>
        <button type="button" className="st-link" aria-pressed={show} onClick={() => setShow(!show)}>
          {show ? <EyeOff size={15} /> : <Eye size={15} />}
          {show ? 'Hide passwords' : 'Show passwords'}
        </button>
      </header>
      <p className="st-card-text">
        Other devices are signed out when you change it. This PC stays signed in.
      </p>
      {field('current', 'Current password', 'current-password')}
      <div className="st-pair">
        {field('next', 'New password', 'new-password')}
        {field('confirm', 'Confirm new password', 'new-password')}
      </div>
      <small className="st-hint">Use at least 10 characters. It also opens your chats on a new PC.</small>
      {result && <Note tone={result.ok ? 'ok' : 'error'}>{result.text}</Note>}
      <div className="st-actions">
        <button className="st-button accent" disabled={busy}>
          {busy ? 'Changing…' : 'Change password'}
        </button>
      </div>
    </form>
  )
}

function Sessions({ onLogout }: { onLogout: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cancel = useRef<HTMLButtonElement>(null)
  const start = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (confirming) cancel.current?.focus()
  }, [confirming])
  async function everywhere() {
    setBusy(true)
    setError('')
    try {
      await api('logoutAll')
    } catch (e) {
      setError(failure(e, 'sign out of all devices'))
      setBusy(false)
      return
    }
    // The server already ended this session too, so sign out here without another request.
    window.dispatchEvent(new Event('session-expired'))
  }
  return (
    <Card title="Sessions">
      <Row title="Sign out" detail="Sign out of Lucid on this PC.">
        <button type="button" className="st-button" onClick={onLogout}>
          <LogOut size={15} />
          Sign out
        </button>
      </Row>
      <Row
        title="Sign out of all devices"
        detail="Ends every session, including this one. Use it if you signed in somewhere you no longer trust."
      >
        <button
          type="button"
          ref={start}
          className="st-button danger"
          disabled={confirming}
          onClick={() => {
            setError('')
            setConfirming(true)
          }}
        >
          Sign out everywhere
        </button>
      </Row>
      {confirming && (
        <div className="st-confirm" role="group" aria-label="Confirm signing out everywhere">
          <p>
            Sign out of Lucid on every device, including this PC? You will need your password to sign back in.
          </p>
          <div>
            <button
              type="button"
              ref={cancel}
              className="st-button"
              disabled={busy}
              onClick={() => {
                setConfirming(false)
                requestAnimationFrame(() => start.current?.focus())
              }}
            >
              Cancel
            </button>
            <button type="button" className="st-button danger solid" disabled={busy} onClick={everywhere}>
              {busy ? 'Signing out…' : 'Sign out everywhere'}
            </button>
          </div>
        </div>
      )}
      {error && <Note tone="error">{error}</Note>}
    </Card>
  )
}

function ProfileSection({ me, onEditProfile }: { me: User; onEditProfile: () => void }) {
  const colors = {
    '--pc-accent': lightColor(me.accent || profileThemes[0][1]),
    '--pc-base': me.color || profileThemes[0][2],
  } as CSSProperties
  return (
    <div className="st-profile">
      <article className="st-profile-card" style={colors} aria-label="Profile preview">
        <div className="pc-cover st-profile-cover">
          <ProfileBanner user={me} />
        </div>
        <div className="st-profile-body">
          <div className="st-profile-avatar">
            <Avatar user={me} size={80} />
          </div>
          <b className="st-profile-name">
            <DisplayName user={me} />
          </b>
          {me.role && (
            <div style={{ margin: '4px 0 2px' }}>
              <RoleBadge role={me.role} />
            </div>
          )}
          <small>
            @{me.username}
            {me.pronouns?.trim() ? ' · ' + me.pronouns.trim() : ''}
          </small>
          {me.status?.trim() && (
            <p className="st-profile-status" dir="auto">
              {me.status}
            </p>
          )}
          {me.bio?.trim() && (
            <p className="st-profile-bio" dir="auto">
              {me.bio}
            </p>
          )}
        </div>
      </article>
      <div className="st-profile-side">
        <h3>Make it yours</h3>
        <p>
          Change your picture, banner, colors, frame, name style, profile effect and server entrance sound.
          You can also give each server its own look.
        </p>
        <button type="button" className="st-button accent" onClick={onEditProfile}>
          <Pencil size={15} />
          Edit profile
        </button>
      </div>
    </div>
  )
}

function PrivacySection({ state, refresh }: { state: State; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState<number>()
  const [error, setError] = useState('')
  const blocked = state.blocked
  async function unblock(userId: number) {
    setBusy(userId)
    setError('')
    try {
      await api('block', { userId, block: false })
      await refresh()
    } catch (e) {
      setError(failure(e, 'unblock people'))
    } finally {
      setBusy(undefined)
    }
  }
  if (!blocked)
    return (
      <Card title="Blocked people">
        <Note>
          Your Lucid server does not support blocking yet. Update the server to block and unblock people.
        </Note>
      </Card>
    )
  return (
    <Card title="Blocked people" aside={<span className="st-count">{blocked.length}</span>}>
      <p className="st-card-text">
        While someone is blocked, neither of you can send direct messages, call each other or send friend
        requests. Blocking also removes any friendship between you.
      </p>
      {blocked.length === 0 ? (
        <div className="st-empty">
          <ShieldCheck size={22} />
          You have not blocked anyone.
        </div>
      ) : (
        <ul className="st-people">
          {blocked.map((userId) => {
            const user = state.users.find((u) => u.id === userId)
            return (
              <li key={userId}>
                {user ? (
                  <Avatar user={user} size={36} />
                ) : (
                  <span className="st-ghost" aria-hidden>
                    ?
                  </span>
                )}
                <span>
                  <b dir="auto">{user?.displayName ?? 'Unknown user'}</b>
                  <small>{user ? '@' + user.username : 'User ' + userId}</small>
                </span>
                <button
                  type="button"
                  className="st-button"
                  disabled={busy !== undefined}
                  aria-label={'Unblock ' + (user?.displayName ?? 'user ' + userId)}
                  onClick={() => unblock(userId)}
                >
                  {busy === userId ? 'Unblocking…' : 'Unblock'}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {error && <Note tone="error">{error}</Note>}
    </Card>
  )
}

function VoiceSection() {
  // Read the saved values when the section opens. The form follows later saves itself.
  const [values] = useState(getPreferences)
  return (
    <div className="st-voice">
      <VoiceSettingsForm
        embedded
        values={values}
        apply={async (prefs) => savePreferences(prefs)}
        close={() => {}}
      />
    </div>
  )
}

function NotificationsSection({ state, me }: { state: State; me: User }) {
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const [error, setError] = useState('')
  const silent = localStorage.silent === 'true'
  const [preview, selectPreview] = useState<Cue>('join')
  const cancel = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => cancel.current?.(), [])
  useEffect(() => subscribeSoundSettings(rerender), [])
  useEffect(() => subscribeNotificationPrefs(rerender), [])
  const notifyPrefs = getNotificationPrefs()
  const volume = soundVolume()
  const key = (channelId: number) => 'silent:' + me.id + ':' + channelId
  const muted = (channelId: number) => localStorage.getItem(key(channelId)) === 'true'
  function write(change: () => void) {
    try {
      change()
      window.dispatchEvent(new Event('lucid-alerts'))
      setError('')
    } catch {
      setError('Lucid could not save this setting. Try again.')
    }
    rerender()
  }
  const mute = (ids: number[], value: boolean) =>
    write(() => ids.forEach((id) => localStorage.setItem(key(id), String(value))))
  const lists = state.servers
    .map((server) => ({
      key: 's' + server.id,
      title: server.name,
      dm: false,
      channels: server.channels.filter((c) => c.type === 'text').map((c) => ({ id: c.id, name: c.name })),
    }))
    .filter((list) => list.channels.length)
  if (state.dms.length)
    lists.push({
      key: 'dms',
      title: 'Direct messages',
      dm: true,
      channels: state.dms.map((d) => ({
        id: d.channelId,
        name: state.users.find((u) => u.id === d.userId)?.displayName ?? 'Direct message',
      })),
    })
  return (
    <>
      <Card title="Sounds" className="st-sounds">
        <Row
          title="Sound volume"
          detail="Plays through your selected speakers. Set to zero to mute all cues."
        >
          <div className="st-sound-controls">
            <input
              aria-label="Sound volume"
              type="range"
              min="0"
              max="100"
              value={volume}
              onChange={(e) => write(() => setSoundVolume(Number(e.target.value)))}
            />
            <output>{volume}%</output>
          </div>
        </Row>
        <Row title="Preview a sound" detail="Only you can hear this.">
          <div className="st-sound-controls">
            <select
              aria-label="Choose sound"
              value={preview}
              onChange={(e) => selectPreview(e.target.value as Cue)}
            >
              {Object.entries(cueNames).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="st-button"
              disabled={!volume}
              onClick={() => {
                cancel.current?.()
                cancel.current = playCue(preview, 'preview')
              }}
            >
              <Play size={14} fill="currentColor" aria-hidden /> Preview
            </button>
          </div>
        </Row>
      </Card>
      <Card title="Notification cards">
        <Toggle
          title="Desktop pop-up alerts"
          detail="Show Lucid's desktop notification cards in the bottom-right corner for calls, voice invites, mentions and messages."
          checked={notifyPrefs.desktopPopups}
          onChange={(desktopPopups) => saveNotificationPrefs({ desktopPopups })}
        />
        <Toggle
          title="Mentions and direct messages only"
          detail="Skip notification cards for regular server messages unless someone @mentions or replies to you."
          checked={notifyPrefs.mentionsOnly}
          onChange={(mentionsOnly) => saveNotificationPrefs({ mentionsOnly })}
        />
        <Toggle
          title="Show message previews"
          detail="Display a short snippet of incoming messages and mentions inside notification cards."
          checked={notifyPrefs.showPreview}
          onChange={(showPreview) => saveNotificationPrefs({ showPreview })}
        />
        <Row
          title="Preview notification"
          detail="Show a sample Lucid notification card in the bottom-right corner."
        >
          <button
            type="button"
            className="st-button"
            onClick={() => window.dispatchEvent(new CustomEvent('lucid-test-notification'))}
          >
            <Bell size={14} aria-hidden /> Test card
          </button>
        </Row>
      </Card>
      <Card>
        <Toggle
          title="Mute desktop notifications"
          detail="Silences message, incoming call, friend request and new member alerts. In-call controls still play sounds."
          checked={silent}
          onChange={(value) => write(() => (localStorage.silent = String(value)))}
        />
      </Card>
      {error && <Note tone="error">{error}</Note>}
      {silent && lists.length > 0 && (
        <Note>All desktop alerts are muted. Your channel choices below apply again when you unmute.</Note>
      )}
      {lists.length === 0 && (
        <div className="st-empty">
          <Bell size={22} />
          Join a server or start a direct message to choose alerts per channel.
        </div>
      )}
      <div className={silent ? 'st-channel-lists dimmed' : 'st-channel-lists'}>
        {lists.map((list) => {
          const ids = list.channels.map((c) => c.id)
          const all = ids.every(muted)
          const count = ids.filter(muted).length
          return (
            <Card
              key={list.key}
              className="st-channels"
              title={list.title}
              aside={
                <span className="st-card-tools">
                  {count > 0 && <span className="st-count">{count} muted</span>}
                  <button type="button" className="st-link" onClick={() => mute(ids, !all)}>
                    {all ? 'Unmute all' : 'Mute all'}
                  </button>
                </span>
              }
            >
              <ul>
                {list.channels.map((channel) => (
                  <ChannelRow
                    key={channel.id}
                    name={channel.name}
                    dm={list.dm}
                    muted={muted(channel.id)}
                    onChange={(value) => mute([channel.id], value)}
                  />
                ))}
              </ul>
            </Card>
          )
        })}
      </div>
    </>
  )
}

function ChannelRow({
  name,
  dm,
  muted,
  onChange,
}: {
  name: string
  dm: boolean
  muted: boolean
  onChange: (muted: boolean) => void
}) {
  const id = useId()
  const Icon = dm ? AtSign : Hash
  return (
    <li className={muted ? 'muted' : undefined}>
      <label htmlFor={id}>
        <Icon size={16} />
        <span dir="auto">{name}</span>
        {muted && <BellOff size={14} aria-label="Muted" />}
      </label>
      <Switch id={id} checked={muted} onChange={onChange} label={'Mute ' + (dm ? name : '#' + name)} />
    </li>
  )
}

const typingKeys =
  /^(Key[A-Z]|Digit\d|Space|Enter|Tab|Backspace|Backquote|Minus|Equal|Bracket\w+|Backslash|Semicolon|Quote|Comma|Period|Slash|IntlBackslash)$/

function KeybindsSection() {
  const [prefs, setPrefs] = useState(getPreferences)
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState('')
  const recorder = useRef<HTMLButtonElement>(null)
  useEffect(() => subscribePreferences((next) => setPrefs(next)), [])
  function save(changes: Partial<Preferences>) {
    try {
      savePreferences({ ...getPreferences(), ...changes })
      setError('')
    } catch {
      setError('Lucid could not save this setting. Try again.')
    }
  }
  useEffect(() => {
    if (!recording) return
    function capture(e: KeyboardEvent) {
      // Swallow the key so it does not reach the call, chat or other shortcuts.
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.repeat) return
      if (e.key === 'Escape' || e.code === 'Escape') return setRecording(false)
      if (!e.code || e.code === 'Unidentified') return
      save({ pushToTalkKey: e.code })
      setRecording(false)
    }
    function away(e: PointerEvent) {
      if (!recorder.current?.contains(e.target as Node)) setRecording(false)
    }
    const stop = () => setRecording(false)
    window.addEventListener('keydown', capture, true)
    window.addEventListener('keyup', swallow, true)
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('keydown', capture, true)
      window.removeEventListener('keyup', swallow, true)
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('blur', stop)
    }
  }, [recording])
  const key = prefs.pushToTalkKey || defaults.pushToTalkKey
  return (
    <>
      <Card>
        <Toggle
          title="Push to talk"
          detail="Your microphone stays muted in calls until you hold the push-to-talk key. Works while Lucid has focus."
          checked={prefs.pushToTalk}
          onChange={(value) => save({ pushToTalk: value })}
        />
        <Row
          title="Push-to-talk key"
          detail={
            recording
              ? 'Press the key you want to use. Press Esc to cancel.'
              : prefs.pushToTalk
                ? 'Hold ' + keyName(key) + ' to speak.'
                : 'Turn on push to talk to use this key.'
          }
        >
          <div className="st-keybind">
            <button
              type="button"
              ref={recorder}
              className={recording ? 'st-key recording' : 'st-key'}
              aria-label={
                recording
                  ? 'Recording a new key. Press Esc to cancel.'
                  : 'Change push-to-talk key, ' + keyName(key)
              }
              onClick={() => setRecording(!recording)}
            >
              <kbd>{recording ? 'Press a key…' : keyName(key)}</kbd>
              {!recording && <Pencil size={13} />}
            </button>
            {key !== defaults.pushToTalkKey && !recording && (
              <button
                type="button"
                className="st-icon-button"
                title={'Reset to ' + keyName(defaults.pushToTalkKey)}
                aria-label={'Reset push-to-talk key to ' + keyName(defaults.pushToTalkKey)}
                onClick={() => save({ pushToTalkKey: defaults.pushToTalkKey })}
              >
                <RotateCcw size={15} />
              </button>
            )}
          </div>
        </Row>
        {typingKeys.test(key) && !recording && (
          <Note>{keyName(key)} also types text. Holding it in a text box types while you talk.</Note>
        )}
        <span className="st-live" aria-live="polite">
          {recording ? 'Press the key you want to use for push to talk.' : ''}
        </span>
      </Card>
      {error && <Note tone="error">{error}</Note>}
    </>
  )
}

function swallow(e: KeyboardEvent) {
  e.preventDefault()
  e.stopImmediatePropagation()
}

type Desktop = { state: 'loading' } | { state: 'ready'; settings: AppSettings } | { state: 'missing' }

function DesktopSection() {
  const [desktop, setDesktop] = useState<Desktop>({ state: 'loading' })
  const [busy, setBusy] = useState<keyof AppSettings>()
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    const bridge = window.drift
    if (typeof bridge.appSettings !== 'function' || typeof bridge.setAppSettings !== 'function') {
      setDesktop({ state: 'missing' })
      return
    }
    bridge.appSettings().then(
      (settings) => live && setDesktop({ state: 'ready', settings }),
      () => live && setDesktop({ state: 'missing' }),
    )
    return () => {
      live = false
    }
  }, [])
  async function change(key: keyof AppSettings, value: boolean) {
    setBusy(key)
    setError('')
    try {
      const settings = await window.drift.setAppSettings({ [key]: value })
      setDesktop({ state: 'ready', settings })
      window.dispatchEvent(new CustomEvent('drift-app-settings', { detail: settings }))
    } catch {
      setError('Could not update the desktop settings. Try again.')
    } finally {
      setBusy(undefined)
    }
  }
  const settings = desktop.state === 'ready' ? desktop.settings : undefined
  const off = !settings || busy !== undefined
  const rows: [keyof AppSettings, string, string][] = [
    [
      'closeToTray',
      'Close to tray',
      'Closing the window keeps Lucid running in the system tray, so calls and streams continue. Turn it off to quit when you close the window.',
    ],
    ['openAtLogin', 'Open at login', 'Start Lucid when you sign in to ' + platformName + '.'],
    [
      'startHidden',
      'Start hidden in tray',
      'When Lucid opens at login, it waits in the tray instead of showing the window. Needs Open at login.',
    ],
  ]
  return (
    <>
      {desktop.state === 'missing' && (
        <Note>
          This copy of Lucid cannot change desktop options. Install the latest update from About, then try
          again.
        </Note>
      )}
      <Card>
        {rows.map(([key, title, detail]) => (
          <Toggle
            key={key}
            title={title}
            detail={detail}
            checked={!!settings?.[key]}
            disabled={off || (key === 'startHidden' && !settings?.openAtLogin)}
            onChange={(value) => change(key, value)}
          />
        ))}
      </Card>
      {error && <Note tone="error">{error}</Note>}
    </>
  )
}

const patchKindLabels: Record<PatchChangeKind, string> = {
  new: 'New',
  improved: 'Improved',
  fixed: 'Fixed',
}

const diagTriggerLabels: Record<string, string> = {
  manual: 'Manual',
  'auto-call-end': 'Call ended',
  'auto-stream-issue': 'Stream issue',
  'auto-audio-issue': 'Audio issue',
  'auto-error': 'Runtime error',
}

type DiagFeedback = { tone: 'ok' | 'warn' | 'error'; text: string }

function formatDiagUploadError(raw: string): DiagFeedback {
  const clean = raw.trim()
  if (/unknown (action|route)|upgrade the lucid server core/i.test(clean)) {
    return {
      tone: 'warn',
      text: 'Saved locally — upgrade the Lucid core via Lucid Admin 1.0.6 to send reports to the server, or use Copy JSON now.',
    }
  }
  if (/^saved locally/i.test(clean)) {
    return { tone: 'warn', text: clean }
  }
  return {
    tone: 'error',
    text: `Saved locally — could not upload to the server (${clean || 'network error'}). You can still use Copy JSON now.`,
  }
}

// The owner keeps this card out of sight since 1.0.58. Reports still go out on their own.
const SHOW_DIAGNOSTICS: boolean = false

function DiagnosticsCard() {
  const diagState = useFeature('app.diagnostics')
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const [feedback, setFeedback] = useState<DiagFeedback | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => subscribeDiagnostics(rerender), [])
  if (diagState === 'hidden') return null
  const blocked = diagState !== 'enabled'
  const { autoEnabled, uploading, live, history } = diagnostics.getState()
  const latest = history[0]
  const hasLive = live.samples.length > 0 || live.findings.length > 0
  const displayFindings = live.findings.length ? live.findings : (latest?.findings ?? [])
  const displaySeverity = hasLive ? live.severity : (latest?.severity ?? live.severity)
  const displayAttribution = hasLive ? live.attribution : (latest?.attribution ?? live.attribution)
  const displaySummary = hasLive ? live.summary : (latest?.summary ?? live.summary)
  const gpuInfo = (live.env?.gpu ?? undefined) as
    { vendor?: string; model?: string; videoEncode?: string } | undefined
  const categoryLabel = (cat?: string) =>
    cat === 'network' ? 'Network / ISP' : cat === 'hardware' ? 'Hardware' : 'App'
  const attributionLabel =
    displayAttribution === 'network'
      ? 'Network / ISP'
      : displayAttribution === 'hardware'
        ? 'Hardware'
        : displayAttribution === 'app'
          ? 'App issue'
          : displayAttribution === 'mixed'
            ? 'Mixed'
            : null
  const activeNotice: DiagFeedback | null =
    feedback ??
    (latest && !latest.uploaded && latest.uploadError ? formatDiagUploadError(latest.uploadError) : null)

  async function sendNow() {
    if (blocked || uploading) return
    setFeedback(null)
    try {
      const res = await diagnostics.submit('manual', { allowServer: true })
      if (res.uploaded && res.id) {
        setFeedback({
          tone: 'ok',
          text: `Diagnostic report #${res.id} sent to the server (${res.severity}).`,
        })
      } else if (res.uploadError) {
        setFeedback(formatDiagUploadError(res.uploadError))
      } else {
        setFeedback({ tone: 'warn', text: 'Saved locally — use Copy JSON to share this diagnostic report.' })
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e || 'Request failed.')
      setFeedback(formatDiagUploadError(msg))
    }
  }

  async function copyJson() {
    if (blocked) return
    const payload = hasLive ? live : (latest?.report ?? live)
    try {
      await window.drift.copy(JSON.stringify(payload, null, 2))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setFeedback({ tone: 'error', text: 'Could not copy diagnostic JSON.' })
    }
  }

  return (
    <Card
      title="Lucid Diagnostic"
      className="st-diag-card"
      aside={
        <div className="st-diag-pills">
          {attributionLabel && (
            <span className={'st-diag-cat ' + displayAttribution}>{attributionLabel}</span>
          )}
          <span className={'st-diag-pill ' + displaySeverity}>
            <Activity size={12} aria-hidden />
            {displaySeverity === 'critical'
              ? 'Issue detected'
              : displaySeverity === 'warning'
                ? 'Warning'
                : 'Healthy'}
          </span>
        </div>
      }
    >
      <p className="st-card-text">
        Monitors startup health, freezes, crashes, call transport, Smart Voice Upload, GPU encoder/decoder and
        screen-share telemetry — clearly separating Lucid app bugs from ISP/network limits and hardware
        constraints, without capturing chats or screen contents.
      </p>
      {gpuInfo?.vendor && (
        <p className="st-diag-gpu">
          GPU: {gpuInfo.model || gpuInfo.vendor}
          {gpuInfo.videoEncode ? ` · Video encode: ${gpuInfo.videoEncode}` : ''}
        </p>
      )}
      {blocked && <FeatureNotice state={diagState} label="Lucid Diagnostic" />}
      <Toggle
        title="Automatically send issue reports"
        detail="Uploads a compact technical report to the Lucid server whenever Lucid hits a startup stall, freeze, crash, low stream FPS or repeated voice adaptation."
        checked={!blocked && autoEnabled}
        disabled={blocked}
        onChange={(v) => saveAutoDiagnostics(v)}
      />
      <Row title="Current session analysis" detail={displaySummary}>
        <div className="st-diag-actions">
          <button
            type="button"
            className="st-button accent"
            disabled={blocked || uploading}
            onClick={() => void sendNow()}
          >
            <Send size={14} aria-hidden />
            {uploading ? 'Sending…' : 'Send report'}
          </button>
          <button type="button" className="st-button" disabled={blocked} onClick={() => void copyJson()}>
            {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
            {copied ? 'Copied' : 'Copy JSON'}
          </button>
          <FeatureBadge state={diagState} compact />
        </div>
      </Row>
      {displayFindings.length > 0 && (
        <ul className="st-diag-findings" aria-label="Lucid Diagnostic findings">
          {displayFindings.map((f, i) => (
            <li key={f.code + i} className={'st-diag-item ' + f.severity}>
              <div className="st-diag-item-head">
                <strong>{f.title}</strong>
                {f.category && (
                  <span className={'st-diag-cat ' + f.category}>{categoryLabel(f.category)}</span>
                )}
              </div>
              <span>{f.detail}</span>
            </li>
          ))}
        </ul>
      )}
      {activeNotice && <Note tone={activeNotice.tone}>{activeNotice.text}</Note>}
      {latest && (
        <div className="st-diag-meta">
          <div className="st-diag-meta-head">
            <span>
              Last report ·{' '}
              {new Date(latest.capturedAt).toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
            <span>
              {latest.uploaded && latest.id ? `Uploaded (#${latest.id})` : 'Saved locally'} ·{' '}
              {diagTriggerLabels[latest.trigger] ?? latest.trigger}
            </span>
          </div>
          {latest.summary && <div className="st-diag-meta-summary">{latest.summary}</div>}
        </div>
      )}
    </Card>
  )
}

type DisplayPatchNote = {
  key: string
  version: string
  versionBadge: string
  date: string
  title: string
  changes: readonly PatchChange[]
  isPortal?: boolean
  isNew?: boolean
}

function normalizePortalPatchNote(item: PortalItem): DisplayPatchNote {
  const cfg = item.config || {}
  const rawVer = typeof cfg.version === 'string' && cfg.version.trim() ? cfg.version.trim() : ''
  const versionBadge = rawVer
    ? /^\d/.test(rawVer)
      ? 'v' + rawVer
      : rawVer
    : item.group && item.group !== 'Portal'
      ? item.group
      : 'Live'
  const date =
    typeof cfg.date === 'string' && cfg.date.trim()
      ? cfg.date.trim()
      : item.createdAt
        ? new Date(item.createdAt).toISOString().slice(0, 10)
        : ''
  const title = item.label || (typeof cfg.title === 'string' && cfg.title.trim()) || 'Live update'
  const changes: PatchChange[] = []
  const validKind = (k: unknown): PatchChangeKind =>
    k === 'improved' || k === 'fixed' || k === 'new' ? k : 'new'

  if (Array.isArray(cfg.changes)) {
    for (const c of cfg.changes) {
      if (typeof c === 'string' && c.trim()) changes.push({ kind: 'new', text: c.trim() })
      else if (c && typeof c === 'object' && typeof c.text === 'string' && c.text.trim()) {
        changes.push({ kind: validKind(c.kind), text: c.text.trim() })
      }
    }
  } else if (Array.isArray(cfg.items) || Array.isArray(cfg.bullets)) {
    const arr = (Array.isArray(cfg.items) ? cfg.items : cfg.bullets) as unknown[]
    for (const c of arr) {
      if (typeof c === 'string' && c.trim()) changes.push({ kind: 'new', text: c.trim() })
    }
  } else {
    const rawBody =
      typeof cfg.body === 'string'
        ? cfg.body
        : typeof cfg.summary === 'string'
          ? cfg.summary
          : typeof cfg.text === 'string'
            ? cfg.text
            : ''
    for (const line of rawBody.split(/\r?\n/)) {
      const cleaned = line.replace(/^[-*•]\s*/, '').trim()
      if (cleaned) changes.push({ kind: 'new', text: cleaned })
    }
  }
  if (!changes.length) changes.push({ kind: 'new', text: title })

  return {
    key: 'portal:' + item.id,
    version: rawVer,
    versionBadge,
    date,
    title,
    changes,
    isPortal: true,
    isNew: isPortalItemNew(item),
  }
}

function AboutSection() {
  const { version, available, message, checking, progress } = useUpdates()
  const portal = usePortal()
  const inCall = useInCall()
  const [confirming, setConfirming] = useState(false)
  const [showAllNotes, setShowAllNotes] = useState(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const downloading = progress >= 0
  useEffect(() => {
    if (confirming) cancel.current?.focus()
  }, [confirming])
  useEffect(() => {
    if (!available || downloading) setConfirming(false)
  }, [available, downloading])
  const failed = message && message !== 'Up to date' && message !== 'Checking…'
  const allNotes: DisplayPatchNote[] = [
    ...(portal?.patchNotes ?? []).map(normalizePortalPatchNote),
    ...PATCH_NOTES.map((note) => ({
      key: note.version,
      version: note.version,
      versionBadge: 'v' + note.version,
      date: note.date,
      title: note.title,
      changes: note.changes,
    })),
  ]
  const visibleNotes = showAllNotes ? allNotes : allNotes.slice(0, 4)
  const hiddenCount = allNotes.length - visibleNotes.length
  return (
    <>
      <section className="st-card st-about">
        <span className="st-mark" aria-hidden>
          <Clearwave size={56} />
        </span>
        <div>
          <b className="st-about-title">
            Lucid <span className="beta-badge">Beta</span>
          </b>
          <small>
            {version ? 'Version ' + version + ' Beta' : 'Beta'} · {platformName + ' x64'}
          </small>
        </div>
      </section>
      <Card title="Updates">
        {available ? (
          <Row
            title={'Lucid ' + available.version + ' is ready'}
            detail={megabytes(available.size) + ' download. Installing restarts Lucid.'}
          >
            <button
              type="button"
              className="st-button accent"
              disabled={downloading || confirming}
              onClick={() => (installEndsCall() ? setConfirming(true) : void installUpdate())}
            >
              <Download size={15} />
              {downloading ? 'Installing… ' + progress + '%' : 'Install and restart'}
            </button>
          </Row>
        ) : (
          <Row
            title={
              checking
                ? 'Checking for updates…'
                : message === 'Up to date'
                  ? 'Lucid is up to date'
                  : 'Get the latest version'
            }
            detail={
              linux
                ? 'Lucid verifies Linux packages before installation. Debian may ask for authorization.'
                : 'Lucid looks for signed updates each time it starts.'
            }
          >
            <button type="button" className="st-button" disabled={checking} onClick={() => checkForUpdates()}>
              <RefreshCw size={15} className={checking ? 'st-spin' : undefined} />
              Check for updates
            </button>
          </Row>
        )}
        {downloading && (
          <div
            className="st-progress"
            role="progressbar"
            aria-label="Update download"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
          >
            <i style={{ transform: 'scaleX(' + Math.min(100, progress) / 100 + ')' }} />
          </div>
        )}
        {confirming && available && (
          <div className="st-confirm" role="group" aria-label="Confirm update">
            <p>
              {inCall
                ? 'You are in a call. Installing restarts Lucid, which ends the call.'
                : 'Installing restarts Lucid.'}
            </p>
            <div>
              <button type="button" ref={cancel} className="st-button" onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="st-button accent"
                onClick={() => {
                  setConfirming(false)
                  void installUpdate()
                }}
              >
                {inCall ? 'End call and install' : 'Install and restart'}
              </button>
            </div>
          </div>
        )}
        {failed && <Note tone="error">{message}</Note>}
      </Card>
      {SHOW_DIAGNOSTICS && <DiagnosticsCard />}
      <Card
        title="Patch notes"
        className="st-patch-card"
        aside={
          <span className="st-count">
            Latest: {allNotes[0]?.versionBadge ?? 'v' + PATCH_NOTES[0].version}
          </span>
        }
      >
        <p className="st-card-text">Highlights from the latest Lucid updates.</p>
        <div className="st-patch-list" role="region" aria-label="Patch notes">
          {visibleNotes.map((note, idx) => {
            const isCurrent = !!version && !!note.version && version === note.version
            return (
              <details key={note.key} className="st-patch-item" open={idx < 2}>
                <summary>
                  <span className="st-patch-ver">{note.versionBadge}</span>
                  {note.isNew && <span className="portal-new-badge">NEW</span>}
                  {isCurrent ? (
                    <span className="st-patch-pill current">Current</span>
                  ) : idx === 0 && !note.isNew ? (
                    <span className="st-patch-pill latest">Latest</span>
                  ) : null}
                  <strong className="st-patch-title">{note.title}</strong>
                  {note.date && (
                    <time className="st-patch-date" dateTime={note.date}>
                      {note.date}
                    </time>
                  )}
                  <ChevronDown size={15} className="st-patch-chevron" aria-hidden />
                </summary>
                <ul className="st-patch-changes">
                  {note.changes.map((item, i) => (
                    <li key={i}>
                      <span className={'st-patch-tag ' + item.kind}>{patchKindLabels[item.kind]}</span>
                      <span>{item.text}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )
          })}
        </div>
        {allNotes.length > 4 && (
          <div className="st-patch-more">
            <button type="button" className="st-link" onClick={() => setShowAllNotes((v) => !v)}>
              {showAllNotes ? 'Show fewer updates' : `Show ${hiddenCount} earlier updates`}
            </button>
          </div>
        )}
      </Card>
      <Card>
        <Row
          title="Release notes"
          detail="See what changed in each version and download full installers on GitHub."
        >
          <button type="button" className="st-button" onClick={() => void window.drift.open(releases)}>
            <ExternalLink size={15} />
            Open releases
          </button>
        </Row>
      </Card>
    </>
  )
}

function GameSettings({ id, current }: { id: number; current?: string }) {
  const [cfg, configure] = useState(() => gameConfig(id))
  const [history, load] = useState(() => gameHistory(id))
  const [name, rename] = useState('')
  const [exe, pick] = useState('')
  const [error, warn] = useState('')
  useEffect(() => {
    const sample = (e: Event) => {
      load(gameHistory(id))
      warn(
        (e as CustomEvent).detail === null ? 'Game detection unavailable. Try switching it off and on.' : '',
      )
    }
    window.addEventListener('game-sample', sample)
    return () => window.removeEventListener('game-sample', sample)
  }, [id])
  function save(next: typeof cfg) {
    try {
      saveGameConfig(id, next)
      configure(next)
      warn('')
    } catch {
      warn('Unable to save activity settings.')
    }
  }
  return (
    <Card title="Game activity">
      <Row
        title="Show what I’m playing"
        detail="Share the current title, session duration and total playtime with friends and members of shared servers. Turning this off stops detection, logging and sharing on this PC."
      >
        <Switch
          label="Show what I’m playing"
          checked={cfg.enabled}
          onChange={(enabled) => save({ ...cfg, enabled })}
        />
      </Row>
      {cfg.enabled && (
        <>
          <Row
            title={current || 'No game detected'}
            detail={
              linux
                ? 'Steam and recognized native games. For other games, select their executable.'
                : 'Steam, Epic, GOG, Xbox and recognized standalone games. For other games, select their executable.'
            }
          >
            <button
              className="st-button"
              type="button"
              onClick={async () => {
                const file = await window.drift.chooseGame()
                if (file) {
                  pick(file)
                  rename(file.replace(/\.exe$/i, ''))
                }
              }}
            >
              Add game
            </button>
          </Row>
          {exe && (
            <Row title={exe}>
              <input
                aria-label="Game name"
                maxLength={100}
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
              <button
                type="button"
                className="st-button"
                disabled={!name.trim()}
                onClick={() => {
                  save({ ...cfg, custom: { ...cfg.custom, [exe]: name.trim() } })
                  pick('')
                }}
              >
                Save
              </button>
            </Row>
          )}
          {Object.entries(cfg.custom).map(([file, label]) => (
            <Row key={file} title={label} detail={file}>
              <button
                className="st-button"
                type="button"
                onClick={() => {
                  const custom = { ...cfg.custom }
                  delete custom[file]
                  save({ ...cfg, custom })
                }}
              >
                Remove
              </button>
            </Row>
          ))}
        </>
      )}
      {error && <Note tone="error">{error}</Note>}
      <details className="game-history">
        <summary>Play history on this PC · {history.length}</summary>
        <Note>Time is counted while Lucid and the game are open. Your full history stays on this PC.</Note>
        {history.map((item) => (
          <Row key={item.name} title={item.name} detail={new Date(item.last).toLocaleString()}>
            {playtime(item.seconds)}
          </Row>
        ))}
      </details>
    </Card>
  )
}
