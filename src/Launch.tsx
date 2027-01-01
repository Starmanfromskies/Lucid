import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { MessageCircleQuestion, Minus, X } from 'lucide-react'
import { Clearwave } from './Clearwave'
import { applyInterfaceScale } from './scale'
import { buildLaunchSequence, getPortal, refreshPortal, subscribe } from './portal'
import { SupportPanel, useSupportOffer, type LaunchSupportState } from './LaunchSupport'
import './launch.css'

const Ready = createContext<(() => void) | undefined>(undefined)
const holdMs = 5000
type Phase = 'loading' | 'ready' | 'expanding' | 'revealing' | 'done'

export type LaunchUpdateStage = 'idle' | 'downloading' | 'resetting' | 'installing'
export type LaunchUpdateStatus = {
  stage: LaunchUpdateStage
  version?: string
  percent?: number
}
type SplashBridge = typeof window.drift & {
  onUpdateStatus?: (cb: (status: LaunchUpdateStatus) => void) => () => void
  onHealthStatus?: (cb: (status: LaunchHealthStatus) => void) => () => void
  recover?: (action: LaunchRecoveryAction) => Promise<void>
  card?: (name: LaunchSupportState) => Promise<void>
  openSupport?: () => Promise<void>
}

// Signal only after the actual first screen has committed, including a usable retry screen.
export function useLaunchReady(ready: boolean) {
  const finish = useContext(Ready)
  useEffect(() => {
    if (ready) finish?.()
  }, [ready, finish])
}

function Splash({
  phase,
  update,
  health,
  supportOpen,
  setSupportOpen,
}: {
  phase: Exclude<Phase, 'done'>
  update: LaunchUpdateStatus
  health: LaunchHealthStatus | null
  supportOpen: boolean
  setSupportOpen: (open: boolean) => void
}) {
  const [plan, setPlan] = useState(() => buildLaunchSequence(getPortal()))
  const [index, setIndex] = useState(0)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const expanding = phase === 'expanding' || phase === 'revealing'
  const expandingRef = useRef(expanding)
  expandingRef.current = expanding
  const portalSigRef = useRef(() => {
    const p = getPortal()
    return p ? `${p.revision}:${p.updatedAt}` : ''
  })
  const lastSig = useRef(portalSigRef.current())
  const updating = update.stage !== 'idle'
  const mark = useRef<HTMLDivElement>(null)
  const supportButton = useRef<HTMLButtonElement>(null)
  // The installer draws its own card in the place of this one, so the card returns to its first size for it.
  const handingOver = update.stage === 'resetting' || update.stage === 'installing'
  const offered = useSupportOffer(phase === 'loading' || updating) && !expanding && !handingOver
  const support: LaunchSupportState = !offered ? 'hidden' : supportOpen ? 'open' : 'offer'
  // The window ends where the card ends, so clicks next to it reach the programs behind Lucid.
  useLayoutEffect(() => {
    if (!expanding) void (window.drift as SplashBridge).card?.(support)
  }, [support, expanding])
  const closeSupport = useCallback(() => {
    setSupportOpen(false)
    requestAnimationFrame(() => supportButton.current?.focus({ preventScroll: true }))
  }, [setSupportOpen])
  const showHealth = !expanding && !updating && !!health && health.state !== 'ok'
  useEffect(() => {
    const off = subscribe(() => {
      const next = getPortal()
      const sig = next ? `${next.revision}:${next.updatedAt}` : ''
      if (!next || sig === lastSig.current) return
      lastSig.current = sig
      if (!expandingRef.current) {
        setPlan(buildLaunchSequence(next))
        setIndex(0)
      }
    })
    void refreshPortal()
    return off
  }, [])
  useEffect(() => {
    if (expanding || updating || showHealth || !plan.lines.length) return
    const timer = window.setInterval(() => setIndex((n) => (n + 1) % plan.lines.length), plan.intervalMs)
    return () => clearInterval(timer)
  }, [expanding, updating, showHealth, plan])
  useLayoutEffect(() => {
    const root = document.getElementById('root')!
    root.inert = true
    return () => {
      root.inert = false
    }
  }, [])
  const percent = Math.max(0, Math.min(100, Math.round(update.percent ?? 0)))
  const statusText =
    update.stage === 'downloading'
      ? `Downloading Lucid ${update.version ? update.version + '…' : 'update…'} ${percent}%`
      : update.stage === 'resetting'
        ? 'Download complete'
        : update.stage === 'installing'
          ? 'Installing Lucid update…'
          : showHealth
            ? health.message || 'Still connecting to Lucid…'
            : null
  const barStyle =
    update.stage === 'downloading'
      ? { width: `${percent}%` }
      : update.stage === 'resetting'
        ? { width: '0%' }
        : undefined
  const runRecover = (action: LaunchRecoveryAction) => {
    if (busyAction) return
    setBusyAction(action)
    void (window.drift as SplashBridge).recover?.(action).finally(() => setBusyAction(null))
  }
  return createPortal(
    <div
      className="launch"
      data-phase={phase}
      data-update={updating ? update.stage : undefined}
      data-health={showHealth ? health.state : undefined}
      data-support={support}
    >
      <div className="launch-tools">
        <button aria-label="Minimize" onClick={() => window.drift.chrome('min')}>
          <Minus size={15} />
        </button>
        <button aria-label="Close" onClick={() => window.drift.chrome('close')}>
          <X size={15} />
        </button>
      </div>
      <div
        className="launch-center"
        role="status"
        aria-label={updating ? 'Updating Lucid' : 'Opening Lucid'}
        inert={support === 'open'}
      >
        <div ref={mark} className="launch-mark" aria-hidden="true">
          <Clearwave size={80} speaking />
        </div>
        <div className="launch-word">
          <strong>lucid</strong>
          <span className="launch-beta">BETA</span>
        </div>
        <div
          className="launch-phrase"
          style={{ '--launch-phrase-ms': `${plan.intervalMs}ms` } as CSSProperties}
        >
          {statusText ? (
            <span className="launch-status">{statusText}</span>
          ) : (
            <span key={`${plan.intervalMs}-${index}`}>{plan.lines[index % plan.lines.length]}</span>
          )}
        </div>
        <div className="launch-progress" aria-hidden="true">
          <i style={barStyle} />
        </div>
        {showHealth && health.state === 'recovering' && (window.drift as SplashBridge).recover && (
          <div className="launch-recover">
            <button type="button" disabled={!!busyAction} onClick={() => runRecover('open')}>
              Open app
            </button>
            {health.suggestClearCache && (
              <button type="button" disabled={!!busyAction} onClick={() => runRecover('clear-cache')}>
                Clear cache
              </button>
            )}
            {health.suggestResetSession && (
              <button type="button" disabled={!!busyAction} onClick={() => runRecover('reset-session')}>
                Sign out
              </button>
            )}
          </div>
        )}
      </div>
      <div className="launch-help" inert={support !== 'offer'}>
        <span>Have any problem and need Lucid Support?</span>
        <button ref={supportButton} type="button" aria-haspopup="dialog" onClick={() => setSupportOpen(true)}>
          <MessageCircleQuestion size={15} />
          Support
        </button>
      </div>
      {offered && (
        <SupportPanel
          open={support === 'open'}
          mark={mark}
          status={statusText ?? 'Lucid is still loading…'}
          ready={phase === 'ready' && !updating}
          openTelegram={() => void (window.drift as SplashBridge).openSupport?.()}
          close={closeSupport}
        />
      )}
    </div>,
    document.body,
  )
}

