// The web build installs its browser bridge here, before any module reads window.drift.
import { isWeb } from './webBridge'
import { Clearwave } from './Clearwave'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import { Component, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Route,
  Minus,
  Square,
  X,
  ArrowRight,
  Download,
  RefreshCw,
  Eye,
  EyeOff,
  LockKeyhole,
  Share,
  Smartphone,
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
// Rubik covers Persian and Arabic text. Latin text stays in Inter.
import '@fontsource-variable/rubik/index.css'
import './app.css'
import './settings.css'
import './pwaMobile.css'
import './cosmetics/portal.css'
import {
  dismissInstallBanner,
  getBrowserPwaState,
  isInstallBannerDismissed,
  subscribeInstallPrompt,
  triggerNativeInstall,
} from './pwaInstall'
import { applyTextScale } from './scale'
import { api, setToken } from './api'
import { clearAttachments } from './attachments'
import { diagnostics } from './diagnostics'
import {
  checkForUpdates,
  installEndsCall,
  installUpdate,
  megabytes,
  setAppVersion,
  useInCall,
  useUpdates,
  watchUpdateProgress,
} from './updates'
import Workspace from './Workspace'
import { Launch, useLaunchReady } from './Launch'
import { refreshPortal } from './portal'
const bridge = window.drift
const isWebPlatform = isWeb || bridge?.platform === 'web'
diagnostics.setUploader((report) => api('diagReport', report))

const seenIncidentIds = new Set<string>()
function ingestIncident(raw: StartupIncident) {
  if (!raw || typeof raw !== 'object' || typeof raw.kind !== 'string') return
  const key = raw.id || `${raw.kind}:${raw.at ?? ''}:${raw.stage ?? ''}:${raw.reason ?? ''}`
  if (seenIncidentIds.has(key)) return
  seenIncidentIds.add(key)
  diagnostics.recordIncident(raw)
  window.dispatchEvent(new Event('lucid-diag-incident'))
}
if (!bridge?.waitForScreen) {
  window.addEventListener('error', (event) => {
    const message = event.error instanceof Error ? event.error.message : event.message || 'Uncaught error'
    if (/ResizeObserver loop/i.test(String(message))) return
    const incident: StartupIncident = {
      id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind: 'render_error',
      reason: 'Uncaught error',
      message: String(message).slice(0, 240),
      at: Date.now(),
    }
    bridge?.reportIncident?.(incident)
    ingestIncident(incident)
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    const message = reason instanceof Error ? reason.message : String(reason || 'Unhandled promise rejection')
    const incident: StartupIncident = {
      id: `rej-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind: 'render_error',
      reason: 'Unhandled promise rejection',
      message: message.slice(0, 240),
      at: Date.now(),
    }
    bridge?.reportIncident?.(incident)
    ingestIncident(incident)
  })
}
function Art() {
  return (
    <section className="art">
      <div className="wordmark">
        <Clearwave size={42} />
        lucid
        <span className="beta-badge">Beta</span>
      </div>
      <div className="headline">
        Your people.
        <br />
        <em>One call away.</em>
      </div>
      <svg className="ribbon" viewBox="0 0 640 440" preserveAspectRatio="none" aria-hidden>
        {Array.from({ length: 104 }, (_, n) => {
          const t = n / 103
          return (
            <path
              key={n}
              fill="none"
              stroke={n < 78 ? 'var(--green)' : 'color-mix(in srgb, var(--green), white 50%)'}
              opacity={0.32 + t * 0.61}
              strokeWidth={1.2}
              d={`M-12 ${240 + t * 170} C 112 ${260 - t * 298}, 149 ${65 + t * 446}, 318 ${155 + t * 151} S 496 ${92 - t * 215}, 670 ${220 + t * 138}`}
            />
          )
        })}
      </svg>
      <div className="art-bottom">
        <span /> Voice &nbsp; / &nbsp; Video &nbsp; / &nbsp; Live streams
      </div>
    </section>
  )
}
// The saved sign-in is encrypted with a key from the desktop keyring, and that keyring is still locked.
function KeyringLocked({ skip }: { skip: () => void }) {
  return (
    <main className="auth">
      <Art />
      <section className="access">
        <div className="keyring">
          <LockKeyhole size={28} aria-hidden />
          <h1>Unlock your keyring</h1>
          <p role="status">
            Your system keyring is locked, and it holds your Lucid sign-in. Enter your keyring password in the
            system prompt and Lucid opens by itself.
          </p>
          <button type="button" className="primary" onClick={skip}>
            Sign in with password
            <ArrowRight size={18} />
          </button>
        </div>
      </section>
    </main>
  )
}
function Auth({
  invite,
  returning,
  login,
}: {
  invite: string
  returning: boolean
  login: (token: string) => Promise<void>
}) {
  const [newUser, mode] = useState(!returning),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [show, toggle] = useState(false)
  return (
    <main className="auth">
      <Art />
      <section className="access">
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy) return
            const fields = Object.fromEntries(new FormData(e.currentTarget))
            setError('')
            setBusy(true)
            try {
              await login((await api(newUser ? 'register' : 'login', fields)).token)
            } catch (e) {
              setError((e as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          <h1>{newUser ? 'Create your account' : 'Welcome back'}</h1>
          <p>
            {newUser
              ? invite
                ? 'Set up your profile to start your first server.'
                : 'Open beta — create a free account to start talking and streaming.'
              : 'Sign in to pick up where you left off.'}
          </p>
          <label>
            Username
            <input
              name="username"
              placeholder={newUser ? 'Choose a username' : 'Your username'}
              autoComplete="username"
              minLength={2}
              maxLength={32}
              required
            />
          </label>
          <label>
            Password
            <div className="pass">
              <input
                name="password"
                type={show ? 'text' : 'password'}
                placeholder={newUser ? 'At least 8 characters' : 'Your password'}
                autoComplete={newUser ? 'new-password' : 'current-password'}
                minLength={8}
                required
              />
              <button
                type="button"
                className="tool"
                aria-label="Show or hide password"
                onClick={() => toggle(!show)}
              >
                {show ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </label>
          {newUser && invite && <input type="hidden" name="invite" value={invite} />}
          {error && <p role="alert">{error}</p>}
          <button disabled={busy} className="primary">
            {busy ? 'Connecting…' : newUser ? 'Create account' : 'Sign in'}
            <ArrowRight size={18} />
          </button>
          <div className="swap">
            {newUser ? 'Already have an account?' : 'New to Lucid?'}{' '}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                mode(!newUser)
                setError('')
              }}
            >
              {newUser ? 'Sign in' : 'Create account'}
            </button>
          </div>
        </form>
      </section>
    </main>
  )
}
// The title bar update button. During a call it asks first, because installing restarts Lucid.
function TitleUpdate() {
  const { version, available, message, checking, progress } = useUpdates()
  const inCall = useInCall()
  const [confirming, setConfirming] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!confirming) return
    box.current?.querySelector<HTMLButtonElement>('button')?.focus()
    function away(e: PointerEvent) {
      const target = e.target as Node
      if (!box.current?.contains(target) && !button.current?.contains(target)) setConfirming(false)
    }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [confirming])
  useEffect(() => {
    if (!available || progress >= 0) setConfirming(false)
  }, [available, progress])
  function cancel() {
    setConfirming(false)
    button.current?.focus()
  }
  if (!available)
    return (
      <button
        className="version"
        title="Check for updates"
        disabled={checking}
        onClick={() => checkForUpdates()}
      >
        <RefreshCw size={12} />
        {message || 'v' + version + ' Beta'}
      </button>
    )
  return (
    <>
      <button
        ref={button}
        className="update"
        disabled={progress >= 0}
        aria-expanded={confirming || undefined}
        onClick={() => {
          if (confirming) return setConfirming(false)
          if (installEndsCall()) setConfirming(true)
          else void installUpdate()
        }}
      >
        <Download size={14} />
        {progress >= 0
          ? progress + '%'
          : isWebPlatform
            ? 'Reload for ' + available.version
            : 'Install ' + available.version + ' & restart · ' + megabytes(available.size)}
      </button>
      {message && <small>{message}</small>}
      {confirming &&
        createPortal(
          <div
            ref={box}
            className="update-confirm"
            role="alertdialog"
            aria-labelledby="update-confirm-title"
            aria-describedby="update-confirm-text"
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              e.preventDefault()
              e.stopPropagation()
              cancel()
            }}
          >
            <b id="update-confirm-title">
              {isWebPlatform ? 'Load' : 'Install'} {available.version} now?
            </b>
            <p id="update-confirm-text">
              {(isWebPlatform ? 'Lucid reloads this page' : 'Lucid restarts') +
                (inCall ? ' to finish the update, which ends your current call.' : ' to finish the update.')}
            </p>
            <div>
              <button type="button" onClick={cancel}>
                Cancel
              </button>
              <button
                type="button"
                className="go"
                onClick={() => {
                  setConfirming(false)
                  void installUpdate()
                }}
              >
                {isWebPlatform
                  ? inCall
                    ? 'End call and reload'
                    : 'Reload now'
                  : inCall
                    ? 'End call and install'
                    : 'Install and restart'}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
function RouteStatus() {
  const [path, setPath] = useState<LucidRoute>()
  useEffect(() => {
    const apply = (value: LucidRoute) => {
      setPath(value)
      diagnostics.setRoute(value)
    }
    void bridge
      .route?.()
      .then(apply)
      .catch(() => {})
    return bridge.onRoute?.(apply)
  }, [])
  if (!path?.via || !path.reachable) return null
  return (
    <span
      className="lucid-route"
      role="status"
      title={
        'Account, chats and files are forwarded through ' +
        path.via +
        ' to Iran. Your connection stays encrypted to the core. Latency is measured to the gateway.'
      }
    >
      <Route size={13} />
      Relayed via {path.via} → Iran{path.ms ? ' · ' + path.ms + ' ms' : ''}
    </span>
  )
}
function PwaInstallBanner() {
  const [pwa, setPwa] = useState(() => getBrowserPwaState())
  const [dismissed, setDismissed] = useState(() => isInstallBannerDismissed())
  const [busy, setBusy] = useState(false)
  useEffect(() => subscribeInstallPrompt(() => setPwa(getBrowserPwaState())), [])
  if (dismissed || pwa.isStandalone || (!pwa.isMobile && !pwa.hasInstallPrompt)) return null
  const promptReady = pwa.hasInstallPrompt
  return (
    <div className="pwa-banner" role="region" aria-label="Install Lucid app">
      <span className="pwa-banner-icon" aria-hidden>
        {promptReady ? (
          <Download size={14} />
        ) : pwa.isIosSafari ? (
          <Share size={14} />
        ) : (
          <Smartphone size={14} />
        )}
      </span>
      <span className="pwa-banner-text">
        {promptReady ? (
          <>
            <strong>Install Lucid</strong> for a full-screen app experience
          </>
        ) : pwa.isIosSafari ? (
          <>
            <strong>Install Lucid on iPhone:</strong> Tap Share → Add to Home Screen
          </>
        ) : pwa.isIosOtherBrowser ? (
          <>
            <strong>Install Lucid on iPhone:</strong> Open in Safari → Share → Add to Home Screen
          </>
        ) : (
          <>
            <strong>Install Lucid:</strong> Open browser menu → Add to Home Screen
          </>
        )}
      </span>
      {promptReady && (
        <button
          type="button"
          className="pwa-banner-action"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await triggerNativeInstall()
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? 'Opening…' : 'Install'}
        </button>
      )}
      <button
        type="button"
        className="pwa-banner-close"
        aria-label="Dismiss install banner"
        title="Dismiss"
        onClick={() => {
          dismissInstallBanner()
          setDismissed(true)
        }}
      >
        <X size={15} />
      </button>
    </div>
  )
}
export function App() {
  const [token, session] = useState(''),
    [version, setVersion] = useState(''),
    [invite, setInvite] = useState('')
  const [keyring, setKeyring] = useState<'open' | 'locked' | 'skipped'>('open')
  const [closeToTray, setCloseToTray] = useState(true)
  const [initFailed, setInitFailed] = useState(false)
  useLaunchReady(initFailed || (!!version && !token))
  function clear() {
    void clearAttachments()
    setToken('')
    session('')
    void bridge.session('')
  }
  useEffect(() => {
    void refreshPortal()
    bridge.init().then(
      (info) => {
        setInvite(info.invite)
        setToken(info.token)
        session(info.token)
        if (info.locked && bridge.savedSession) {
          setKeyring('locked')
          // Empty after a dismissed prompt, or once someone signed in by hand.
          void bridge.savedSession().then(
            (saved) => {
              setKeyring('skipped')
              if (!saved) return
              setToken(saved)
              session(saved)
            },
            () => setKeyring('skipped'),
          )
        }
        setVersion(info.version)
        setAppVersion(info.version)
        diagnostics.setVersion(info.version)
        void bridge
          .gpuInfo?.()
          .then((gpu) => {
            if (gpu) diagnostics.setGpu(gpu)
          })
          .catch(() => {})
        void bridge
          .startupIncidents?.()
          .then((list) => {
            if (Array.isArray(list)) list.forEach(ingestIncident)
          })
          .catch(() => {})
        void checkForUpdates(false)
        void refreshPortal(true)
      },
      () => setInitFailed(true),
    )
    const stopIncidents = bridge.onIncident?.(ingestIncident)
    if (typeof bridge.appSettings === 'function')
      bridge.appSettings().then(
        (settings) => setCloseToTray(settings.closeToTray !== false),
        () => {},
      )
    const tray = (e: Event) => setCloseToTray((e as CustomEvent<AppSettings>).detail.closeToTray !== false)
    const stop = watchUpdateProgress()
    window.addEventListener('session-expired', clear)
    window.addEventListener('drift-app-settings', tray)
    return () => {
      stop()
      stopIncidents?.()
      window.removeEventListener('session-expired', clear)
      window.removeEventListener('drift-app-settings', tray)
    }
  }, [])
  return (
    <>
      <header className="titlebar">
        <Clearwave size={19} />
        Lucid
        <span className="beta-badge">Beta</span>
        <span className="stretch" />
        <RouteStatus />
        <TitleUpdate />
        {/* A browser tab keeps its own window controls. */}
        {(isWebPlatform ? [] : ['min', 'max', 'close']).map((a, i) => (
          <button
            key={a}
            title={['Minimize', 'Maximize', closeToTray ? 'Hide in system tray' : 'Close Lucid'][i]}
            onClick={() => bridge.chrome(a)}
          >
            {[<Minus />, <Square />, <X />][i]}
          </button>
        ))}
      </header>
      {isWebPlatform && <PwaInstallBanner />}
      {initFailed && (
        <div className="loading">
          Could not open Lucid.
          <button className="primary" onClick={() => location.reload()}>
            Retry
          </button>
        </div>
      )}
      {version &&
        (token ? (
          <Workspace token={token} logout={clear} />
        ) : keyring === 'locked' ? (
          <KeyringLocked skip={() => setKeyring('skipped')} />
        ) : (
          <Auth
            invite={invite}
            returning={keyring === 'skipped'}
            login={async (t) => {
              await bridge.session(t)
              setToken(t)
              session(t)
              setInvite('')
            }}
          />
        ))}
    </>
  )
}
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error) {
    // Never trap the hidden main window behind a frozen splash on a render crash.
    bridge?.signalReady?.()
    const incident: StartupIncident = {
      id: `boundary-${Date.now()}`,
      kind: 'render_error',
      reason: 'React ErrorBoundary',
      message: (error?.message || String(error || 'Render error')).slice(0, 240),
      at: Date.now(),
    }
    bridge?.reportIncident?.(incident)
    ingestIncident(incident)
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="loading">
        Something went wrong in Lucid.
        <button className="primary" onClick={() => location.reload()}>
          Reload
        </button>
        {!isWebPlatform && bridge?.recoverLaunch && (
          <button onClick={() => void bridge.recoverLaunch?.('clear-cache')}>Clear cache &amp; reload</button>
        )}
      </div>
    )
  }
}
if (isWeb) document.documentElement.dataset.web = 'true'
applyTextScale()
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <Launch>{!bridge.waitForScreen && <App />}</Launch>
  </ErrorBoundary>,
)
