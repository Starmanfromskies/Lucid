import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Activity, MonitorUp, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react'
import { DeviceTests } from './DeviceTests'
import { MicThreshold } from './MicThreshold'
import { pictureBackground } from './cameraBackground'
import { keyName, talkKey, subscribePreferences, type Preferences } from './preferences'
import { FeatureBadge, FeatureGuard, FeatureNotice, optionLabel, useFeature } from './FeatureGate'
import { getSmartAudioState, subscribeSmartAudioState, type SmartAudioSnapshot } from './smartAudio'
import {
  entranceSoundGain,
  playCue,
  setSoundCategoryVolume,
  setSoundVolume,
  soundMix,
  soundVolume,
  subscribeSoundSettings,
  type SoundCategory,
} from './sounds'
import { builtinSounds } from './soundLibrary'
import { playBuiltinSound, stopPreviewSound } from './soundPlayer'
import { isPortalItemNew, isSafePortalAssetUrl, usePortal, usePortalAsset, type PortalItem } from './portal'

function PortalCameraBgOption({
  item,
  active,
  disabled,
  onSelect,
}: {
  item: PortalItem
  active: boolean
  disabled: boolean
  onSelect: () => void
}) {
  const blobUrl = usePortalAsset(item.assetUrl)
  return (
    <button
      type="button"
      className="vc-portal-bg-btn"
      aria-pressed={active}
      disabled={disabled}
      title={item.label}
      onClick={onSelect}
    >
      {isPortalItemNew(item) && <span className="portal-new-badge">NEW</span>}
      <div className="vc-portal-bg-thumb">{blobUrl && <img src={blobUrl} alt={item.label} />}</div>
      <span className="vc-portal-bg-label">{item.label}</span>
    </button>
  )
}

const formFields = [
  'input',
  'output',
  'inputVolume',
  'outputVolume',
  'micThreshold',
  'camera',
  'background',
  'denoise',
  'noiseMode',
  'enhancement',
  'smartAudioUpload',
  'pushToTalk',
] as const
const sameForm = (a: Preferences, b: Preferences) => formFields.every((key) => a[key] === b[key])
const customImage = (background: string) => (background.startsWith('data:') ? background : '')
function saveError(e: unknown) {
  return e instanceof DOMException && e.name === 'QuotaExceededError'
    ? 'Lucid could not save your preferences. Free up disk space and try again.'
    : e instanceof Error
      ? e.message
      : String(e)
}

