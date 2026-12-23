import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Ban,
  ChevronUp,
  LayoutGrid,
  LockKeyhole,
  LogOut,
  Maximize,
  Minimize,
  PenTool,
  PictureInPicture2,
  Pin,
  ScreenShareOff,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { featureMessage } from '../server/features.mjs'
import './streamDock.css'

export type StreamDockProps = {
  /** Streamer display name */
  name: string
  /** True when the local user is the stream host */
  local: boolean
  /** True when the stream container is currently fullscreen */
  isFullscreen: boolean
  /** True when the stream is in an expanded view (fullscreen or pop-out window) */
  isExpanded?: boolean
  /** Live stats string (e.g. "Receiving · 1920 × 1080 · 60 FPS · 4.2 Mbps") */
  stats?: string
  /** Stream audio volume 0..200 (viewer only) */
  streamVolume?: number
  /** Stream audio muted state (viewer only) */
  streamMuted?: boolean
  onStreamVolume?: (value: number) => void
  onToggleStreamMute?: () => void
  /** Pop-out stream support */
  popoutState?: 'enabled' | 'locked' | 'disabled' | 'hidden'
  canPopout?: boolean
  onPopout?: () => void
  /** Called from the non-expanded Audience Tools prompt to enter fullscreen or pop-out with tools ready */
  onExpandForAudience?: (mode: 'fullscreen' | 'popout') => void
  /** Pin / Focus toggle (non-fullscreen stage only) */
  focused?: boolean
  onPin?: () => void
  /** Fullscreen enter/exit */
  onToggleFullscreen: () => void
  /** Viewer leaves stream, or host stops sharing */
  onLeaveStream?: () => void
  onStopSharing?: () => void
  /** Audience Tools feature gate & state */
  audienceState?: 'enabled' | 'locked' | 'disabled' | 'hidden'
  /** Whether host currently allows Audience Tools */
  audienceEnabledByHost: boolean
  /** Whether the local user's Audience Tools panel/popover is currently open */
  audienceOpen: boolean
  /** Count of currently active audience annotations on screen (optional badge) */
  activeAnnotationCount?: number
  onToggleAudience: () => void
  /** Optional anchored popover rendered directly below the dock (e.g. HostAudiencePopover) */
  popover?: ReactNode
  /** Keep the fullscreen top dock revealed while a popover or drawing palette is active */
  keepOpen?: boolean
  /** Optional container document (supports StreamPopout child window) */
  targetDocument?: Document
}

