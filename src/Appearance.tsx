import { useState, useEffect, useMemo, type CSSProperties } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { lightColor } from './Avatar'
import { isFeatureEnabled, type FeatureMap } from '../server/features.mjs'
import { FeatureGuard } from './FeatureGate'
import { isPortalItemNew, safePortalColor, usePortal, type PortalItem } from './portal'
import './appearance.css'
import { iconImage, trayIcons } from './wave'
import {
  appThemes,
  defaultTheme,
  fullHex,
  mix,
  paintTheme,
  readableBase,
  savedTheme,
  type AppTheme,
} from './themes'
import {
  applyInterfaceScale,
  applyTextScale,
  defaultLevel,
  levels,
  textLevel,
  textSize,
  zoomFactor,
  zoomLevel,
} from './scale'
// The icon colors are their own set, so changing the themes never recolors a saved window icon.
const icons = [
  ['Clearwave', '#b5f369', '#b5f369'],
  ['Lagoon', '#7af2e1', '#c7a6ff'],
  ['Violet', '#c7a6ff', '#93daff'],
  ['Glacier', '#93daff', '#ff966f'],
  ['Ember', '#ff966f', '#ffafd3'],
  ['Rose', '#ffafd3', '#7af2e1'],
] as const
const iconCache = new Map<number, string>()
function iconPreview(i: number) {
  if (!i) return ''
  let data = iconCache.get(i)
  if (data === undefined) {
    data = iconImage(icons[i][1], 128, undefined, icons[i][2])
    iconCache.set(i, data)
  }
  return data
}

const tintBase = '#070811'
const tintShare = 0.4

type ResolvedTheme = AppTheme & { isNew?: boolean }

function resolvePortalTheme(item: PortalItem): ResolvedTheme {
  const cfg = item.config || {}
  const color = (value: unknown, fallback: string) => fullHex(safePortalColor(value, fallback))
  const accent = lightColor(color(cfg.accent ?? cfg.green ?? cfg.colorA ?? cfg.primary, defaultTheme.accent))
  return {
    id: `portal:${item.id}`,
    name: item.label,
    accent,
    base: readableBase(
      color(cfg.base ?? cfg.tone ?? cfg.colorB ?? cfg.color ?? cfg.background, defaultTheme.base),
    ),
    glow: color(cfg.glow, accent),
    isNew: isPortalItemNew(item),
  }
}

// A Portal theme the owner removed falls back to the default until the user picks another one.
const resolveTheme = (id: string, all: readonly ResolvedTheme[]) =>
  all.find((theme) => theme.id === id) ?? defaultTheme

function useThemes(): readonly ResolvedTheme[] {
  const items = usePortal()?.appThemes
  return useMemo(() => [...appThemes, ...(items ?? []).map(resolvePortalTheme)], [items])
}

