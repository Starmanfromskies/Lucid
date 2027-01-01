import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AppWindow,
  Ban,
  Check,
  ChevronDown,
  Gamepad2,
  Leaf,
  LockKeyhole,
  Monitor,
  MonitorUp,
  RefreshCw,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react'
import type { StreamQuality } from './model'
import type { Preferences } from './preferences'
import { sameStream, streamPresets, streamValues } from './streamQuality'
import { StreamQualityFields, clampStreamQuality, streamPresetState } from './StreamQualityFields'
import { FeatureBadge, useFeature, useFeatures } from './FeatureGate'
import { featureMessage } from '../server/features.mjs'
import './popup.css'
import './share-picker.css'

export type ShareSource = Awaited<ReturnType<typeof window.drift.sources>>[number]

const icons = { 'Data saver': Leaf, 'Sharp HD': Sparkles, Smooth: Gamepad2, 'High detail': ScanLine }
const kinds = [
  ['window:', 'Windows', AppWindow],
  ['screen:', 'Displays', Monitor],
] as const
type Kind = (typeof kinds)[number][0]

/** Picks the window or display to stream, and its quality. */
export function SharePicker({
  values,
  serverStream: initialStream,
  close,
  share,
}: {
  values: Preferences
  serverStream?: StreamQuality | null
  close: () => void
  share: (source: ShareSource, prefs: Preferences, temporary: boolean) => Promise<void>
}) {
  const linux = window.drift.platform === 'linux'
  const features = useFeatures()
  const systemAudioState = useFeature('stream.systemAudio')
  // Snapshot the initial defaults so a server edit never replaces an open selection.
  const [serverStream] = useState(initialStream)
  const [prefs, setPrefs] = useState(() => ({
    ...values,
    ...clampStreamQuality({ ...values, ...serverStream }, features),
    systemAudio: systemAudioState === 'enabled' ? values.systemAudio : false,
  }))
  const matchesServer = !!serverStream && sameStream(clampStreamQuality(serverStream, features), prefs)
  const [sources, setSources] = useState<ShareSource[] | null>(null)
  const [selection, select] = useState<ShareSource>()
  const [kind, setKind] = useState<Kind>('window:')
  const [fine, setFine] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [seq, reload] = useState(0)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => panel.current?.focus(), [])
  useEffect(() => {
    let disposed = false
    setSources(null)
    setError('')
    select(undefined)
    window.drift
      .sources()
      .then((result) => {
        if (disposed) return
        setSources(result)
        if (!result.some((s) => s.id.startsWith('window:'))) setKind('screen:')
        // The Linux portal shows its own picker after this one.
        if (linux && result.length === 1) {
          select(result[0])
          setKind(result[0].id.startsWith('window:') ? 'window:' : 'screen:')
        }
      })
      .catch((e) => {
        if (!disposed) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      disposed = true
    }
  }, [seq, linux])
  async function start() {
    if (!selection || pending) return
    setPending(true)
    setError('')
    try {
      await share(selection, prefs, !!serverStream)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setPending(false)
    }
  }
  const visible = sources?.filter((s) => s.id.startsWith(kind))
  return createPortal(
    <div
      className="backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !pending) close()
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Share your screen"
        tabIndex={-1}
        className="pu sp"
      >
        <header>
          <span className="pu-icon">
            <MonitorUp />
          </span>
          <div>
            <h2>Share your screen</h2>
            <p>Everyone in the room can watch</p>
          </div>
          <button type="button" className="tool" title="Close" disabled={pending} onClick={close}>
            <X />
          </button>
        </header>
        <div className="sp-scroll">
          <fieldset disabled={pending}>
            <div className="pu-body">
              <div className="sp-kinds">
                {kinds.map(([id, label, Icon]) => {
                  const count = sources?.filter((s) => s.id.startsWith(id)).length
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={kind === id}
                      onClick={() => {
                        if (kind === id) return
                        setKind(id)
                        select(undefined)
                      }}
                    >
                      <Icon />
                      {label}
                      {!!count && <small>{count}</small>}
                    </button>
                  )
                })}
                <button
                  type="button"
                  className="sp-refresh"
                  title="Refresh"
                  disabled={!sources && !error}
                  onClick={() => reload(seq + 1)}
                >
                  <RefreshCw />
                </button>
              </div>
              <div className="sp-sources" data-few={(visible && visible.length < 3) || undefined}>
                {!visible?.length && (
                  <p role="status">
                    {sources
                      ? 'Nothing to share here. Restore minimized windows and refresh.'
                      : error || 'Finding your screens…'}
                  </p>
                )}
                {visible?.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    title={s.name}
                    aria-pressed={selection?.id === s.id}
                    onClick={() => select(s)}
                  >
                    <span className="sp-thumb">
                      {s.thumbnail ? (
                        <img alt="" src={s.thumbnail} />
                      ) : kind === 'screen:' ? (
                        <Monitor />
                      ) : (
                        <AppWindow />
                      )}
                      {selection?.id === s.id && <Check className="sp-tick" />}
                    </span>
                    <span dir="auto">{s.name}</span>
                  </button>
                ))}
              </div>
              <div className="sp-title">
                <h3>Quality</h3>
                {serverStream && (
                  <button
                    type="button"
                    title="Changes apply to this share only"
                    onClick={() =>
                      setPrefs({ ...prefs, ...streamValues(matchesServer ? values : serverStream) })
                    }
                  >
                    {matchesServer ? 'Use my settings' : 'Use server defaults'}
                  </button>
                )}
              </div>
              <div className="sp-presets" role="group" aria-label="Stream presets">
                {(Object.keys(streamPresets) as (keyof typeof streamPresets)[]).map((name) => {
                  const value = streamPresets[name]
                  const state = streamPresetState(features, value)
                  if (state === 'hidden') return null
                  const Icon = state === 'locked' ? LockKeyhole : state === 'disabled' ? Ban : icons[name]
                  return (
                    <button
                      key={name}
                      type="button"
                      disabled={state !== 'enabled'}
                      title={state !== 'enabled' ? featureMessage(state, name) : undefined}
                      aria-pressed={sameStream(value, prefs)}
                      onClick={() => setPrefs({ ...prefs, ...value })}
                    >
                      <Icon />
                      <strong>{name}</strong>
                      <small>
                        {value.height}p · {value.fps} FPS
                      </small>
                    </button>
                  )
                })}
              </div>
              <div className="sp-fine">
                <button type="button" className="pu-row" aria-expanded={fine} onClick={() => setFine(!fine)}>
                  <SlidersHorizontal />
                  <span>Fine tune</span>
                  <small>
                    {prefs.height}p · {prefs.fps} FPS · {prefs.mbps} Mbps ·{' '}
                    {prefs.priority === 'motion' ? 'Motion' : 'Detail'}
                  </small>
                  <ChevronDown />
                </button>
                {fine && (
                  <div>
                    <StreamQualityFields value={prefs} change={(next) => setPrefs({ ...prefs, ...next })} />
                    <p>
                      {prefs.priority === 'motion'
                        ? 'Motion lowers the resolution when needed, so fast movement stays smooth.'
                        : 'Detail keeps text sharp, also when your upload is slow.'}
                    </p>
                  </div>
                )}
              </div>
              {!linux && systemAudioState !== 'hidden' && (
                <label className="pu-row sp-sound">
                  <Volume2 />
                  <span>
                    Share system audio
                    <FeatureBadge state={systemAudioState} compact />
                    <small>Sound of all apps, this call too. Turn it off if people hear an echo.</small>
                  </span>
                  <input
                    type="checkbox"
                    disabled={systemAudioState !== 'enabled'}
                    checked={systemAudioState === 'enabled' && prefs.systemAudio}
                    onChange={(e) => setPrefs({ ...prefs, systemAudio: e.target.checked })}
                  />
                </label>
              )}
            </div>
          </fieldset>
        </div>
        {error && sources && <p role="alert">{error}</p>}
        <footer>
          <span dir="auto">
            {selection
              ? selection.name
              : linux
                ? 'Linux shares the picture only, without sound.'
                : 'Choose a window or display.'}
          </span>
          <button type="button" className="primary" disabled={pending || !selection} onClick={start}>
            <MonitorUp />
            {pending ? 'Starting…' : 'Start streaming'}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