// Exported for the settings page. `embedded` renders it as a page section instead of a call panel:
// Apply saves without closing and Revert restores the saved values.
export function VoiceSettingsForm({
  values,
  close,
  apply,
  embedded = false,
}: {
  values: Preferences
  close: () => void
  apply: (prefs: Preferences) => Promise<void>
  embedded?: boolean
}) {
  const [prefs, setPrefs] = useState(values)
  const [saved, setSaved] = useState(values)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [custom, setCustom] = useState(customImage(values.background))
  const imagePicker = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [testAnalyser, setTestAnalyser] = useState<AnalyserNode | null>(null)
  const [liveSmart, setLiveSmart] = useState<SmartAudioSnapshot | null>(getSmartAudioState)
  const smartToggleId = useId()
  const [masterSound, setMasterSound] = useState(soundVolume)
  const [mix, setMix] = useState(soundMix)
  const lastNonZero = useRef<Record<'master' | SoundCategory, number>>({
    master: Math.max(10, soundVolume() || 65),
    entrance: Math.max(10, soundMix().entrance || 100),
    soundboard: Math.max(10, soundMix().soundboard || 100),
    call: Math.max(10, soundMix().call || 100),
    notifications: Math.max(10, soundMix().notifications || 100),
  })
  const previewCancel = useRef<(() => void) | undefined>(undefined)
  const revision = useRef(0)
  useEffect(() => {
    const sync = () => {
      setMasterSound(soundVolume())
      setMix(soundMix())
    }
    return subscribeSoundSettings(sync)
  }, [])
  useEffect(() => subscribeSmartAudioState(setLiveSmart), [])
  useEffect(
    () => () => {
      previewCancel.current?.()
      stopPreviewSound()
    },
    [],
  )
  const portal = usePortal()
  const portalCameraBgs = (portal?.cameraBackgrounds ?? []).filter((item) =>
    isSafePortalAssetUrl(item.assetUrl),
  )
  const noiseAiState = useFeature('audio.noiseAi')
  const noiseDfn3State = useFeature('audio.noiseDfn3')
  const enhanceState = useFeature('audio.listeningEnhancement')
  const smartUploadState = useFeature('audio.smartUpload')
  const cameraBgState = useFeature('stream.cameraBackground')
  const effectiveNoise =
    prefs.noiseMode === 'dfn3' && noiseDfn3State !== 'enabled'
      ? noiseAiState === 'enabled'
        ? 'rnnoise'
        : 'system'
      : (prefs.noiseMode === 'rnnoise' || prefs.noiseMode === 'gtcrn') && noiseAiState !== 'enabled'
        ? 'system'
        : prefs.noiseMode
  const effectiveEnhancement = enhanceState === 'enabled' ? prefs.enhancement : 'off'
  const effectiveSmartUpload = smartUploadState === 'enabled' && prefs.smartAudioUpload
  const image = customImage(prefs.background) || custom
  const dirty = !sameForm(prefs, saved)
  const load = useCallback(async () => {
    const request = ++revision.current
    try {
      const available = await navigator.mediaDevices.enumerateDevices()
      if (request === revision.current) setDevices(available)
    } catch (e) {
      if (request === revision.current) setError(e instanceof Error ? e.message : String(e))
    }
  }, [])
  useEffect(() => {
    void load()
    navigator.mediaDevices.addEventListener('devicechange', load)
    return () => {
      revision.current++
      navigator.mediaDevices.removeEventListener('devicechange', load)
    }
  }, [load])
  // A page stays open while a call or the Keybinds section saves changes. Follow them,
  // except for fields edited here and not yet applied.
  useEffect(() => {
    let before = values
    return subscribePreferences((next) => {
      const previous = before
      before = next
      setSaved(next)
      setPrefs((draft) => {
        const merged = { ...next }
        for (const key of formFields) {
          if (draft[key] !== previous[key]) Object.assign(merged, { [key]: draft[key] })
        }
        return merged
      })
      if (customImage(next.background)) setCustom(next.background)
    })
    // `values` only seeds the form.
  }, [])
  async function submit() {
    setPending(true)
    setError('')
    setNotice('')
    try {
      if (prefs.output && prefs.output !== saved.output) await new Audio().setSinkId(prefs.output)
      await apply(prefs)
      if (embedded) {
        setSaved(prefs)
        setNotice('Changes saved.')
        setPending(false)
      }
    } catch (e) {
      setError(saveError(e))
      setPending(false)
    }
  }
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 2500)
    return () => clearTimeout(timer)
  }, [notice])
  function revert() {
    setPrefs(saved)
    setCustom(customImage(saved.background))
    setError('')
    setNotice('')
  }
  const menu = (key: 'input' | 'output' | 'camera', kind: MediaDeviceKind, name: string) => (
    <label>
      {name}
      <select
        aria-label={name}
        value={prefs[key]}
        onChange={(e) => setPrefs({ ...prefs, [key]: e.target.value })}
      >
        <option value="">System default</option>
        {prefs[key] && !devices.some((d) => d.deviceId === prefs[key] && d.kind === kind) && (
          <option value={prefs[key]} disabled>
            Saved device unavailable
          </option>
        )}
        {devices
          .filter((d) => d.deviceId && d.kind === kind && d.deviceId !== 'default')
          .map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || name + ' ' + (i + 1)}
            </option>
          ))}
      </select>
    </label>
  )
  const level = (key: 'inputVolume' | 'outputVolume', label: string) => (
    <label className="vc-level">
      {label}
      <span>{prefs[key]}%</span>
      <input
        type="range"
        min="0"
        max={key === 'inputVolume' ? 150 : 100}
        value={prefs[key]}
        aria-label={label}
        onChange={(e) => setPrefs({ ...prefs, [key]: Number(e.currentTarget.value) })}
      />
    </label>
  )
  const audio = (
    <>
      <div className="vc-device-grid">
        {menu('input', 'audioinput', 'Microphone')}
        {menu('output', 'audiooutput', 'Speakers')}
        {level('inputVolume', 'Input volume')}
        {level('outputVolume', 'Output volume')}
      </div>
      <MicThreshold
        threshold={prefs.micThreshold}
        onChange={(micThreshold) => setPrefs({ ...prefs, micThreshold })}
        input={prefs.input}
        inputVolume={prefs.inputVolume}
        externalAnalyser={testAnalyser}
      />
      <div className="vc-device-grid">
        <label>
          Noise cancellation
          <select
            value={effectiveNoise}
            onChange={(e) =>
              setPrefs({ ...prefs, noiseMode: e.target.value, denoise: e.target.value !== 'off' })
            }
          >
            <option value="off">Off · Original</option>
            <option value="system">System · Low CPU</option>
            {noiseAiState !== 'hidden' && (
              <option value="rnnoise" disabled={noiseAiState !== 'enabled'}>
                {optionLabel('RNNoise · Balanced', noiseAiState)}
              </option>
            )}
            {noiseAiState !== 'hidden' && (
              <option value="gtcrn" disabled={noiseAiState !== 'enabled'}>
                {optionLabel('GTCRN · Neural isolation', noiseAiState)}
              </option>
            )}
            {noiseDfn3State !== 'hidden' && (
              <option value="dfn3" disabled={noiseDfn3State !== 'enabled'}>
                {optionLabel('DeepFilterNet 3 · Full band', noiseDfn3State)}
              </option>
            )}
          </select>
        </label>
        {enhanceState !== 'hidden' && (
          <label>
            Listening enhancement
            <select
              value={effectiveEnhancement}
              disabled={enhanceState !== 'enabled'}
              onChange={(e) => setPrefs({ ...prefs, enhancement: e.target.value })}
            >
              <option value="off">Off · Original</option>
              <option value="clarity" disabled={enhanceState !== 'enabled'}>
                {optionLabel('Clarity · Speech EQ', enhanceState)}
              </option>
              <option value="studio" disabled={enhanceState !== 'enabled'}>
                {optionLabel('Studio · 4× oversampling', enhanceState)}
              </option>
            </select>
          </label>
        )}
      </div>
      {(noiseAiState === 'locked' || noiseAiState === 'disabled') && (
        <FeatureNotice state={noiseAiState} label="AI noise suppression" />
      )}
      {(noiseDfn3State === 'locked' || noiseDfn3State === 'disabled') && (
        <FeatureNotice state={noiseDfn3State} label="DeepFilterNet 3" />
      )}
      {(enhanceState === 'locked' || enhanceState === 'disabled') && (
        <FeatureNotice state={enhanceState} label="Listening enhancement" />
      )}
      {smartUploadState !== 'hidden' && (
        <div
          className={'vc-smart-card' + (smartUploadState !== 'enabled' ? ' restricted' : '')}
          data-active={effectiveSmartUpload ? 'on' : 'off'}
        >
          <div className="vc-smart-head">
            <div className="vc-smart-title">
              <Activity size={15} aria-hidden />
              <label htmlFor={smartToggleId}>Smart voice upload</label>
              <FeatureBadge state={smartUploadState} compact />
              {smartUploadState === 'enabled' && (
                <span
                  className="vc-smart-badge"
                  data-state={
                    !effectiveSmartUpload
                      ? 'off'
                      : liveSmart?.active && liveSmart.enabled
                        ? liveSmart.adapted
                          ? liveSmart.health === 'critical'
                            ? 'critical'
                            : 'adapting'
                          : 'optimal'
                        : 'ready'
                  }
                >
                  {!effectiveSmartUpload
                    ? 'Off'
                    : liveSmart?.active && liveSmart.enabled
                      ? liveSmart.adapted
                        ? `Live · ${liveSmart.targetKbps} kbps`
                        : `Live · ${liveSmart.targetKbps} kbps · Optimal`
                      : 'Active'}
                </span>
              )}
            </div>
            <button
              type="button"
              id={smartToggleId}
              role="switch"
              className="vc-switch"
              aria-checked={effectiveSmartUpload}
              aria-describedby={smartToggleId + '-desc'}
              disabled={smartUploadState !== 'enabled'}
              onClick={() => setPrefs({ ...prefs, smartAudioUpload: !prefs.smartAudioUpload })}
            >
              <i />
            </button>
          </div>
          <p id={smartToggleId + '-desc'} className="vc-help">
            Monitors upload packet loss, latency spikes (bufferbloat), jitter and available bandwidth in real
            time. Automatically lowers voice bitrate down to 12 kbps, adapts Opus packet framing, keeps DTX
            &amp; RED/FEC protection active, and prioritizes voice over video when your connection weakens.
          </p>
          <div className="vc-smart-tags" aria-hidden="true">
            <span>Adaptive Opus bitrate</span>
            <span>Bufferbloat guard</span>
            <span>Adaptive ptime</span>
            <span>DTX + RED/FEC</span>
            <span>Voice-first QoS</span>
          </div>
          {effectiveSmartUpload && liveSmart?.active && liveSmart.enabled && (
            <div className="vc-smart-live" role="status">
              <span>
                {liveSmart.adapted
                  ? `Adapting: ${liveSmart.targetKbps} / ${liveSmart.ceilingKbps} kbps${liveSmart.reason ? ' · ' + liveSmart.reason : ''}`
                  : `Full quality: ${liveSmart.targetKbps} kbps`}
              </span>
              {liveSmart.rttMs !== null && <span>RTT {liveSmart.rttMs} ms</span>}
              {liveSmart.queuingDelayMs >= 20 && <span>+{liveSmart.queuingDelayMs} ms queue</span>}
              {liveSmart.packetLossPct > 0 && <span>Loss {liveSmart.packetLossPct.toFixed(1)}%</span>}
              {liveSmart.adaptivePtime && <span>Adaptive framing</span>}
              {liveSmart.videoYield !== 'none' && <span>Video yielded</span>}
            </div>
          )}
          {(smartUploadState === 'locked' || smartUploadState === 'disabled') && (
            <FeatureNotice state={smartUploadState} label="Smart voice upload" />
          )}
        </div>
      )}
      <p className="vc-help">
        Noise cancellation filters your mic. Listening enhancement only affects other voices on this device.
      </p>
      <p className="vc-help">
        Use headphones at low volume. The local test turns off echo cancellation and automatic gain.
      </p>
      <DeviceTests
        input={prefs.input}
        output={prefs.output}
        noiseMode={effectiveNoise}
        enhancement={effectiveEnhancement}
        inputVolume={prefs.inputVolume}
        outputVolume={prefs.outputVolume}
        micThreshold={prefs.micThreshold}
        refresh={load}
        onAnalyser={setTestAnalyser}
      />
    </>
  )
  const isPortalBg = prefs.background.startsWith('portal:')
  const activePortalBg = isPortalBg
    ? portalCameraBgs.find(
        (item) => prefs.background === 'portal:' + item.assetUrl || prefs.background === 'portal:' + item.id,
      )
    : undefined
  const video = (
    <>
      <div className="vc-device-grid">
        {menu('camera', 'videoinput', 'Camera')}
        <FeatureGuard state={cameraBgState} label="Camera blur and virtual backgrounds">
          <label>
            Camera background
            <div className="vc-camera-options">
              <select
                aria-label="Camera background"
                disabled={cameraBgState !== 'enabled'}
                value={
                  cameraBgState === 'enabled' && prefs.background
                    ? prefs.background === 'blur'
                      ? 'blur'
                      : isPortalBg
                        ? 'portal'
                        : 'picture'
                    : ''
                }
                onChange={(e) => {
                  if (e.target.value === 'picture' && !image) imagePicker.current?.click()
                  else if (e.target.value === 'portal') return
                  else
                    setPrefs({ ...prefs, background: e.target.value === 'picture' ? image : e.target.value })
                }}
              >
                <option value="">None</option>
                <option value="blur">Blur</option>
                <option value="picture">{image ? 'My image' : 'Choose image…'}</option>
                {isPortalBg && (
                  <option value="portal">
                    {activePortalBg ? activePortalBg.label : 'Curated background'}
                  </option>
                )}
              </select>
              <button
                title="Choose background image"
                type="button"
                disabled={pending || cameraBgState !== 'enabled'}
                onClick={() => imagePicker.current?.click()}
              >
                {image ? <img alt="Custom background" src={image} /> : <MonitorUp />}
              </button>
            </div>
          </label>
        </FeatureGuard>
      </div>
      {cameraBgState === 'enabled' && portalCameraBgs.length > 0 && (
        <div className="vc-portal-bgs">
          <span className="vc-portal-bgs-title">Curated backgrounds</span>
          <div className="vc-portal-bg-grid" role="group" aria-label="Curated camera backgrounds">
            {portalCameraBgs.map((item) => {
              const bgVal = 'portal:' + item.assetUrl!
              const active = prefs.background === bgVal || prefs.background === 'portal:' + item.id
              return (
                <PortalCameraBgOption
                  key={item.id}
                  item={item}
                  active={active}
                  disabled={pending}
                  onSelect={() => setPrefs({ ...prefs, background: bgVal })}
                />
              )
            })}
          </div>
        </div>
      )}
    </>
  )
  const picker = (
    <input
      hidden
      ref={imagePicker}
      type="file"
      accept="image/png,image/jpeg,image/webp"
      onChange={async (e) => {
        const file = e.target.files?.[0]
        if (!file) return
        e.target.value = ''
        setPending(true)
        setError('')
        try {
          const picture = await pictureBackground(file)
          setCustom(picture)
          setPrefs((old) => ({ ...old, background: picture }))
        } catch {
          setError('Could not read the selected background image.')
        } finally {
          setPending(false)
        }
      }}
    />
  )
  const talk = (
    <>
      <label className="vc-check">
        <input
          type="checkbox"
          checked={prefs.pushToTalk}
          onChange={(e) => setPrefs({ ...prefs, pushToTalk: e.target.checked })}
        />
        Push to talk
      </label>
      <p className="vc-help">
        Hold {keyName(talkKey(prefs))} to speak while Lucid has focus.
        {embedded && ' Change the key in Keybinds.'}
      </p>
    </>
  )
  const soundRows: {
    id: 'master' | SoundCategory
    title: string
    detail: string
    value: number
    set: (n: number) => void
    preview: () => void
  }[] = [
    {
      id: 'master',
      title: 'Master app sounds',
      detail: 'Overall volume for cues, entrance sounds and alerts.',
      value: masterSound,
      set: (n) => {
        if (n > 0) lastNonZero.current.master = n
        setSoundVolume(n)
      },
      preview: () => {
        previewCancel.current?.()
        previewCancel.current = playCue('join', 'preview')
      },
    },
    {
      id: 'entrance',
      title: 'Entrance sounds',
      detail: 'Sounds played when members enter a voice room.',
      value: mix.entrance,
      set: (n) => {
        if (n > 0) lastNonZero.current.entrance = n
        setSoundCategoryVolume('entrance', n)
      },
      preview: () => {
        const sample = builtinSounds[0]
        if (sample) void playBuiltinSound(sample.id, entranceSoundGain(100)).catch(() => {})
      },
    },
    {
      id: 'soundboard',
      title: 'Soundboard clips',
      detail: 'Built-in and custom clips played during voice calls.',
      value: mix.soundboard,
      set: (n) => {
        if (n > 0) lastNonZero.current.soundboard = n
        setSoundCategoryVolume('soundboard', n)
      },
      preview: () => {
        const sample = builtinSounds[1] ?? builtinSounds[0]
        if (sample) void playBuiltinSound(sample.id, mix.soundboard / 100).catch(() => {})
      },
    },
    {
      id: 'call',
      title: 'Call & voice cues',
      detail: 'Join, leave, mute, deafen, camera, stream and ringing cues.',
      value: mix.call,
      set: (n) => {
        if (n > 0) lastNonZero.current.call = n
        setSoundCategoryVolume('call', n)
      },
      preview: () => {
        previewCancel.current?.()
        previewCancel.current = playCue('join', 'preview')
      },
    },
    {
      id: 'notifications',
      title: 'Messages & alerts',
      detail: 'Incoming message, friend request and new member sounds.',
      value: mix.notifications,
      set: (n) => {
        if (n > 0) lastNonZero.current.notifications = n
        setSoundCategoryVolume('notifications', n)
      },
      preview: () => {
        previewCancel.current?.()
        previewCancel.current = playCue('message', 'preview')
      },
    },
  ]
  const appSounds = (
    <div className="vc-sound-mixer" aria-label="App and feature sound volumes">
      {soundRows.map((row) => {
        const muted = row.value === 0
        const disabledPreview = muted || (row.id !== 'soundboard' && row.id !== 'master' && masterSound === 0)
        return (
          <div className="vc-sound-row" key={row.id}>
            <div className="vc-sound-row-label">
              <b>{row.title}</b>
              <small>{row.detail}</small>
            </div>
            <button
              type="button"
              className={muted ? 'muted' : undefined}
              title={muted ? 'Unmute ' + row.title : 'Mute ' + row.title}
              aria-label={(muted ? 'Unmute ' : 'Mute ') + row.title}
              aria-pressed={muted}
              onClick={() => row.set(muted ? lastNonZero.current[row.id] || 65 : 0)}
            >
              {muted ? <VolumeX /> : <Volume2 />}
            </button>
            <input
              type="range"
              min="0"
              max="100"
              value={row.value}
              aria-label={row.title + ' volume'}
              onChange={(e) => row.set(Number(e.currentTarget.value))}
            />
            <output>{row.value}%</output>
            <button
              type="button"
              title={'Preview ' + row.title}
              aria-label={'Preview ' + row.title}
              disabled={disabledPreview}
              onClick={row.preview}
            >
              <Play fill="currentColor" />
            </button>
          </div>
        )
      })}
    </div>
  )
  const errorLine = error && <p className="vc-error">{error}</p>
  if (embedded)
    return (
      <section className="vc-call vc-embedded" aria-label="Voice and video settings">
        <div className="vc-panel vc-settings vc-page">
          <div className="vc-group">
            <h3>Microphone and speakers</h3>
            <div className="st-card">{audio}</div>
          </div>
          <div className="vc-group">
            <h3>App &amp; feature sounds</h3>
            <div className="st-card">{appSounds}</div>
          </div>
          <div className="vc-group">
            <h3>Camera</h3>
            <div className="st-card">{video}</div>
          </div>
          <div className="vc-group">
            <h3>Speaking</h3>
            <div className="st-card">{talk}</div>
          </div>
          {picker}
          {errorLine}
          <div className="vc-page-actions" data-open={dirty || pending || notice ? '' : undefined}>
            <span className="vc-help" role="status">
              {dirty ? 'You have unsaved changes.' : notice}
            </span>
            <button type="button" disabled={pending || !dirty} onClick={revert}>
              <RotateCcw />
              Revert
            </button>
            <button type="button" className="vc-primary" disabled={pending || !dirty} onClick={submit}>
              {pending ? 'Applying…' : 'Apply changes'}
            </button>
          </div>
        </div>
      </section>
    )
  return (
    <div
      className="vc-shade"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) close()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Voice and video settings"
        className="vc-panel vc-settings"
      >
        <div className="vc-line">
          <h2>Voice &amp; video</h2>
          <button disabled={pending} title="Close" onClick={close}>
            <X />
          </button>
        </div>
        {audio}
        <div className="vc-group">
          <h3>App &amp; feature sounds</h3>
          {appSounds}
        </div>
        {video}
        {picker}
        {talk}
        {errorLine}
        <button className="vc-primary" disabled={pending} onClick={submit}>
          {pending ? 'Applying…' : 'Apply changes'}
        </button>
      </div>
    </div>
  )
}