const defaultIcon = new URL('../desktop/icon.png', import.meta.url).href
export function useAppearance(features?: Partial<FeatureMap>) {
  const themes = useThemes()
  const [custom, setCustom] = useState<string>(() =>
    /^#[\da-f]{6},#[\da-f]{6}$/i.test(localStorage.tint || '') ? localStorage.tint : '',
  )
  const [theme, selectTheme] = useState(() => savedTheme(localStorage.theme))
  const [icon, selectIcon] = useState(() =>
    icons[Number(localStorage.icon)] ? Number(localStorage.icon) : 0,
  )
  const allowThemes = isFeatureEnabled(features, 'app.themes')
  const allowCustom = isFeatureEnabled(features, 'app.customColors')
  const allowIcon = isFeatureEnabled(features, 'app.customIcon')
  useEffect(() => {
    localStorage.theme = theme
    localStorage.tint = custom
    if (custom && allowCustom) {
      const [tint, tone] = custom.split(',')
      const accent = lightColor(tint)
      paintTheme({
        id: 'custom',
        name: 'Custom colors',
        accent,
        base: readableBase(mix(tone, tintBase, tintShare)),
        glow: accent,
      })
    } else paintTheme(resolveTheme(allowThemes ? theme : defaultTheme.id, themes))
  }, [theme, custom, allowThemes, allowCustom, themes])
  useEffect(() => {
    localStorage.icon = String(icon)
    const activeIcon = allowIcon ? icon : 0
    void window.drift.icon(iconPreview(activeIcon), trayIcons(icons[activeIcon][1], icons[activeIcon][2]))
  }, [icon, allowIcon])
  const [textScale, setTextScale] = useState(textLevel)
  const [interfaceScale, setInterfaceScale] = useState(zoomLevel)
  useEffect(() => applyTextScale(textScale), [textScale])
  // Zoom only on an explicit change. Launch applies the saved level once its card closes.
  const changeInterfaceScale = (level: number) => {
    setInterfaceScale(level)
    applyInterfaceScale(level)
  }
  return {
    theme,
    selectTheme,
    icon,
    selectIcon,
    custom,
    setCustom,
    textScale,
    setTextScale,
    interfaceScale,
    changeInterfaceScale,
  }
}
const samples = [
  ['Mina', 'Who is up for a ranked match tonight? 🎮'],
  ['آرش', 'من هستم! سرور فرانکفورت پینگش بهتره، ساعت ۲۱:۰۰ شروع کنیم؟'],
  ['Alex', 'GG — that clutch in round 22 was insane 🔥'],
]
const ticks = Array.from({ length: levels }, (_, i) => i + 1)
// Two 1 to 10 scales with a chat preview. Chat text applies at once. Interface zoom
// applies when the slider is released, so the slider does not move under the pointer.
function SizeSettings({
  textScale,
  setTextScale,
  interfaceScale,
  changeInterfaceScale,
}: ReturnType<typeof useAppearance>) {
  const [pending, setPending] = useState(interfaceScale)
  useEffect(() => setPending(interfaceScale), [interfaceScale])
  const commit = () => pending !== interfaceScale && changeInterfaceScale(pending)
  const changed = textScale !== defaultLevel || interfaceScale !== defaultLevel
  return (
    <section className="ap-block" aria-labelledby="ap-size-title">
      <header>
        <h3 id="ap-size-title">Text and size</h3>
        {changed && (
          <button
            type="button"
            className="ap-reset"
            onClick={() => {
              setTextScale(defaultLevel)
              changeInterfaceScale(defaultLevel)
            }}
          >
            <RotateCcw size={13} />
            Reset to {defaultLevel}
          </button>
        )}
      </header>
      <div className="st-card ap-sizes">
        <div className="ap-size-preview" aria-hidden>
          <div
            className="ap-size-chat"
            style={{ zoom: zoomFactor(pending) / zoomFactor(interfaceScale), fontSize: textSize(textScale) }}
          >
            {samples.map(([name, text], n) => (
              <div className="ap-size-message" key={n}>
                <b>{[...name][0]}</b>
                <div>
                  <span>
                    <strong>{name}</strong>
                    <time>9:4{n} PM</time>
                  </span>
                  <p dir="auto">{text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <label className="ap-scale">
          <span>
            <b>Chat text size</b>
            <small>
              {textScale} · {textSize(textScale)}px
            </small>
          </span>
          <input
            type="range"
            min={1}
            max={levels}
            step={1}
            value={textScale}
            onChange={(e) => setTextScale(Number(e.target.value))}
          />
          <i aria-hidden>
            {ticks.map((n) => (
              <em key={n}>{n}</em>
            ))}
          </i>
        </label>
        <label className="ap-scale">
          <span>
            <b>Interface size</b>
            <small>
              {pending} · {Math.round(zoomFactor(pending) * 100)}%
            </small>
          </span>
          <input
            type="range"
            min={1}
            max={levels}
            step={1}
            value={pending}
            onChange={(e) => setPending(Number(e.target.value))}
            onPointerUp={commit}
            onKeyUp={commit}
            onBlur={commit}
          />
          <i aria-hidden>
            {ticks.map((n) => (
              <em key={n}>{n}</em>
            ))}
          </i>
        </label>
      </div>
    </section>
  )
}
// The full appearance section of the settings page, with a live preview of the
// current colors and a small window preview for every theme.
export function AppearancePage(props: ReturnType<typeof useAppearance>) {
  const { theme, selectTheme, icon, selectIcon, custom, setCustom } = props
  const themes = useThemes()
  const activeEntry = resolveTheme(theme, themes)
  // The tint is mixed into the dark base. Start from the value that reproduces the current theme.
  const colors = custom
    ? custom.split(',')
    : [activeEntry.accent, mix(activeEntry.base, tintBase, tintShare ** -1)]
  return (
    <div className="ap-page">
      <div className="ap-preview" aria-hidden>
        <div className="ap-p-tabs">
          <b className="on" />
          <b />
          <b />
        </div>
        <div className="ap-p-body">
          <div className="ap-p-side">
            <i className="ap-p-title" />
            <span className="on" />
            <span />
            <span />
          </div>
          <div className="ap-p-stage">
            <i />
            <i />
          </div>
          <div className="ap-p-chat">
            {[62, 44, 70].map((width, n) => (
              <div className="ap-p-message" key={n}>
                <b />
                <i style={{ width: width + '%' }} />
              </div>
            ))}
            <div className="ap-p-input">
              <i />
            </div>
          </div>
        </div>
        <div className="ap-p-dock">
          <b />
          <i />
          <i />
        </div>
      </div>
      <SizeSettings {...props} />
      <FeatureGuard feature="app.themes" label="App color themes">
        <section className="ap-block" aria-labelledby="ap-theme-title">
          <header>
            <h3 id="ap-theme-title">Color theme</h3>
            <span>{custom ? 'Custom colors' : activeEntry.name}</span>
          </header>
          <div className="ap-themes" role="group" aria-label="Color themes">
            {themes.map((entry) => {
              const chosen = !custom && activeEntry.id === entry.id
              return (
                <button
                  type="button"
                  className="ap-theme"
                  aria-pressed={chosen}
                  key={entry.id}
                  onClick={() => {
                    setCustom('')
                    selectTheme(entry.id)
                  }}
                  style={
                    {
                      '--ap-accent': entry.accent,
                      '--ap-base': entry.base,
                      '--ap-glow': entry.glow,
                    } as CSSProperties
                  }
                >
                  {entry.isNew && <span className="portal-new-badge">NEW</span>}
                  <span className="ap-mini" aria-hidden>
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="ap-name">
                    {entry.name}
                    {chosen && <Check size={13} strokeWidth={3} />}
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      </FeatureGuard>
      <FeatureGuard feature="app.customColors" label="Custom app colors">
        <section className="ap-block" aria-labelledby="ap-custom-title">
          <header>
            <h3 id="ap-custom-title">Custom colors</h3>
            {custom && (
              <button type="button" className="ap-reset" onClick={() => setCustom('')}>
                <RotateCcw size={13} />
                Use {activeEntry.name} colors
              </button>
            )}
          </header>
          <p>
            Choose your own accent and background tint. Dark accents are lightened so text stays readable.
          </p>
          <div className="ap-colors">
            {['Accent', 'Background tint'].map((name, i) => (
              <label key={name}>
                <input
                  type="color"
                  value={colors[i]}
                  onChange={(e) => setCustom(colors.map((v, n) => (n === i ? e.target.value : v)).join(','))}
                />
                <span>
                  <b>{name}</b>
                  <small>{colors[i].toUpperCase()}</small>
                </span>
              </label>
            ))}
          </div>
        </section>
      </FeatureGuard>
      <FeatureGuard feature="app.customIcon" label="Custom window and tray icon">
        <section className="ap-block" aria-labelledby="ap-icon-title">
          <header>
            <h3 id="ap-icon-title">Window and tray icon</h3>
            <span>{icons[icon][0]}</span>
          </header>
          <div className="ap-icons" role="group" aria-label="Window and tray icons">
            {icons.map(([name], n) => (
              <button
                key={name}
                type="button"
                className="ap-icon"
                aria-pressed={icon === n}
                onClick={() => selectIcon(n)}
              >
                <img src={iconPreview(n) || defaultIcon} alt="" />
                <span>{name}</span>
              </button>
            ))}
          </div>
        </section>
      </FeatureGuard>
    </div>
  )
}