export function Launch({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>(window.drift.expand ? 'loading' : 'done')
  const [update, setUpdate] = useState<LaunchUpdateStatus>({ stage: 'idle' })
  const [health, setHealth] = useState<LaunchHealthStatus | null>(null)
  const [supportOpen, setSupport] = useState(false)
  const phaseRef = useRef<Phase>(phase)
  phaseRef.current = phase
  const updating = update.stage !== 'idle'
  const ready = useCallback(() => {
    window.drift.signalReady?.()
    setHealth(null)
    setPhase((old) => (old === 'loading' ? 'ready' : old))
  }, [])
  const setSupportOpen = useCallback((open: boolean) => {
    setSupport(open)
    if (!open) setPhase((old) => (old === 'ready' ? 'expanding' : old))
  }, [])
  useLayoutEffect(() => {
    if (!window.drift.waitForScreen) return
    document.body.style.background = 'transparent'
    document.body.classList.add('intro-layer')
    void window.drift.waitForScreen().then(ready)
  }, [ready])
  useEffect(() => {
    const bridge = window.drift as SplashBridge
    return bridge.onHealthStatus?.((next) => {
      if (!next || typeof next !== 'object') return
      if (phaseRef.current !== 'loading') return
      setHealth(next.state === 'ok' ? null : next)
    })
  }, [])
  useEffect(() => {
    const bridge = window.drift as SplashBridge
    return bridge.onUpdateStatus?.((next) => {
      if (!next || typeof next !== 'object') return
      if (phaseRef.current === 'expanding' || phaseRef.current === 'revealing' || phaseRef.current === 'done')
        return
      const stage: LaunchUpdateStage =
        next.stage === 'downloading' || next.stage === 'resetting' || next.stage === 'installing'
          ? next.stage
          : 'idle'
      const percent =
        typeof next.percent === 'number' && Number.isFinite(next.percent)
          ? Math.max(0, Math.min(100, Math.round(next.percent)))
          : 0
      setUpdate({
        stage,
        version: typeof next.version === 'string' ? next.version : undefined,
        percent,
      })
    })
  }, [])
  useEffect(() => {
    // Someone who reads the support details opens Lucid when they are done with them.
    if (phase !== 'ready' || updating || supportOpen) return
    const timer = window.setTimeout(() => setPhase('expanding'), holdMs)
    return () => clearTimeout(timer)
  }, [phase, updating, supportOpen])
  useEffect(() => {
    if (phase === 'expanding') {
      const reveal = () => setPhase('revealing')
      void window.drift.expand!().then(reveal, reveal)
    }
    if (phase === 'done') applyInterfaceScale()
    if (phase === 'revealing') {
      const timer = window.setTimeout(() => setPhase('done'), 250)
      return () => clearTimeout(timer)
    }
  }, [phase])
  return (
    <Ready.Provider value={phase === 'loading' || window.drift.signalReady ? ready : undefined}>
      {children}
      {phase !== 'done' && (
        <Splash
          phase={phase}
          update={update}
          health={health}
          supportOpen={supportOpen}
          setSupportOpen={setSupportOpen}
        />
      )}
    </Ready.Provider>
  )
}