export function StreamDock({
  name,
  local,
  isFullscreen,
  isExpanded,
  stats,
  streamVolume = 100,
  streamMuted = false,
  onStreamVolume,
  onToggleStreamMute,
  popoutState = 'enabled',
  canPopout,
  onPopout,
  onExpandForAudience,
  focused = false,
  onPin,
  onToggleFullscreen,
  onLeaveStream,
  onStopSharing,
  audienceState = 'enabled',
  audienceEnabledByHost,
  audienceOpen,
  activeAnnotationCount = 0,
  onToggleAudience,
  popover,
  keepOpen = false,
  targetDocument,
}: StreamDockProps) {
  const [revealed, setRevealed] = useState(false)
  const [showHint, setShowHint] = useState(false)
  const [mixOpen, setMixOpen] = useState(false)
  const [expandPromptOpen, setExpandPromptOpen] = useState(false)
  const hideTimer = useRef<number>(0)
  const hintTimer = useRef<number>(0)
  const hoveringDock = useRef(false)
  const expanded = isExpanded ?? isFullscreen
  const canOpenPopout = canPopout ?? (popoutState === 'enabled' && !!onPopout)
  const effectiveMuted = streamMuted || streamVolume === 0
  const audienceBlocked = audienceState !== 'enabled'
  const pinnedOpen = keepOpen || mixOpen || !!popover || expandPromptOpen
  const isTouch = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(hover: none)').matches)

  useEffect(() => {
    if (expanded || audienceBlocked) setExpandPromptOpen(false)
  }, [expanded, audienceBlocked])

  useEffect(() => {
    if (!expandPromptOpen) return
    const doc = targetDocument ?? document
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setExpandPromptOpen(false)
      }
    }
    doc.addEventListener('keydown', onKey)
    return () => doc.removeEventListener('keydown', onKey)
  }, [expandPromptOpen, targetDocument])

  useEffect(() => {
    const win = targetDocument?.defaultView ?? window
    win.clearTimeout(hideTimer.current)
    win.clearTimeout(hintTimer.current)
    if (!isFullscreen) {
      setRevealed(false)
      setShowHint(false)
      return
    }
    // On entering fullscreen, tuck the dock away cleanly and explain the top-edge reveal gesture.
    setRevealed(false)
    setShowHint(true)
    hintTimer.current = win.setTimeout(() => setShowHint(false), 4200)
    return () => {
      win.clearTimeout(hideTimer.current)
      win.clearTimeout(hintTimer.current)
    }
  }, [isFullscreen, targetDocument])

  useEffect(() => {
    if (!isFullscreen) return
    const doc = targetDocument ?? document
    const win = doc.defaultView ?? window
    const onMove = (e: MouseEvent) => {
      if (e.clientY <= 52) {
        win.clearTimeout(hideTimer.current)
        setShowHint(false)
        setRevealed(true)
      } else if (!hoveringDock.current && !pinnedOpen && e.clientY > 118) {
        win.clearTimeout(hideTimer.current)
        hideTimer.current = win.setTimeout(() => {
          if (!hoveringDock.current) setRevealed(false)
        }, 700)
      }
    }
    doc.addEventListener('mousemove', onMove, { passive: true })
    return () => {
      doc.removeEventListener('mousemove', onMove)
      win.clearTimeout(hideTimer.current)
    }
  }, [isFullscreen, pinnedOpen, targetDocument])

  useEffect(() => {
    if (isFullscreen && pinnedOpen) {
      setShowHint(false)
      setRevealed(true)
    }
  }, [isFullscreen, pinnedOpen])

  function handleDockEnter() {
    hoveringDock.current = true
    const win = targetDocument?.defaultView ?? window
    win.clearTimeout(hideTimer.current)
    if (isFullscreen) {
      setShowHint(false)
      setRevealed(true)
    }
  }

  function handleDockLeave() {
    hoveringDock.current = false
    if (!isFullscreen) {
      setMixOpen(false)
      return
    }
    if (pinnedOpen) return
    const win = targetDocument?.defaultView ?? window
    win.clearTimeout(hideTimer.current)
    hideTimer.current = win.setTimeout(() => {
      if (!hoveringDock.current) setRevealed(false)
    }, 900)
  }

  const audienceTitle = audienceBlocked
    ? featureMessage(audienceState, 'Audience Tools')
    : !expanded
      ? 'Audience Tools — open in full screen or a new window to use'
      : local
        ? audienceEnabledByHost
          ? 'Audience Tools (On — click to manage or draw)'
          : 'Audience Tools (Off — click to turn on)'
        : audienceEnabledByHost
          ? audienceOpen
            ? 'Close Audience Tools'
            : 'Open Audience Tools (draw, shapes & text)'
          : 'Audience Tools are turned off by the host'

  const dockVisible = !isFullscreen || revealed || pinnedOpen

  return (
    <div
      className={
        'sd-shell' +
        (isFullscreen ? ' sd-fullscreen' : ' sd-inline') +
        (dockVisible ? ' sd-open' : ' sd-hidden')
      }
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      data-visible={dockVisible ? 'true' : 'false'}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseLeave={handleDockLeave}
    >
      {isFullscreen && (
        <div
          className="sd-hotzone"
          aria-hidden="true"
          onMouseEnter={() => {
            setShowHint(false)
            setRevealed(true)
          }}
        >
          <span className="sd-peek-handle" />
        </div>
      )}

      {isFullscreen && showHint && !dockVisible && (
        <div
          className="sd-fs-hint"
          role="status"
          onClick={() => {
            setShowHint(false)
            setRevealed(true)
          }}
        >
          <span className="sd-fs-hint-icon" aria-hidden="true">
            <ChevronUp size={15} />
          </span>
          <span className="sd-fs-hint-text">
            <strong>
              {isTouch
                ? 'Tap top edge for stream controls'
                : 'Move cursor to the top edge for stream controls'}
            </strong>
            <small>Keeps fullscreen viewing completely unobstructed</small>
          </span>
        </div>
      )}

      <div className="sd-dock" role="toolbar" aria-label="Stream controls" onMouseEnter={handleDockEnter}>
        {isFullscreen && (
          <>
            <div className="sd-identity">
              <span className="sd-live-badge">LIVE</span>
              <span className="sd-host-name" title={name}>
                {name}
                {local ? ' (you)' : ''}
              </span>
              {stats && <span className="sd-stats-chip">{stats}</span>}
            </div>
            <span className="sd-sep" aria-hidden="true" />
          </>
        )}

        {audienceState !== 'hidden' && (
          <button
            type="button"
            className={
              'sd-btn sd-audience-btn' +
              (audienceOpen || expandPromptOpen ? ' sd-active' : '') +
              (!audienceEnabledByHost ? ' sd-paused' : '')
            }
            disabled={audienceBlocked}
            title={audienceTitle}
            aria-label="Audience Tools"
            aria-pressed={expanded ? audienceOpen : undefined}
            aria-expanded={!expanded ? expandPromptOpen : undefined}
            data-audience-btn="true"
            onClick={(e) => {
              e.stopPropagation()
              setMixOpen(false)
              if (!expanded) {
                setExpandPromptOpen((v) => !v)
                return
              }
              onToggleAudience()
            }}
          >
            <span className="sd-audience-icon-wrap" aria-hidden="true">
              <span className="sd-red-halo" />
              <span className="sd-audience-icon">
                {audienceState === 'locked' ? (
                  <LockKeyhole size={14} />
                ) : audienceState === 'disabled' ? (
                  <Ban size={14} />
                ) : (
                  <PenTool size={14} />
                )}
              </span>
            </span>
            {local && (
              <span
                className={'sd-status-dot' + (audienceEnabledByHost ? ' on' : ' off')}
                aria-hidden="true"
              />
            )}
            {activeAnnotationCount > 0 && (
              <span className="sd-count-badge" aria-hidden="true">
                {activeAnnotationCount > 9 ? '9+' : activeAnnotationCount}
              </span>
            )}
          </button>
        )}

        {!local && (
          <>
            <span className="sd-sep" aria-hidden="true" />
            <button
              type="button"
              className={'sd-btn sd-icon-btn' + (effectiveMuted ? ' sd-muted' : '')}
              title={effectiveMuted ? 'Unmute stream audio' : 'Mute stream audio'}
              aria-label={effectiveMuted ? 'Unmute stream audio' : 'Mute stream audio'}
              aria-pressed={effectiveMuted}
              onClick={(e) => {
                e.stopPropagation()
                onToggleStreamMute?.()
              }}
            >
              {effectiveMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <button
              type="button"
              className={'sd-btn sd-icon-btn' + (mixOpen ? ' sd-active' : '')}
              title="Adjust stream volume"
              aria-label="Adjust stream volume"
              aria-expanded={mixOpen}
              onClick={(e) => {
                e.stopPropagation()
                setExpandPromptOpen(false)
                setMixOpen((v) => !v)
              }}
            >
              <SlidersHorizontal size={15} />
            </button>
          </>
        )}

        <span className="sd-sep" aria-hidden="true" />

        {popoutState !== 'hidden' && onPopout && !isFullscreen && (
          <button
            type="button"
            className="sd-btn sd-icon-btn"
            disabled={popoutState !== 'enabled'}
            title={
              popoutState !== 'enabled'
                ? featureMessage(popoutState, 'Pop-out stream window')
                : 'Open in another window'
            }
            aria-label="Open in another window"
            onClick={(e) => {
              e.stopPropagation()
              onPopout()
            }}
          >
            {popoutState === 'locked' ? (
              <LockKeyhole size={15} />
            ) : popoutState === 'disabled' ? (
              <Ban size={15} />
            ) : (
              <PictureInPicture2 size={15} />
            )}
          </button>
        )}

        {onPin && !isFullscreen && (
          <button
            type="button"
            className={'sd-btn sd-icon-btn' + (focused ? ' sd-active' : '')}
            title={focused ? 'Back to grid' : 'Focus stream'}
            aria-label={focused ? 'Back to grid' : 'Focus stream'}
            onClick={(e) => {
              e.stopPropagation()
              onPin()
            }}
          >
            {focused ? <LayoutGrid size={15} /> : <Pin size={15} />}
          </button>
        )}

        <button
          type="button"
          className={'sd-btn sd-icon-btn' + (isFullscreen ? ' sd-active' : '')}
          title={isFullscreen ? 'Exit full screen' : 'Full screen'}
          aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
          onClick={(e) => {
            e.stopPropagation()
            onToggleFullscreen()
          }}
        >
          {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
        </button>

        {!local && onLeaveStream && (
          <button
            type="button"
            className="sd-btn sd-danger"
            title="Leave stream"
            aria-label="Leave stream"
            onClick={(e) => {
              e.stopPropagation()
              onLeaveStream()
            }}
          >
            <LogOut size={15} />
            {isFullscreen && <span className="sd-btn-label">Leave</span>}
          </button>
        )}

        {local && onStopSharing && isFullscreen && (
          <button
            type="button"
            className="sd-btn sd-danger"
            title="Stop sharing"
            aria-label="Stop sharing"
            onClick={(e) => {
              e.stopPropagation()
              onStopSharing()
            }}
          >
            <ScreenShareOff size={15} />
            <span className="sd-btn-label">Stop sharing</span>
          </button>
        )}
      </div>

      {mixOpen && !local && (
        <div
          className="sd-popover sd-volume-pop"
          onMouseEnter={handleDockEnter}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className={'sd-btn sd-icon-btn' + (effectiveMuted ? ' sd-muted' : '')}
            title={effectiveMuted ? 'Unmute stream audio' : 'Mute stream audio'}
            aria-label={effectiveMuted ? 'Unmute stream audio' : 'Mute stream audio'}
            onClick={() => onToggleStreamMute?.()}
          >
            {effectiveMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <span className="sd-vol-label">Stream audio</span>
          <input
            type="range"
            min="0"
            max="200"
            value={streamMuted ? 0 : streamVolume}
            onChange={(e) => {
              const next = Number(e.currentTarget.value)
              if (streamMuted && next > 0) onToggleStreamMute?.()
              onStreamVolume?.(next)
            }}
            aria-label="Stream volume"
          />
          <output className="sd-vol-value">{streamMuted ? 0 : streamVolume}%</output>
        </div>
      )}

      {!expanded && expandPromptOpen && !audienceBlocked && (
        <div
          className="sd-expand-prompt"
          role="dialog"
          aria-label="Audience Tools requires expanded view"
          data-audience-prompt="true"
          onMouseEnter={handleDockEnter}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="sd-expand-head">
            <span className="sd-expand-badge" aria-hidden="true">
              <PenTool size={13} />
            </span>
            <p className="sd-expand-msg">Open in full screen or a new window to use Audience Tools.</p>
            <button
              type="button"
              className="sd-expand-close"
              title="Close"
              aria-label="Close"
              onClick={() => setExpandPromptOpen(false)}
            >
              <X size={14} />
            </button>
          </div>
          <div className="sd-expand-actions">
            <button
              type="button"
              className="sd-expand-cta sd-expand-primary"
              onClick={() => {
                setExpandPromptOpen(false)
                if (onExpandForAudience) onExpandForAudience('fullscreen')
                else onToggleFullscreen()
              }}
            >
              <Maximize size={13} />
              Full screen
            </button>
            {canOpenPopout && (
              <button
                type="button"
                className="sd-expand-cta"
                onClick={() => {
                  setExpandPromptOpen(false)
                  if (onExpandForAudience) onExpandForAudience('popout')
                  else onPopout?.()
                }}
              >
                <PictureInPicture2 size={13} />
                Open window
              </button>
            )}
          </div>
        </div>
      )}

      {popover && (
        <div className="sd-popover-host" onMouseEnter={handleDockEnter} onClick={(e) => e.stopPropagation()}>
          {popover}
        </div>
      )}
    </div>
  )
}
