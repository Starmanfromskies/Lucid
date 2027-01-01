import { Clearwave } from './Clearwave'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import { Component, useEffect, useRef, useState, type ReactNode } from 'react'
import { Minus, Square, X, Download, RefreshCw } from 'lucide-react'
import '@fontsource-variable/inter/index.css'
// Rubik covers Persian and Arabic text. Latin text stays in Inter.
import '@fontsource-variable/rubik/index.css'
import './app.css'
import './settings.css'
import './cosmetics/portal.css'
import { applyTextScale } from './scale'
import { api, setToken } from './api'
import { clearAttachments } from './attachments'
import { stopEncryption } from './secure/identity'
import { forgetConversations } from './secure/conversation'
import { forgetSearches } from './secure/messages'
import { clearPictures } from './pictures'
import { clearTracks } from './trackCache'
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
import { KeyringLocked, SignIn } from './SignIn'
import { Launch, useLaunchReady } from './Launch'
import { refreshPortal } from './portal'
import { startMotionClock } from './motionClock'
const bridge = window.drift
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
            <b id="update-confirm-title">Install {available.version} now?</b>
            <p id="update-confirm-text">
              {'Lucid restarts to finish the update' + (inCall ? ', which ends your current call.' : '.')}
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
                {inCall ? 'End call and install' : 'Install and restart'}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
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
    void clearPictures()
    clearTracks()
    stopEncryption()
    forgetConversations()
    forgetSearches()
    setToken('')
    session('')
    void bridge.session('')
  }
  // Only Lucid Diagnostic reads the route. The window never shows it.
  useEffect(() => {
    const apply = (route: LucidRoute) => diagnostics.setRoute(route)
    void bridge
      .route?.()
      .then(apply)
      .catch(() => {})
    return bridge.onRoute?.(apply)
  }, [])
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
        <TitleUpdate />
        {['min', 'max', 'close'].map((a, i) => (
          <button
            key={a}
            title={['Minimize', 'Maximize', closeToTray ? 'Hide in system tray' : 'Close Lucid'][i]}
            onClick={() => bridge.chrome(a)}
          >
            {[<Minus />, <Square />, <X />][i]}
          </button>
        ))}
      </header>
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
          <SignIn
            invite={invite}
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
        {bridge?.recoverLaunch && (
          <button onClick={() => void bridge.recoverLaunch?.('clear-cache')}>Clear cache &amp; reload</button>
        )}
      </div>
    )
  }
}
applyTextScale()
// The splash window is short and shows one wave, so it keeps the full frame rate.
if (!bridge.waitForScreen) startMotionClock()
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <Launch>{!bridge.waitForScreen && <App />}</Launch>
  </ErrorBoundary>,
)
