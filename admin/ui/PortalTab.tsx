import { useEffect, useMemo, useState, type CSSProperties, type ChangeEvent, type FormEvent } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  CircleDot,
  Clock,
  Crown,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  Gamepad2,
  Image as ImageIcon,
  Layers,
  ListOrdered,
  Megaphone,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Shuffle,
  Smile,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Wand2,
  X,
} from 'lucide-react'

export type PortalPhraseRow = {
  id: string
  text: string
  weight: number
  sortOrder: number
  enabled: boolean
  isNew: boolean
  createdAt: number
  updatedAt: number
}

export type PortalItemRow = {
  id: string
  section: string
  label: string
  group: string
  config: Record<string, any>
  assetId?: string
  assetUrl?: string
  vip: boolean
  enabled: boolean
  isNew: boolean
  newUntil: number
  sortOrder: number
  createdAt: number
  updatedAt: number
}

export type PortalAssetRow = {
  id: string
  mime: string
  size: number
  sha256: string
  createdAt: number
}

export type PortalAdminState = {
  revision: number
  updatedAt: number
  launch: {
    mode: 'random' | 'sequential'
    intervalMs: number
    phrases: PortalPhraseRow[]
  }
  items: PortalItemRow[]
  assets: PortalAssetRow[]
}

export type PortalSubTab = 'launch' | 'frame' | 'scene' | 'nameStyle' | 'effect' | 'themes' | 'content'

type Props = {
  state: PortalAdminState | null
  busy: boolean
  unsupported: boolean
  onRefresh: () => void
  onPortalOp: (op: string, body?: Record<string, unknown>, successMessage?: string) => Promise<any>
  onConfirmPortalOp: (title: string, op: string, body?: Record<string, unknown>) => void
  onUpgradeCore?: () => void
}

const FRAME_TEMPLATES = [
  { id: 'orbit-ring', label: 'Orbit Ring' },
  { id: 'prism-halo', label: 'Prism Halo' },
  { id: 'pulse-crown', label: 'Pulse Crown' },
  { id: 'cyber-hex', label: 'Cyber Hex' },
  { id: 'ember-sparks', label: 'Ember Sparks' },
  { id: 'starlight', label: 'Starlight' },
  { id: 'neon-double', label: 'Neon Double' },
  { id: 'crystal-shards', label: 'Crystal Shards' },
  { id: 'flame-aura', label: 'Flame Aura' },
  { id: 'aurora-wave', label: 'Aurora Wave' },
] as const

const BANNER_TEMPLATES = [
  { id: 'aurora-ribbons', label: 'Aurora Ribbons' },
  { id: 'cyber-grid', label: 'Cyber Grid' },
  { id: 'starfield-warp', label: 'Starfield Warp' },
  { id: 'neon-horizon', label: 'Neon Horizon' },
  { id: 'ember-drift', label: 'Ember Drift' },
  { id: 'ocean-waves', label: 'Ocean Waves' },
  { id: 'prism-mesh', label: 'Prism Mesh' },
  { id: 'floating-orbs', label: 'Floating Orbs' },
] as const

const NAME_ANIMATIONS = [
  { id: 'flow', label: 'Gradient Flow' },
  { id: 'shimmer', label: 'Shimmer Sweep' },
  { id: 'pulse', label: 'Soft Pulse' },
  { id: 'rainbow', label: 'Prismatic Rainbow' },
  { id: 'neon-flicker', label: 'Neon Flicker' },
  { id: 'wave-glow', label: 'Wave Glow' },
  { id: 'glitch-tint', label: 'Glitch Tint' },
  { id: 'static', label: 'Static Gradient' },
] as const

const EFFECT_PRESETS = [
  { id: 'sparks', label: 'Sparks' },
  { id: 'snow', label: 'Snow' },
  { id: 'petals', label: 'Petals' },
  { id: 'rain', label: 'Rain' },
  { id: 'orbs', label: 'Floating Orbs' },
  { id: 'stars', label: 'Starlight' },
  { id: 'scanlines', label: 'CRT Scanlines' },
  { id: 'embers', label: 'Rising Embers' },
  { id: 'bubbles', label: 'Bubbles' },
] as const

const FRAME_GROUPS = ['Portal', 'Cyber', 'Mythic', 'Arcade', 'Classic']
const BANNER_GROUPS = ['Portal', 'Cyber', 'Cosmic', 'Nature', 'Neon']
const NAME_GROUPS = ['Portal', 'Gradient', 'Neon', 'Mythic', 'Minimal']
const EFFECT_GROUPS = ['Portal', 'Sparkle', 'Weather', 'Cosmic', 'Retro']
const EXPRESSION_KINDS = ['Stickers', 'GIFs', 'Animated emoji'] as const

const NEW_EXPIRY_OPTIONS = [
  { days: 7, label: '7 days' },
  { days: 14, label: '14 days' },
  { days: 30, label: '30 days' },
  { days: 0, label: 'Always' },
] as const

const DAY_MS = 86400000

function computeNewUntil(isNew: boolean, days: number): number {
  if (!isNew || days <= 0) return 0
  return Date.now() + days * DAY_MS
}

function inferExpiryDays(newUntil?: number): number {
  if (!newUntil || newUntil <= 0) return 0
  const remaining = Math.round((newUntil - Date.now()) / DAY_MS)
  if (remaining <= 10) return 7
  if (remaining <= 22) return 14
  return 30
}

function formatDateTime(ts?: number): string {
  if (!ts) return '—'
  return new Date(ts).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatExpiry(item: { isNew: boolean; newUntil?: number }): string {
  if (!item.isNew) return ''
  if (!item.newUntil) return 'NEW'
  const diffDays = Math.ceil((item.newUntil - Date.now()) / DAY_MS)
  if (diffDays <= 0) return 'NEW (expired)'
  return `NEW · ${diffDays}d`
}

function formatBytes(size?: number): string {
  if (!size || size <= 0) return '0 B'
  if (size >= 1024 * 1024) return (size / (1024 * 1024)).toFixed(2) + ' MB'
  if (size >= 1024) return (size / 1024).toFixed(1) + ' KB'
  return size + ' B'
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Could not read file.'))
    reader.readAsDataURL(file)
  })
}

function resolveAssetSrc(
  assetId: string | undefined,
  assetUrl: string | undefined,
  cache: Record<string, string>,
): string {
  if (assetId && cache[assetId]) return cache[assetId]
  if (assetUrl && (/^(data:|https?:|blob:)/i.test(assetUrl))) return assetUrl
  return ''
}

function ColorInput({
  label,
  value,
  onChange,
  ariaLabel,
}: {
  label: string
  value: string
  onChange: (next: string) => void
  ariaLabel?: string
}) {
  return (
    <label className="portal-color-field">
      <span>{label}</span>
      <div className="portal-color-pair">
        <input
          type="color"
          aria-label={ariaLabel || label}
          value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#b5f369'}
          onChange={(e) => onChange(e.target.value)}
        />
        <input
          type="text"
          maxLength={9}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="#b5f369"
        />
      </div>
    </label>
  )
}

function FramePreview({
  mode,
  template,
  low,
  mid,
  bright,
  speed,
  assetSrc,
  isNew,
  vip,
  compact = false,
}: {
  mode: 'template' | 'asset'
  template: string
  low: string
  mid: string
  bright: string
  speed: number
  assetSrc?: string
  isNew?: boolean
  vip?: boolean
  compact?: boolean
}) {
  const style = {
    '--p-low': low || '#2dd4bf',
    '--p-mid': mid || '#a855f7',
    '--p-bright': bright || '#facc15',
    '--p-speed': `${Math.max(0.8, speed || 5)}s`,
  } as CSSProperties

  return (
    <div className={'portal-frame-stage' + (compact ? ' compact' : '')}>
      <div
        className={
          'portal-frame-ring ' +
          (mode === 'asset' ? 'tpl-asset' : 'tpl-' + (template || 'orbit-ring'))
        }
        style={style}
      >
        <div className="portal-frame-core">L</div>
        {mode === 'asset' && assetSrc && (
          <img className="portal-frame-overlay-img" src={assetSrc} alt="Uploaded frame preview" />
        )}
        {mode === 'asset' && !assetSrc && (
          <span className="portal-frame-asset-ring" aria-hidden="true" />
        )}
      </div>
      {(isNew || vip) && (
        <div className="portal-preview-badges">
          {isNew && <span className="portal-new-pill">NEW</span>}
          {vip && (
            <span className="portal-vip-pill">
              <Crown size={10} />
              VIP
            </span>
          )}
        </div>
      )}
    </div>
  )
}

function BannerPreview({
  mode,
  template,
  colorA,
  colorB,
  colorC,
  angle,
  speed,
  assetSrc,
  isNew,
  vip,
  compact = false,
}: {
  mode: 'template' | 'asset'
  template: string
  colorA: string
  colorB: string
  colorC: string
  angle: number
  speed: number
  assetSrc?: string
  isNew?: boolean
  vip?: boolean
  compact?: boolean
}) {
  const style = {
    '--p-a': colorA || '#1e1b4b',
    '--p-b': colorB || '#0ea5e9',
    '--p-c': colorC || '#a855f7',
    '--p-angle': `${angle ?? 135}deg`,
    '--p-speed': `${Math.max(1.5, speed || 10)}s`,
  } as CSSProperties

  return (
    <div
      className={
        'portal-banner-preview ' +
        (compact ? 'compact ' : '') +
        (mode === 'asset' ? 'tpl-asset' : 'btpl-' + (template || 'aurora-ribbons'))
      }
      style={style}
    >
      {mode === 'asset' && assetSrc && (
        <img className="portal-banner-img" src={assetSrc} alt="Uploaded banner preview" />
      )}
      {mode === 'asset' && !assetSrc && (
        <div className="portal-banner-placeholder">Uploaded banner asset</div>
      )}
      <div className="portal-banner-chrome">
        {isNew && <span className="portal-new-pill">NEW</span>}
        {vip && (
          <span className="portal-vip-pill">
            <Crown size={10} />
            VIP
          </span>
        )}
      </div>
    </div>
  )
}

function NameStylePreview({
  colors,
  angle,
  animation,
  speed,
  glowColor,
  glowStrength,
  weight,
  compact = false,
}: {
  colors: [string, string, string]
  angle: number
  animation: string
  speed: number
  glowColor: string
  glowStrength: number
  weight: number
  compact?: boolean
}) {
  const [c1, c2, c3] = colors
  const grad = `linear-gradient(${angle ?? 90}deg, ${c1 || '#b5f369'}, ${c2 || '#38bdf8'}, ${c3 || '#c084fc'}, ${c1 || '#b5f369'})`
  const glowPx = Math.max(0, Math.min(24, Number(glowStrength) || 0))
  const textStyle = {
    backgroundImage: grad,
    fontWeight: weight || 700,
    '--p-speed': `${Math.max(0.5, speed || 4)}s`,
    '--p-glow': glowColor || c2 || '#38bdf8',
    '--p-glow-px': `${glowPx}px`,
    filter: glowPx > 0 ? `drop-shadow(0 0 ${glowPx}px ${glowColor || c2 || '#38bdf8'})` : undefined,
  } as CSSProperties

  return (
    <div className={'portal-name-stage' + (compact ? ' compact' : '')}>
      <div className="portal-name-sample">
        <span className="portal-name-caption">EN</span>
        <span className={'portal-name-text panim-' + (animation || 'flow')} style={textStyle}>
          Lucid Player
        </span>
      </div>
      <div className="portal-name-sample rtl">
        <span className="portal-name-caption">FA</span>
        <span
          dir="rtl"
          lang="fa"
          className={'portal-name-text persian panim-' + (animation || 'flow')}
          style={textStyle}
        >
          سروش
        </span>
      </div>
    </div>
  )
}

function EffectPreview({
  mode,
  preset,
  colorA,
  colorB,
  density,
  speed,
  opacity,
  assetSrc,
  compact = false,
}: {
  mode: 'preset' | 'asset'
  preset: string
  colorA: string
  colorB: string
  density: number
  speed: number
  opacity: number
  assetSrc?: string
  compact?: boolean
}) {
  const particleCount = Math.max(6, Math.min(24, Math.round((density || 45) / 4)))
  const particles = useMemo(
    () =>
      Array.from({ length: particleCount }, (_, i) => ({
        left: `${((i * 37 + 11) % 94) + 3}%`,
        delay: `${-((i * 0.43) % 4).toFixed(2)}s`,
        size: 3 + (i % 5) * 1.6,
        alt: i % 2 === 1,
      })),
    [particleCount],
  )
  const style = {
    '--p-ea': colorA || '#b5f369',
    '--p-eb': colorB || '#38bdf8',
    '--p-speed': `${Math.max(0.8, 7 - (speed || 3) * 0.5)}s`,
    opacity: Math.max(0.1, Math.min(1, opacity ?? 0.8)),
  } as CSSProperties

  return (
    <div className={'portal-effect-stage' + (compact ? ' compact' : '')}>
      {mode === 'asset' ? (
        assetSrc ? (
          <img
            src={assetSrc}
            alt="Effect overlay preview"
            className="portal-effect-img"
            style={{ opacity: Math.max(0.1, Math.min(1, opacity ?? 0.8)) }}
          />
        ) : (
          <div className="portal-banner-placeholder">Uploaded transparent overlay</div>
        )
      ) : (
        <div className={'portal-effect-layer epreset-' + (preset || 'sparks')} style={style}>
          {preset === 'scanlines' ? (
            <div className="portal-scanlines-overlay" />
          ) : (
            particles.map((pt, idx) => (
              <span
                key={idx}
                className="portal-particle"
                style={{
                  left: pt.left,
                  animationDelay: pt.delay,
                  width: preset === 'rain' ? 2 : pt.size,
                  height: preset === 'rain' ? pt.size * 3.2 : pt.size,
                  background: pt.alt ? colorB || '#38bdf8' : colorA || '#b5f369',
                }}
              />
            ))
          )}
        </div>
      )}
    </div>
  )
}

function ThemeSwatch({
  kind,
  accent,
  base,
}: {
  kind: 'profileTheme' | 'appTheme'
  accent: string
  base: string
}) {
  return (
    <div
      className={'portal-theme-swatch ' + kind}
      style={{
        background: base || '#171923',
        borderColor: (accent || '#b5f369') + '66',
      }}
    >
      <div
        className="portal-theme-swatch-bar"
        style={{ background: `linear-gradient(90deg, ${accent || '#b5f369'}, ${base || '#171923'})` }}
      />
      <div className="portal-theme-swatch-body">
        <span className="portal-theme-dot" style={{ background: accent || '#b5f369' }} />
        <div className="portal-theme-lines">
          <i style={{ background: accent || '#b5f369' }} />
          <i />
        </div>
      </div>
    </div>
  )
}

type PatchChangeDraft = { kind: 'new' | 'improved' | 'fixed'; text: string }

export function PortalTab({
  state,
  busy,
  unsupported,
  onRefresh,
  onPortalOp,
  onConfirmPortalOp,
  onUpgradeCore,
}: Props) {
  const [subtab, setSubtab] = useState<PortalSubTab>('launch')
  const [assetPreviews, setAssetPreviews] = useState<Record<string, string>>({})
  const [uploadingField, setUploadingField] = useState('')
  const [localError, setLocalError] = useState('')

  // ── Launch phrases state ──
  const [launchMode, setLaunchMode] = useState<'random' | 'sequential'>('random')
  const [intervalMs, setIntervalMs] = useState(1700)
  const [newPhraseText, setNewPhraseText] = useState('')
  const [newPhraseWeight, setNewPhraseWeight] = useState(10)
  const [newPhraseIsNew, setNewPhraseIsNew] = useState(true)
  const [phraseQuery, setPhraseQuery] = useState('')
  const [phraseFilter, setPhraseFilter] = useState<'all' | 'enabled' | 'disabled' | 'new'>('all')
  const [editingPhraseId, setEditingPhraseId] = useState<string | null>(null)
  const [editPhraseText, setEditPhraseText] = useState('')
  const [editPhraseWeight, setEditPhraseWeight] = useState(10)
  const [editPhraseIsNew, setEditPhraseIsNew] = useState(false)
  const [inlineWeights, setInlineWeights] = useState<Record<string, number>>({})

  useEffect(() => {
    if (!state?.launch) return
    setLaunchMode(state.launch.mode === 'sequential' ? 'sequential' : 'random')
    setIntervalMs(state.launch.intervalMs || 1700)
  }, [state?.launch?.mode, state?.launch?.intervalMs, state?.revision])

  // ── Frame form state ──
  const [frameEditId, setFrameEditId] = useState<string | null>(null)
  const [frameLabel, setFrameLabel] = useState('')
  const [frameGroup, setFrameGroup] = useState('Portal')
  const [frameMode, setFrameMode] = useState<'template' | 'asset'>('template')
  const [frameTemplate, setFrameTemplate] = useState<string>('orbit-ring')
  const [frameLow, setFrameLow] = useState('#2dd4bf')
  const [frameMid, setFrameMid] = useState('#a855f7')
  const [frameBright, setFrameBright] = useState('#facc15')
  const [frameSpeed, setFrameSpeed] = useState(5)
  const [frameAssetId, setFrameAssetId] = useState('')
  const [frameVip, setFrameVip] = useState(false)
  const [frameIsNew, setFrameIsNew] = useState(true)
  const [frameNewDays, setFrameNewDays] = useState(14)
  const [frameEnabled, setFrameEnabled] = useState(true)

  // ── Banner form state ──
  const [bannerEditId, setBannerEditId] = useState<string | null>(null)
  const [bannerLabel, setBannerLabel] = useState('')
  const [bannerGroup, setBannerGroup] = useState('Portal')
  const [bannerMode, setBannerMode] = useState<'template' | 'asset'>('template')
  const [bannerTemplate, setBannerTemplate] = useState<string>('aurora-ribbons')
  const [bannerColorA, setBannerColorA] = useState('#172554')
  const [bannerColorB, setBannerColorB] = useState('#0ea5e9')
  const [bannerColorC, setBannerColorC] = useState('#a855f7')
  const [bannerAngle, setBannerAngle] = useState(135)
  const [bannerSpeed, setBannerSpeed] = useState(10)
  const [bannerAssetId, setBannerAssetId] = useState('')
  const [bannerVip, setBannerVip] = useState(false)
  const [bannerIsNew, setBannerIsNew] = useState(true)
  const [bannerNewDays, setBannerNewDays] = useState(14)
  const [bannerEnabled, setBannerEnabled] = useState(true)

  // ── Animated Name form state ──
  const [nameEditId, setNameEditId] = useState<string | null>(null)
  const [nameLabel, setNameLabel] = useState('')
  const [nameGroup, setNameGroup] = useState('Portal')
  const [nameC1, setNameC1] = useState('#b5f369')
  const [nameC2, setNameC2] = useState('#38bdf8')
  const [nameC3, setNameC3] = useState('#c084fc')
  const [nameAngle, setNameAngle] = useState(90)
  const [nameAnimation, setNameAnimation] = useState<string>('flow')
  const [nameSpeed, setNameSpeed] = useState(4)
  const [nameGlowColor, setNameGlowColor] = useState('#38bdf8')
  const [nameGlowStrength, setNameGlowStrength] = useState(10)
  const [nameWeight, setNameWeight] = useState(700)
  const [nameVip, setNameVip] = useState(false)
  const [nameIsNew, setNameIsNew] = useState(true)
  const [nameNewDays, setNameNewDays] = useState(14)
  const [nameEnabled, setNameEnabled] = useState(true)

  // ── Banner Effect form state ──
  const [effectEditId, setEffectEditId] = useState<string | null>(null)
  const [effectLabel, setEffectLabel] = useState('')
  const [effectGroup, setEffectGroup] = useState('Portal')
  const [effectMode, setEffectMode] = useState<'preset' | 'asset'>('preset')
  const [effectPreset, setEffectPreset] = useState<string>('sparks')
  const [effectColorA, setEffectColorA] = useState('#b5f369')
  const [effectColorB, setEffectColorB] = useState('#38bdf8')
  const [effectDensity, setEffectDensity] = useState(45)
  const [effectSpeed, setEffectSpeed] = useState(3)
  const [effectOpacity, setEffectOpacity] = useState(0.8)
  const [effectAssetId, setEffectAssetId] = useState('')
  const [effectVip, setEffectVip] = useState(false)
  const [effectIsNew, setEffectIsNew] = useState(true)
  const [effectNewDays, setEffectNewDays] = useState(14)
  const [effectEnabled, setEffectEnabled] = useState(true)

  // ── Themes & Camera sub-section state ──
  const [themeSection, setThemeSection] = useState<'profileTheme' | 'appTheme' | 'cameraBackground'>(
    'profileTheme',
  )
  const [themeEditId, setThemeEditId] = useState<string | null>(null)
  const [themeLabel, setThemeLabel] = useState('')
  const [themeGroup, setThemeGroup] = useState('Portal')
  const [themeAccent, setThemeAccent] = useState('#b5f369')
  const [themeBase, setThemeBase] = useState('#181b24')
  const [cameraAssetId, setCameraAssetId] = useState('')
  const [themeVip, setThemeVip] = useState(false)
  const [themeIsNew, setThemeIsNew] = useState(true)
  const [themeNewDays, setThemeNewDays] = useState(14)
  const [themeEnabled, setThemeEnabled] = useState(true)

  // ── Content & Extras sub-section state ──
  const [contentSection, setContentSection] = useState<'announcement' | 'patchNote' | 'expression' | 'game'>(
    'announcement',
  )
  // Announcement
  const [annEditId, setAnnEditId] = useState<string | null>(null)
  const [annTitle, setAnnTitle] = useState('')
  const [annBody, setAnnBody] = useState('')
  const [annLevel, setAnnLevel] = useState<'info' | 'new' | 'warning'>('new')
  const [annDismissible, setAnnDismissible] = useState(true)
  const [annEnabled, setAnnEnabled] = useState(true)
  // Patch Note
  const [patchEditId, setPatchEditId] = useState<string | null>(null)
  const [patchVersion, setPatchVersion] = useState('')
  const [patchDate, setPatchDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [patchTitle, setPatchTitle] = useState('')
  const [patchChanges, setPatchChanges] = useState<PatchChangeDraft[]>([{ kind: 'new', text: '' }])
  const [patchIsNew, setPatchIsNew] = useState(true)
  const [patchEnabled, setPatchEnabled] = useState(true)
  // Expression
  const [exprEditId, setExprEditId] = useState<string | null>(null)
  const [exprKind, setExprKind] = useState<(typeof EXPRESSION_KINDS)[number]>('Stickers')
  const [exprName, setExprName] = useState('')
  const [exprTags, setExprTags] = useState('')
  const [exprAssetId, setExprAssetId] = useState('')
  const [exprVip, setExprVip] = useState(false)
  const [exprIsNew, setExprIsNew] = useState(true)
  const [exprNewDays, setExprNewDays] = useState(14)
  const [exprEnabled, setExprEnabled] = useState(true)
  // Recognized game
  const [gameEditId, setGameEditId] = useState<string | null>(null)
  const [gameExe, setGameExe] = useState('')
  const [gameTitle, setGameTitle] = useState('')
  const [gameEnabled, setGameEnabled] = useState(true)

  const phrases = useMemo(
    () => [...(state?.launch?.phrases ?? [])].sort((a, b) => a.sortOrder - b.sortOrder),
    [state?.launch?.phrases],
  )

  const totalActiveWeight = useMemo(
    () => phrases.reduce((sum, p) => sum + (p.enabled ? Math.max(1, Number(p.weight) || 1) : 0), 0),
    [phrases],
  )

  const newPhraseChance = useMemo(() => {
    const w = Math.max(1, Math.min(100, Number(newPhraseWeight) || 1))
    return ((w / (totalActiveWeight + w)) * 100).toFixed(1)
  }, [newPhraseWeight, totalActiveWeight])

  const filteredPhrases = useMemo(() => {
    const q = phraseQuery.trim().toLowerCase()
    return phrases.filter((p) => {
      if (phraseFilter === 'enabled' && !p.enabled) return false
      if (phraseFilter === 'disabled' && p.enabled) return false
      if (phraseFilter === 'new' && !p.isNew) return false
      if (q && !p.text.toLowerCase().includes(q)) return false
      return true
    })
  }, [phrases, phraseQuery, phraseFilter])

  const items = state?.items ?? []
  const itemsBySection = useMemo(() => {
    const map: Record<string, PortalItemRow[]> = {}
    for (const item of items) {
      if (!map[item.section]) map[item.section] = []
      map[item.section].push(item)
    }
    for (const list of Object.values(map)) {
      list.sort((a, b) => a.sortOrder - b.sortOrder || b.updatedAt - a.updatedAt)
    }
    return map
  }, [items])

  const frameItems = itemsBySection.frame ?? []
  const sceneItems = itemsBySection.scene ?? []
  const nameItems = itemsBySection.nameStyle ?? []
  const effectItems = itemsBySection.effect ?? []
  const profileThemeItems = itemsBySection.profileTheme ?? []
  const appThemeItems = itemsBySection.appTheme ?? []
  const cameraBgItems = itemsBySection.cameraBackground ?? []
  const announcementItems = itemsBySection.announcement ?? []
  const patchNoteItems = itemsBySection.patchNote ?? []
  const expressionItems = itemsBySection.expression ?? []
  const gameItems = itemsBySection.game ?? []

  const themesCount = profileThemeItems.length + appThemeItems.length + cameraBgItems.length
  const contentCount =
    announcementItems.length + patchNoteItems.length + expressionItems.length + gameItems.length

  async function handleAssetUpload(
    fieldKey: string,
    e: ChangeEvent<HTMLInputElement>,
    onUploaded: (assetId: string) => void,
  ) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setLocalError('')
    if (file.size > 4 * 1024 * 1024) {
      setLocalError('Asset file is too large (max 4 MB).')
      return
    }
    setUploadingField(fieldKey)
    try {
      const dataUrl = await readFileAsDataUrl(file)
      const urlMime = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)/i.exec(dataUrl)?.[1]?.toLowerCase()
      const mime = urlMime || file.type || 'image/png'
      const res = await onPortalOp(
        'portalAssetUpload',
        { mime, data: dataUrl },
        'Asset uploaded to Lucid Portal.',
      )
      if (res && typeof res.id === 'string') {
        setAssetPreviews((prev) => ({ ...prev, [res.id]: dataUrl }))
        onUploaded(res.id)
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Asset upload failed.')
    } finally {
      setUploadingField('')
    }
  }

  async function toggleItemNew(item: PortalItemRow) {
    const nextIsNew = !item.isNew
    await onPortalOp(
      'portalItemToggleNew',
      {
        id: item.id,
        isNew: nextIsNew,
        newUntil: nextIsNew ? Date.now() + 14 * DAY_MS : 0,
      },
      nextIsNew ? `Marked "${item.label}" as NEW.` : `Cleared NEW badge on "${item.label}".`,
    )
  }

  async function toggleItemEnabled(item: PortalItemRow) {
    await onPortalOp(
      'portalItemSave',
      {
        id: item.id,
        section: item.section,
        label: item.label,
        groupName: item.group || 'Portal',
        config: item.config || {},
        ...(item.assetId ? { assetId: item.assetId } : {}),
        vip: item.vip,
        enabled: !item.enabled,
        isNew: item.isNew,
        newUntil: item.newUntil || 0,
        sortOrder: item.sortOrder,
      },
      !item.enabled ? `Enabled "${item.label}".` : `Disabled "${item.label}".`,
    )
  }

  function deleteItem(item: PortalItemRow) {
    onConfirmPortalOp(`Delete "${item.label}" from Lucid Portal?`, 'portalItemDelete', { id: item.id })
  }

  // ── Launch phrase actions ──
  async function savePlaybackSettings(e: FormEvent) {
    e.preventDefault()
    const ms = Math.max(600, Math.min(15000, Math.round(Number(intervalMs) || 1700)))
    setIntervalMs(ms)
    await onPortalOp(
      'portalLaunchSettings',
      { mode: launchMode, intervalMs: ms },
      'Launch playback settings saved.',
    )
  }

  async function addPhrase(e: FormEvent) {
    e.preventDefault()
    const text = newPhraseText.trim()
    if (!text) return
    const weight = Math.max(1, Math.min(100, Math.round(Number(newPhraseWeight) || 10)))
    const res = await onPortalOp(
      'portalPhraseSave',
      {
        text,
        weight,
        enabled: true,
        isNew: newPhraseIsNew,
      },
      'Launch phrase published.',
    )
    if (res) {
      setNewPhraseText('')
      setNewPhraseWeight(10)
      setNewPhraseIsNew(true)
    }
  }

  async function saveEditedPhrase(p: PortalPhraseRow) {
    const text = editPhraseText.trim()
    if (!text) return
    const weight = Math.max(1, Math.min(100, Math.round(Number(editPhraseWeight) || 10)))
    const res = await onPortalOp(
      'portalPhraseSave',
      {
        id: p.id,
        text,
        weight,
        sortOrder: p.sortOrder,
        enabled: p.enabled,
        isNew: editPhraseIsNew,
      },
      'Phrase updated.',
    )
    if (res) setEditingPhraseId(null)
  }

  async function saveInlineWeight(p: PortalPhraseRow, nextWeight: number) {
    const clamped = Math.max(1, Math.min(100, Math.round(nextWeight || 1)))
    if (clamped === p.weight) return
    await onPortalOp(
      'portalPhraseSave',
      {
        id: p.id,
        text: p.text,
        weight: clamped,
        sortOrder: p.sortOrder,
        enabled: p.enabled,
        isNew: p.isNew,
      },
      `Weight updated to ${clamped}.`,
    )
  }

  async function movePhrase(id: string, delta: -1 | 1) {
    const idx = phrases.findIndex((p) => p.id === id)
    if (idx < 0) return
    const targetIdx = idx + delta
    if (targetIdx < 0 || targetIdx >= phrases.length) return
    const order = phrases.map((p) => p.id)
    ;[order[idx], order[targetIdx]] = [order[targetIdx], order[idx]]
    await onPortalOp('portalPhraseReorder', { order }, 'Phrase order updated.')
  }

  // ── Reset helpers for item forms ──
  function resetFrameForm() {
    setFrameEditId(null)
    setFrameLabel('')
    setFrameGroup('Portal')
    setFrameMode('template')
    setFrameTemplate('orbit-ring')
    setFrameLow('#2dd4bf')
    setFrameMid('#a855f7')
    setFrameBright('#facc15')
    setFrameSpeed(5)
    setFrameAssetId('')
    setFrameVip(false)
    setFrameIsNew(true)
    setFrameNewDays(14)
    setFrameEnabled(true)
  }

  function editFrame(item: PortalItemRow) {
    setFrameEditId(item.id)
    setFrameLabel(item.label)
    setFrameGroup(item.group || 'Portal')
    const isAsset = item.config?.mode === 'asset' || Boolean(item.assetId)
    setFrameMode(isAsset ? 'asset' : 'template')
    setFrameTemplate(item.config?.template || 'orbit-ring')
    setFrameLow(item.config?.low || '#2dd4bf')
    setFrameMid(item.config?.mid || '#a855f7')
    setFrameBright(item.config?.bright || '#facc15')
    setFrameSpeed(Number(item.config?.speed) || 5)
    setFrameAssetId(item.assetId || '')
    setFrameVip(Boolean(item.vip))
    setFrameIsNew(Boolean(item.isNew))
    setFrameNewDays(inferExpiryDays(item.newUntil))
    setFrameEnabled(Boolean(item.enabled))
  }

  async function saveFrame(e: FormEvent) {
    e.preventDefault()
    if (!frameLabel.trim()) return
    const res = await onPortalOp(
      'portalItemSave',
      {
        ...(frameEditId ? { id: frameEditId } : {}),
        section: 'frame',
        label: frameLabel.trim(),
        groupName: frameGroup.trim() || 'Portal',
        config:
          frameMode === 'asset'
            ? { mode: 'asset' }
            : {
                mode: 'template',
                template: frameTemplate,
                low: frameLow,
                mid: frameMid,
                bright: frameBright,
                speed: Number(frameSpeed) || 5,
              },
        assetId: frameMode === 'asset' ? frameAssetId : '',
        vip: frameVip,
        enabled: frameEnabled,
        isNew: frameIsNew,
        newUntil: computeNewUntil(frameIsNew, frameNewDays),
      },
      frameEditId ? 'Avatar frame updated.' : 'Avatar frame published.',
    )
    if (res) resetFrameForm()
  }

  function resetBannerForm() {
    setBannerEditId(null)
    setBannerLabel('')
    setBannerGroup('Portal')
    setBannerMode('template')
    setBannerTemplate('aurora-ribbons')
    setBannerColorA('#172554')
    setBannerColorB('#0ea5e9')
    setBannerColorC('#a855f7')
    setBannerAngle(135)
    setBannerSpeed(10)
    setBannerAssetId('')
    setBannerVip(false)
    setBannerIsNew(true)
    setBannerNewDays(14)
    setBannerEnabled(true)
  }

  function editBanner(item: PortalItemRow) {
    setBannerEditId(item.id)
    setBannerLabel(item.label)
    setBannerGroup(item.group || 'Portal')
    const isAsset = item.config?.mode === 'asset' || Boolean(item.assetId)
    setBannerMode(isAsset ? 'asset' : 'template')
    setBannerTemplate(item.config?.template || 'aurora-ribbons')
    setBannerColorA(item.config?.colorA || '#172554')
    setBannerColorB(item.config?.colorB || '#0ea5e9')
    setBannerColorC(item.config?.colorC || '#a855f7')
    setBannerAngle(Number(item.config?.angle) ?? 135)
    setBannerSpeed(Number(item.config?.speed) || 10)
    setBannerAssetId(item.assetId || '')
    setBannerVip(Boolean(item.vip))
    setBannerIsNew(Boolean(item.isNew))
    setBannerNewDays(inferExpiryDays(item.newUntil))
    setBannerEnabled(Boolean(item.enabled))
  }

  async function saveBanner(e: FormEvent) {
    e.preventDefault()
    if (!bannerLabel.trim()) return
    const res = await onPortalOp(
      'portalItemSave',
      {
        ...(bannerEditId ? { id: bannerEditId } : {}),
        section: 'scene',
        label: bannerLabel.trim(),
        groupName: bannerGroup.trim() || 'Portal',
        config:
          bannerMode === 'asset'
            ? { mode: 'asset' }
            : {
                mode: 'template',
                template: bannerTemplate,
                colorA: bannerColorA,
                colorB: bannerColorB,
                colorC: bannerColorC,
                angle: Number(bannerAngle) || 0,
                speed: Number(bannerSpeed) || 10,
              },
        assetId: bannerMode === 'asset' ? bannerAssetId : '',
        vip: bannerVip,
        enabled: bannerEnabled,
        isNew: bannerIsNew,
        newUntil: computeNewUntil(bannerIsNew, bannerNewDays),
      },
      bannerEditId ? 'Animated banner updated.' : 'Animated banner published.',
    )
    if (res) resetBannerForm()
  }

  function resetNameForm() {
    setNameEditId(null)
    setNameLabel('')
    setNameGroup('Portal')
    setNameC1('#b5f369')
    setNameC2('#38bdf8')
    setNameC3('#c084fc')
    setNameAngle(90)
    setNameAnimation('flow')
    setNameSpeed(4)
    setNameGlowColor('#38bdf8')
    setNameGlowStrength(10)
    setNameWeight(700)
    setNameVip(false)
    setNameIsNew(true)
    setNameNewDays(14)
    setNameEnabled(true)
  }

  function editNameStyle(item: PortalItemRow) {
    setNameEditId(item.id)
    setNameLabel(item.label)
    setNameGroup(item.group || 'Portal')
    const cols = Array.isArray(item.config?.colors) ? item.config.colors : []
    setNameC1(cols[0] || '#b5f369')
    setNameC2(cols[1] || '#38bdf8')
    setNameC3(cols[2] || '#c084fc')
    setNameAngle(Number(item.config?.angle) ?? 90)
    setNameAnimation(item.config?.animation || 'flow')
    setNameSpeed(Number(item.config?.speed) || 4)
    setNameGlowColor(item.config?.glowColor || '#38bdf8')
    setNameGlowStrength(Number(item.config?.glowStrength) ?? 10)
    setNameWeight(Number(item.config?.weight) || 700)
    setNameVip(Boolean(item.vip))
    setNameIsNew(Boolean(item.isNew))
    setNameNewDays(inferExpiryDays(item.newUntil))
    setNameEnabled(Boolean(item.enabled))
  }

  async function saveNameStyle(e: FormEvent) {
    e.preventDefault()
    if (!nameLabel.trim()) return
    const res = await onPortalOp(
      'portalItemSave',
      {
        ...(nameEditId ? { id: nameEditId } : {}),
        section: 'nameStyle',
        label: nameLabel.trim(),
        groupName: nameGroup.trim() || 'Portal',
        config: {
          colors: [nameC1, nameC2, nameC3],
          angle: Number(nameAngle) || 0,
          animation: nameAnimation,
          speed: Number(nameSpeed) || 4,
          glowColor: nameGlowColor,
          glowStrength: Number(nameGlowStrength) || 0,
          weight: Number(nameWeight) || 700,
        },
        vip: nameVip,
        enabled: nameEnabled,
        isNew: nameIsNew,
        newUntil: computeNewUntil(nameIsNew, nameNewDays),
      },
      nameEditId ? 'Animated name style updated.' : 'Animated name style published.',
    )
    if (res) resetNameForm()
  }

  function resetEffectForm() {
    setEffectEditId(null)
    setEffectLabel('')
    setEffectGroup('Portal')
    setEffectMode('preset')
    setEffectPreset('sparks')
    setEffectColorA('#b5f369')
    setEffectColorB('#38bdf8')
    setEffectDensity(45)
    setEffectSpeed(3)
    setEffectOpacity(0.8)
    setEffectAssetId('')
    setEffectVip(false)
    setEffectIsNew(true)
    setEffectNewDays(14)
    setEffectEnabled(true)
  }

  function editEffect(item: PortalItemRow) {
    setEffectEditId(item.id)
    setEffectLabel(item.label)
    setEffectGroup(item.group || 'Portal')
    const isAsset = item.config?.mode === 'asset' || Boolean(item.assetId)
    setEffectMode(isAsset ? 'asset' : 'preset')
    setEffectPreset(item.config?.preset || 'sparks')
    setEffectColorA(item.config?.colorA || '#b5f369')
    setEffectColorB(item.config?.colorB || '#38bdf8')
    setEffectDensity(Number(item.config?.density) || 45)
    setEffectSpeed(Number(item.config?.speed) || 3)
    setEffectOpacity(Number(item.config?.opacity) ?? 0.8)
    setEffectAssetId(item.assetId || '')
    setEffectVip(Boolean(item.vip))
    setEffectIsNew(Boolean(item.isNew))
    setEffectNewDays(inferExpiryDays(item.newUntil))
    setEffectEnabled(Boolean(item.enabled))
  }

  async function saveEffect(e: FormEvent) {
    e.preventDefault()
    if (!effectLabel.trim()) return
    const res = await onPortalOp(
      'portalItemSave',
      {
        ...(effectEditId ? { id: effectEditId } : {}),
        section: 'effect',
        label: effectLabel.trim(),
        groupName: effectGroup.trim() || 'Portal',
        config:
          effectMode === 'asset'
            ? { mode: 'asset', opacity: Number(effectOpacity) || 0.8 }
            : {
                mode: 'preset',
                preset: effectPreset,
                colorA: effectColorA,
                colorB: effectColorB,
                density: Number(effectDensity) || 45,
                speed: Number(effectSpeed) || 3,
                opacity: Number(effectOpacity) || 0.8,
              },
        assetId: effectMode === 'asset' ? effectAssetId : '',
        vip: effectVip,
        enabled: effectEnabled,
        isNew: effectIsNew,
        newUntil: computeNewUntil(effectIsNew, effectNewDays),
      },
      effectEditId ? 'Banner effect updated.' : 'Banner effect published.',
    )
    if (res) resetEffectForm()
  }

  function resetThemeForm() {
    setThemeEditId(null)
    setThemeLabel('')
    setThemeGroup('Portal')
    setThemeAccent('#b5f369')
    setThemeBase('#181b24')
    setCameraAssetId('')
    setThemeVip(false)
    setThemeIsNew(true)
    setThemeNewDays(14)
    setThemeEnabled(true)
  }

  function editThemeItem(item: PortalItemRow) {
    if (
      item.section === 'profileTheme' ||
      item.section === 'appTheme' ||
      item.section === 'cameraBackground'
    ) {
      setThemeSection(item.section)
    }
    setThemeEditId(item.id)
    setThemeLabel(item.label)
    setThemeGroup(item.group || 'Portal')
    setThemeAccent(item.config?.accent || '#b5f369')
    setThemeBase(item.config?.base || '#181b24')
    setCameraAssetId(item.assetId || '')
    setThemeVip(Boolean(item.vip))
    setThemeIsNew(Boolean(item.isNew))
    setThemeNewDays(inferExpiryDays(item.newUntil))
    setThemeEnabled(Boolean(item.enabled))
  }

  async function saveThemeItem(e: FormEvent) {
    e.preventDefault()
    if (!themeLabel.trim()) return
    const isCam = themeSection === 'cameraBackground'
    const res = await onPortalOp(
      'portalItemSave',
      {
        ...(themeEditId ? { id: themeEditId } : {}),
        section: themeSection,
        label: themeLabel.trim(),
        groupName: themeGroup.trim() || 'Portal',
        config: isCam ? { kind: 'image' } : { accent: themeAccent, base: themeBase },
        ...(isCam && cameraAssetId ? { assetId: cameraAssetId } : {}),
        vip: themeVip,
        enabled: themeEnabled,
        isNew: themeIsNew,
        newUntil: computeNewUntil(themeIsNew, themeNewDays),
      },
      themeEditId ? 'Item updated.' : 'Item published to Portal.',
    )
    if (res) resetThemeForm()
  }

  // ── Content & Extras save handlers ──
  async function saveAnnouncement(e: FormEvent) {
    e.preventDefault()
    if (!annTitle.trim()) return
    const res = await onPortalOp(
      'portalItemSave',
      {
        ...(annEditId ? { id: annEditId } : {}),
        section: 'announcement',
        label: annTitle.trim(),
        groupName: 'Portal',
        config: {
          title: annTitle.trim(),
          body: annBody.trim(),
          level: annLevel,
          dismissible: annDismissible,
        },
        vip: false,
        enabled: annEnabled,
        isNew: annLevel === 'new',
        newUntil: 0,
      },
      annEditId ? 'Announcement updated.' : 'Announcement published.',
    )
    if (res) {
      setAnnEditId(null)
      setAnnTitle('')
      setAnnBody('')
      setAnnLevel('new')
      setAnnDismissible(true)
      setAnnEnabled(true)
    }
  }

  async function savePatchNote(e: FormEvent) {
    e.preventDefault()
    if (!patchVersion.trim() || !patchTitle.trim()) return
    const cleaned = patchChanges
      .map((c) => ({ kind: c.kind, text: c.text.trim() }))
      .filter((c) => c.text.length > 0)
    const res = await onPortalOp(
      'portalItemSave',
      {
        ...(patchEditId ? { id: patchEditId } : {}),
        section: 'patchNote',
        label: `${patchVersion.trim()} · ${patchTitle.trim()}`.slice(0, 64),
        groupName: 'Portal',
        config: {
          version: patchVersion.trim(),
          date: patchDate.trim(),
          title: patchTitle.trim(),
          changes: cleaned,
        },
        vip: false,
        enabled: patchEnabled,
        isNew: patchIsNew,
        newUntil: patchIsNew ? Date.now() + 14 * DAY_MS : 0,
      },
      patchEditId ? 'Patch note updated.' : 'Patch note published.',
    )
    if (res) {
      setPatchEditId(null)
      setPatchVersion('')
      setPatchDate(new Date().toISOString().slice(0, 10))
      setPatchTitle('')
      setPatchChanges([{ kind: 'new', text: '' }])
      setPatchIsNew(true)
      setPatchEnabled(true)
    }
  }

  async function saveExpression(e: FormEvent) {
    e.preventDefault()
    if (!exprName.trim()) return
    const tags = exprTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
    const res = await onPortalOp(
      'portalItemSave',
      {
        ...(exprEditId ? { id: exprEditId } : {}),
        section: 'expression',
        label: exprName.trim(),
        groupName: exprKind,
        config: {
          kind: exprKind,
          name: exprName.trim(),
          tags,
        },
        ...(exprAssetId ? { assetId: exprAssetId } : {}),
        vip: exprVip,
        enabled: exprEnabled,
        isNew: exprIsNew,
        newUntil: computeNewUntil(exprIsNew, exprNewDays),
      },
      exprEditId ? 'Expression updated.' : 'Expression published.',
    )
    if (res) {
      setExprEditId(null)
      setExprKind('Stickers')
      setExprName('')
      setExprTags('')
      setExprAssetId('')
      setExprVip(false)
      setExprIsNew(true)
      setExprNewDays(14)
      setExprEnabled(true)
    }
  }

  async function saveGame(e: FormEvent) {
    e.preventDefault()
    if (!gameExe.trim() || !gameTitle.trim()) return
    const res = await onPortalOp(
      'portalItemSave',
      {
        ...(gameEditId ? { id: gameEditId } : {}),
        section: 'game',
        label: gameTitle.trim(),
        groupName: 'Games',
        config: {
          exe: gameExe.trim().toLowerCase(),
          title: gameTitle.trim(),
        },
        vip: false,
        enabled: gameEnabled,
        isNew: false,
        newUntil: 0,
      },
      gameEditId ? 'Recognized game updated.' : 'Recognized game published.',
    )
    if (res) {
      setGameEditId(null)
      setGameExe('')
      setGameTitle('')
      setGameEnabled(true)
    }
  }

  if (unsupported) {
    return (
      <div className="portal-tab">
        <section className="traffic-upgrade-banner">
          <ShieldAlert size={30} />
          <h2>Core server upgrade required for Lucid Portal</h2>
          <p>
            Your connected Lucid core server is running an older build that does not include Lucid Portal
            live publishing yet. Upgrade the core server first to manage launch phrases, frames, banners,
            animated names, themes, and live content.
          </p>
          {onUpgradeCore && (
            <button type="button" className="primary" onClick={onUpgradeCore}>
              Upgrade Core
            </button>
          )}
        </section>
      </div>
    )
  }

  const subtabs: { id: PortalSubTab; label: string; count: number; icon: typeof Sparkles }[] = [
    { id: 'launch', label: 'Launch Phrases', count: phrases.length, icon: Sparkles },
    { id: 'frame', label: 'Avatar Frames', count: frameItems.length, icon: CircleDot },
    { id: 'scene', label: 'Animated Banners', count: sceneItems.length, icon: ImageIcon },
    { id: 'nameStyle', label: 'Animated Names', count: nameItems.length, icon: Type },
    { id: 'effect', label: 'Banner Effects', count: effectItems.length, icon: Wand2 },
    { id: 'themes', label: 'Themes & Camera', count: themesCount, icon: Palette },
    { id: 'content', label: 'Content & Extras', count: contentCount, icon: Layers },
  ]

  const currentThemeItems =
    themeSection === 'profileTheme'
      ? profileThemeItems
      : themeSection === 'appTheme'
        ? appThemeItems
        : cameraBgItems

  return (
    <div className="portal-tab">
      <section className="portal-header-card">
        <div className="portal-header-top">
          <div className="portal-header-copy">
            <div className="portal-title-row">
              <h2>Lucid Portal</h2>
              <span className="portal-rev-pill" data-testid="portal-revision">
                Rev #{state?.revision ?? 0}
              </span>
              {state?.updatedAt ? (
                <small className="portal-updated-at">Updated {formatDateTime(state.updatedAt)}</small>
              ) : null}
            </div>
            <p>
              Publish launch phrases, profile frames, animated banners, animated names, themes, and more live
              to every Lucid client without an app update.
            </p>
          </div>
          <div className="portal-header-actions">
            <button type="button" disabled={busy} onClick={onRefresh}>
              <RefreshCw />
              {busy ? 'Syncing…' : 'Refresh'}
            </button>
          </div>
        </div>

        <div className="portal-subtabs" role="tablist" aria-label="Lucid Portal sections">
          {subtabs.map(({ id, label, count, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subtab === id}
              className={subtab === id ? 'active' : ''}
              onClick={() => {
                setSubtab(id)
                setLocalError('')
              }}
            >
              <Icon size={15} />
              <span>{label}</span>
              <span className="portal-chip">{count}</span>
            </button>
          ))}
        </div>
      </section>

      {localError && (
        <div className="alert" role="alert">
          {localError}
        </div>
      )}

      {/* ────────────────── SUB-TAB 1: LAUNCH PHRASES ────────────────── */}
      {subtab === 'launch' && (
        <div className="portal-stack">
          <section className="portal-card portal-settings-bar">
            <form className="portal-playback-form" onSubmit={savePlaybackSettings}>
              <div className="portal-playback-group">
                <span className="portal-field-label">Playback order</span>
                <div className="portal-segmented" role="group" aria-label="Phrase playback order">
                  <button
                    type="button"
                    aria-pressed={launchMode === 'random'}
                    className={launchMode === 'random' ? 'active' : ''}
                    onClick={() => setLaunchMode('random')}
                  >
                    <Shuffle size={14} />
                    Weighted Random
                  </button>
                  <button
                    type="button"
                    aria-pressed={launchMode === 'sequential'}
                    className={launchMode === 'sequential' ? 'active' : ''}
                    onClick={() => setLaunchMode('sequential')}
                  >
                    <ListOrdered size={14} />
                    Sequential Order
                  </button>
                </div>
              </div>

              <label className="portal-interval-field">
                <span>
                  <Clock size={13} /> Rotation interval (ms)
                </span>
                <input
                  type="number"
                  aria-label="Rotation interval ms"
                  min={600}
                  max={15000}
                  step={100}
                  value={intervalMs}
                  onChange={(e) => setIntervalMs(Number(e.target.value))}
                />
              </label>

              <div className="portal-playback-actions">
                <button type="submit" className="primary" disabled={busy}>
                  <Check size={15} />
                  Save playback settings
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void onPortalOp(
                      'portalPhraseResetDefaults',
                      { replaceAll: false },
                      'Default launch phrases restored.',
                    )
                  }
                >
                  <RotateCcw size={15} />
                  Restore default phrases
                </button>
              </div>
            </form>
          </section>

          <section className="portal-card">
            <div className="portal-card-head">
              <div>
                <h3>Add Launch Phrase</h3>
                <small>
                  Supports English and Persian text. Higher weight increases selection probability in Weighted
                  Random mode.
                </small>
              </div>
              <span className="portal-chance-pill" data-testid="new-phrase-chance">
                Chance: {newPhraseChance}%
              </span>
            </div>

            <form className="portal-add-phrase-form" onSubmit={addPhrase}>
              <label className="portal-grow">
                Phrase text (English or Persian)
                <input
                  dir="auto"
                  required
                  maxLength={80}
                  aria-label="New phrase text"
                  placeholder="e.g. Lucid by moonlight · شب‌های لوسید"
                  value={newPhraseText}
                  onChange={(e) => setNewPhraseText(e.target.value)}
                />
              </label>

              <div className="portal-weight-picker">
                <label>
                  Weight / Chance (1–100)
                  <div className="portal-weight-controls">
                    <input
                      type="range"
                      min={1}
                      max={100}
                      aria-label="New phrase weight slider"
                      value={newPhraseWeight}
                      onChange={(e) => setNewPhraseWeight(Number(e.target.value))}
                    />
                    <input
                      type="number"
                      min={1}
                      max={100}
                      aria-label="New phrase weight"
                      value={newPhraseWeight}
                      onChange={(e) => setNewPhraseWeight(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
                    />
                  </div>
                </label>
              </div>

              <label className="check portal-inline-check">
                <input
                  type="checkbox"
                  checked={newPhraseIsNew}
                  onChange={(e) => setNewPhraseIsNew(e.target.checked)}
                />
                Mark NEW
              </label>

              <button type="submit" className="primary" disabled={busy || !newPhraseText.trim()}>
                <Plus size={15} />
                Add phrase
              </button>
            </form>
          </section>

          <section className="portal-card">
            <div className="portal-card-head">
              <div>
                <h3>All Launch Phrases ({filteredPhrases.length} / {phrases.length})</h3>
                <small>
                  {phrases.filter((p) => p.enabled).length} active · Total active weight: {totalActiveWeight}
                </small>
              </div>
              <div className="portal-list-controls">
                <div className="app-search-box portal-search">
                  <Search size={15} />
                  <input
                    aria-label="Search phrases"
                    placeholder="Search phrases…"
                    value={phraseQuery}
                    onChange={(e) => setPhraseQuery(e.target.value)}
                  />
                </div>
                <div className="portal-filter-pills">
                  {(['all', 'enabled', 'disabled', 'new'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      className={phraseFilter === f ? 'active' : ''}
                      onClick={() => setPhraseFilter(f)}
                    >
                      {f === 'all' ? 'All' : f === 'enabled' ? 'Enabled' : f === 'disabled' ? 'Disabled' : 'NEW'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredPhrases.length === 0 ? (
              <div className="empty">No launch phrases match your filter.</div>
            ) : (
              <div className="portal-phrase-list">
                {filteredPhrases.map((p) => {
                  const fullIdx = phrases.findIndex((x) => x.id === p.id)
                  const chanceNum =
                    p.enabled && totalActiveWeight > 0
                      ? (Math.max(1, Number(p.weight) || 1) / totalActiveWeight) * 100
                      : 0
                  const chanceStr = chanceNum.toFixed(1) + '%'
                  const isEditing = editingPhraseId === p.id
                  const draftW = inlineWeights[p.id] ?? p.weight
                  const canReorder = !phraseQuery.trim() && phraseFilter === 'all'

                  return (
                    <div
                      key={p.id}
                      data-phrase-id={p.id}
                      className={'portal-phrase-row' + (!p.enabled ? ' disabled' : '')}
                    >
                      <span className="portal-order-badge">#{fullIdx + 1}</span>

                      {isEditing ? (
                        <div className="portal-phrase-edit-inline">
                          <input
                            dir="auto"
                            maxLength={80}
                            aria-label="Edit phrase text"
                            value={editPhraseText}
                            onChange={(e) => setEditPhraseText(e.target.value)}
                          />
                          <input
                            type="number"
                            min={1}
                            max={100}
                            aria-label="Edit phrase weight"
                            value={editPhraseWeight}
                            onChange={(e) =>
                              setEditPhraseWeight(Math.max(1, Math.min(100, Number(e.target.value) || 1)))
                            }
                          />
                          <label className="check">
                            <input
                              type="checkbox"
                              checked={editPhraseIsNew}
                              onChange={(e) => setEditPhraseIsNew(e.target.checked)}
                            />
                            NEW
                          </label>
                          <button
                            type="button"
                            className="primary"
                            disabled={busy || !editPhraseText.trim()}
                            onClick={() => void saveEditedPhrase(p)}
                          >
                            <Check size={14} />
                            Save
                          </button>
                          <button type="button" onClick={() => setEditingPhraseId(null)}>
                            <X size={14} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="portal-phrase-text-col">
                            <div className="portal-phrase-title-line">
                              <strong dir="auto">{p.text}</strong>
                              {p.isNew && <span className="portal-new-pill">NEW</span>}
                              {!p.enabled && <span className="portal-muted-pill">Disabled</span>}
                            </div>
                            <div className="portal-chance-meter">
                              <span className="portal-chance-track">
                                <i style={{ width: `${Math.min(100, chanceNum * 2.5)}%` }} />
                              </span>
                              <small data-phrase-chance={p.id}>{chanceStr}</small>
                            </div>
                          </div>

                          <div className="portal-phrase-weight-col">
                            <input
                              type="number"
                              min={1}
                              max={100}
                              aria-label={`Weight for ${p.text}`}
                              value={draftW}
                              onChange={(e) =>
                                setInlineWeights((prev) => ({
                                  ...prev,
                                  [p.id]: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                                }))
                              }
                              onBlur={() => void saveInlineWeight(p, draftW)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  void saveInlineWeight(p, draftW)
                                }
                              }}
                            />
                            {draftW !== p.weight && (
                              <button
                                type="button"
                                className="primary portal-mini-btn"
                                disabled={busy}
                                title="Apply weight"
                                onClick={() => void saveInlineWeight(p, draftW)}
                              >
                                <Check size={13} />
                              </button>
                            )}
                          </div>

                          <div className="portal-phrase-actions">
                            <button
                              type="button"
                              className="portal-icon-btn"
                              aria-label={`Move up ${p.text}`}
                              title={canReorder ? 'Move up' : 'Clear search/filter to reorder'}
                              disabled={busy || !canReorder || fullIdx <= 0}
                              onClick={() => void movePhrase(p.id, -1)}
                            >
                              <ArrowUp size={14} />
                            </button>
                            <button
                              type="button"
                              className="portal-icon-btn"
                              aria-label={`Move down ${p.text}`}
                              title={canReorder ? 'Move down' : 'Clear search/filter to reorder'}
                              disabled={busy || !canReorder || fullIdx >= phrases.length - 1}
                              onClick={() => void movePhrase(p.id, 1)}
                            >
                              <ArrowDown size={14} />
                            </button>
                            <button
                              type="button"
                              className="portal-icon-btn"
                              aria-label={`Edit ${p.text}`}
                              title="Edit phrase"
                              disabled={busy}
                              onClick={() => {
                                setEditingPhraseId(p.id)
                                setEditPhraseText(p.text)
                                setEditPhraseWeight(p.weight)
                                setEditPhraseIsNew(p.isNew)
                              }}
                            >
                              <Edit3 size={14} />
                            </button>
                            <button
                              type="button"
                              className="portal-icon-btn"
                              aria-label={`${p.enabled ? 'Disable' : 'Enable'} ${p.text}`}
                              title={p.enabled ? 'Disable phrase' : 'Enable phrase'}
                              disabled={busy}
                              onClick={() =>
                                void onPortalOp(
                                  'portalPhraseSave',
                                  {
                                    id: p.id,
                                    text: p.text,
                                    weight: p.weight,
                                    sortOrder: p.sortOrder,
                                    enabled: !p.enabled,
                                    isNew: p.isNew,
                                  },
                                  p.enabled ? 'Phrase disabled.' : 'Phrase enabled.',
                                )
                              }
                            >
                              {p.enabled ? <Eye size={14} /> : <EyeOff size={14} />}
                            </button>
                            <button
                              type="button"
                              className="portal-icon-btn danger"
                              aria-label={`Delete ${p.text}`}
                              title="Delete phrase"
                              disabled={busy}
                              onClick={() =>
                                onConfirmPortalOp(
                                  `Delete launch phrase "${p.text}"?`,
                                  'portalPhraseDelete',
                                  { id: p.id },
                                )
                              }
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ────────────────── SUB-TAB 2: AVATAR FRAMES ────────────────── */}
      {subtab === 'frame' && (
        <div className="portal-stack">
          <section className="portal-card">
            <div className="portal-card-head">
              <div>
                <h3>{frameEditId ? 'Edit Avatar Frame' : 'Create Avatar Frame'}</h3>
                <small>
                  Design an animated template frame or upload a custom PNG / WebP / GIF / SVG frame overlay.
                </small>
              </div>
              {frameEditId && (
                <button type="button" onClick={resetFrameForm}>
                  Cancel edit
                </button>
              )}
            </div>

            <div className="portal-studio-split">
              <div className="portal-preview-box">
                <span className="portal-preview-label">Live Circular Avatar Preview</span>
                <FramePreview
                  mode={frameMode}
                  template={frameTemplate}
                  low={frameLow}
                  mid={frameMid}
                  bright={frameBright}
                  speed={frameSpeed}
                  assetSrc={resolveAssetSrc(frameAssetId, undefined, assetPreviews)}
                  isNew={frameIsNew}
                  vip={frameVip}
                />
                <small className="portal-preview-caption">
                  {frameLabel.trim() || 'Untitled Frame'} · {frameGroup.trim() || 'Portal'}
                </small>
              </div>

              <form className="portal-form" onSubmit={saveFrame}>
                <div className="portal-form-grid">
                  <label>
                    Frame label
                    <input
                      required
                      aria-label="Frame label"
                      maxLength={48}
                      placeholder="e.g. Solar Halo"
                      value={frameLabel}
                      onChange={(e) => setFrameLabel(e.target.value)}
                    />
                  </label>
                  <label>
                    Group
                    <input
                      list="portal-frame-groups"
                      aria-label="Frame group"
                      maxLength={32}
                      value={frameGroup}
                      onChange={(e) => setFrameGroup(e.target.value)}
                      placeholder="Portal"
                    />
                    <datalist id="portal-frame-groups">
                      {FRAME_GROUPS.map((g) => (
                        <option key={g} value={g} />
                      ))}
                    </datalist>
                  </label>
                </div>

                <div className="portal-mode-bar">
                  <span className="portal-field-label">Source mode</span>
                  <div className="portal-segmented">
                    <button
                      type="button"
                      aria-pressed={frameMode === 'template'}
                      className={frameMode === 'template' ? 'active' : ''}
                      onClick={() => setFrameMode('template')}
                    >
                      Animated Template
                    </button>
                    <button
                      type="button"
                      aria-pressed={frameMode === 'asset'}
                      className={frameMode === 'asset' ? 'active' : ''}
                      onClick={() => setFrameMode('asset')}
                    >
                      <Upload size={14} />
                      Upload Image / SVG / WebP / GIF
                    </button>
                  </div>
                </div>

                {frameMode === 'template' ? (
                  <>
                    <div className="portal-form-grid">
                      <label>
                        Template
                        <select
                          aria-label="Frame template"
                          value={frameTemplate}
                          onChange={(e) => setFrameTemplate(e.target.value)}
                        >
                          {FRAME_TEMPLATES.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Speed (seconds)
                        <input
                          type="number"
                          aria-label="Frame speed"
                          min={1}
                          max={20}
                          step={0.5}
                          value={frameSpeed}
                          onChange={(e) => setFrameSpeed(Number(e.target.value) || 5)}
                        />
                      </label>
                    </div>
                    <div className="portal-color-grid three">
                      <ColorInput label="Low color" value={frameLow} onChange={setFrameLow} />
                      <ColorInput label="Mid color" value={frameMid} onChange={setFrameMid} />
                      <ColorInput label="Bright color" value={frameBright} onChange={setFrameBright} />
                    </div>
                  </>
                ) : (
                  <div className="portal-upload-box">
                    <label className="portal-file-input">
                      <span>Upload frame asset (PNG, WebP, GIF, SVG)</span>
                      <input
                        type="file"
                        accept="image/png,image/webp,image/gif,image/svg+xml"
                        disabled={busy || uploadingField === 'frame'}
                        onChange={(e) => void handleAssetUpload('frame', e, setFrameAssetId)}
                      />
                    </label>
                    {uploadingField === 'frame' && <small>Uploading asset…</small>}
                    {frameAssetId && (
                      <small className="good">Asset ready · ID: {frameAssetId}</small>
                    )}
                  </div>
                )}

                <div className="portal-flags-row">
                  <label className="check">
                    <input
                      type="checkbox"
                      aria-label="Frame VIP"
                      checked={frameVip}
                      onChange={(e) => setFrameVip(e.target.checked)}
                    />
                    VIP only
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      aria-label="Frame NEW badge"
                      checked={frameIsNew}
                      onChange={(e) => setFrameIsNew(e.target.checked)}
                    />
                    NEW badge
                  </label>
                  {frameIsNew && (
                    <label className="portal-inline-select">
                      <span>NEW auto-expiry</span>
                      <select
                        aria-label="Frame NEW expiry"
                        value={frameNewDays}
                        onChange={(e) => setFrameNewDays(Number(e.target.value))}
                      >
                        {NEW_EXPIRY_OPTIONS.map((o) => (
                          <option key={o.days} value={o.days}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="check">
                    <input
                      type="checkbox"
                      aria-label="Frame enabled"
                      checked={frameEnabled}
                      onChange={(e) => setFrameEnabled(e.target.checked)}
                    />
                    Enabled
                  </label>
                </div>

                <div className="row">
                  <button
                    type="submit"
                    className="primary"
                    disabled={busy || !frameLabel.trim() || (frameMode === 'asset' && !frameAssetId)}
                  >
                    <Check size={15} />
                    {frameEditId ? 'Update frame' : 'Publish frame'}
                  </button>
                </div>
              </form>
            </div>
          </section>

          <section className="portal-card">
            <div className="portal-card-head">
              <h3>Published Avatar Frames ({frameItems.length})</h3>
            </div>
            {frameItems.length === 0 ? (
              <div className="empty">No Portal avatar frames published yet.</div>
            ) : (
              <div className="portal-item-grid">
                {frameItems.map((item) => {
                  const isAsset = item.config?.mode === 'asset' || Boolean(item.assetId)
                  return (
                    <article
                      key={item.id}
                      data-portal-item={item.id}
                      className={'portal-item-card' + (!item.enabled ? ' disabled' : '')}
                    >
                      <FramePreview
                        compact
                        mode={isAsset ? 'asset' : 'template'}
                        template={item.config?.template || 'orbit-ring'}
                        low={item.config?.low || '#2dd4bf'}
                        mid={item.config?.mid || '#a855f7'}
                        bright={item.config?.bright || '#facc15'}
                        speed={Number(item.config?.speed) || 5}
                        assetSrc={resolveAssetSrc(item.assetId, item.assetUrl, assetPreviews)}
                        isNew={item.isNew}
                        vip={item.vip}
                      />
                      <div className="portal-item-meta">
                        <strong>{item.label}</strong>
                        <small>
                          {item.group || 'Portal'} ·{' '}
                          {isAsset ? 'Uploaded asset' : item.config?.template || 'orbit-ring'}
                        </small>
                      </div>
                      <div className="portal-item-pills">
                        <button
                          type="button"
                          className={'portal-new-toggle' + (item.isNew ? ' on' : '')}
                          aria-pressed={item.isNew}
                          disabled={busy}
                          onClick={() => void toggleItemNew(item)}
                        >
                          {item.isNew ? formatExpiry(item) : '+ NEW'}
                        </button>
                        {item.vip && (
                          <span className="portal-vip-pill">
                            <Crown size={10} />
                            VIP
                          </span>
                        )}
                        {!item.enabled && <span className="portal-muted-pill">Disabled</span>}
                      </div>
                      <div className="portal-item-actions">
                        <button type="button" disabled={busy} onClick={() => editFrame(item)}>
                          <Edit3 size={13} />
                          Edit
                        </button>
                        <button type="button" disabled={busy} onClick={() => void toggleItemEnabled(item)}>
                          {item.enabled ? <EyeOff size={13} /> : <Eye size={13} />}
                          {item.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button type="button" className="danger" disabled={busy} onClick={() => deleteItem(item)}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ────────────────── SUB-TAB 3: ANIMATED BANNERS ────────────────── */}
      {subtab === 'scene' && (
        <div className="portal-stack">
          <section className="portal-card">
            <div className="portal-card-head">
              <div>
                <h3>{bannerEditId ? 'Edit Animated Banner' : 'Create Animated Banner'}</h3>
                <small>
                  Build a GPU-light CSS animated banner template or upload an animated WebP / GIF / PNG / SVG.
                </small>
              </div>
              {bannerEditId && (
                <button type="button" onClick={resetBannerForm}>
                  Cancel edit
                </button>
              )}
            </div>

            <div className="portal-studio-split wide-preview">
              <div className="portal-preview-box">
                <span className="portal-preview-label">Live Wide Banner Preview</span>
                <BannerPreview
                  mode={bannerMode}
                  template={bannerTemplate}
                  colorA={bannerColorA}
                  colorB={bannerColorB}
                  colorC={bannerColorC}
                  angle={bannerAngle}
                  speed={bannerSpeed}
                  assetSrc={resolveAssetSrc(bannerAssetId, undefined, assetPreviews)}
                  isNew={bannerIsNew}
                  vip={bannerVip}
                />
                <small className="portal-preview-caption">
                  {bannerLabel.trim() || 'Untitled Banner'} · {bannerGroup.trim() || 'Portal'}
                </small>
              </div>

              <form className="portal-form" onSubmit={saveBanner}>
                <div className="portal-form-grid">
                  <label>
                    Banner label
                    <input
                      required
                      aria-label="Banner label"
                      maxLength={48}
                      placeholder="e.g. Midnight Aurora"
                      value={bannerLabel}
                      onChange={(e) => setBannerLabel(e.target.value)}
                    />
                  </label>
                  <label>
                    Group
                    <input
                      list="portal-banner-groups"
                      aria-label="Banner group"
                      maxLength={32}
                      value={bannerGroup}
                      onChange={(e) => setBannerGroup(e.target.value)}
                    />
                    <datalist id="portal-banner-groups">
                      {BANNER_GROUPS.map((g) => (
                        <option key={g} value={g} />
                      ))}
                    </datalist>
                  </label>
                </div>

                <div className="portal-mode-bar">
                  <span className="portal-field-label">Source mode</span>
                  <div className="portal-segmented">
                    <button
                      type="button"
                      aria-pressed={bannerMode === 'template'}
                      className={bannerMode === 'template' ? 'active' : ''}
                      onClick={() => setBannerMode('template')}
                    >
                      Animated Template
                    </button>
                    <button
                      type="button"
                      aria-pressed={bannerMode === 'asset'}
                      className={bannerMode === 'asset' ? 'active' : ''}
                      onClick={() => setBannerMode('asset')}
                    >
                      <Upload size={14} />
                      Upload WebP / GIF / PNG / JPEG / SVG
                    </button>
                  </div>
                </div>

                {bannerMode === 'template' ? (
                  <>
                    <div className="portal-form-grid three">
                      <label>
                        Template
                        <select
                          aria-label="Banner template"
                          value={bannerTemplate}
                          onChange={(e) => setBannerTemplate(e.target.value)}
                        >
                          {BANNER_TEMPLATES.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Angle (0–360°)
                        <input
                          type="number"
                          aria-label="Banner angle"
                          min={0}
                          max={360}
                          value={bannerAngle}
                          onChange={(e) => setBannerAngle(Number(e.target.value) || 0)}
                        />
                      </label>
                      <label>
                        Speed (seconds)
                        <input
                          type="number"
                          aria-label="Banner speed"
                          min={2}
                          max={30}
                          step={0.5}
                          value={bannerSpeed}
                          onChange={(e) => setBannerSpeed(Number(e.target.value) || 10)}
                        />
                      </label>
                    </div>
                    <div className="portal-color-grid three">
                      <ColorInput label="Color A" value={bannerColorA} onChange={setBannerColorA} />
                      <ColorInput label="Color B" value={bannerColorB} onChange={setBannerColorB} />
                      <ColorInput label="Color C" value={bannerColorC} onChange={setBannerColorC} />
                    </div>
                  </>
                ) : (
                  <div className="portal-upload-box">
                    <label className="portal-file-input">
                      <span>Upload banner media (WebP, GIF, PNG, JPEG, SVG)</span>
                      <input
                        type="file"
                        accept="image/webp,image/gif,image/png,image/jpeg,image/svg+xml"
                        disabled={busy || uploadingField === 'banner'}
                        onChange={(e) => void handleAssetUpload('banner', e, setBannerAssetId)}
                      />
                    </label>
                    {uploadingField === 'banner' && <small>Uploading banner…</small>}
                    {bannerAssetId && <small className="good">Asset ready · ID: {bannerAssetId}</small>}
                  </div>
                )}

                <div className="portal-flags-row">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={bannerVip}
                      onChange={(e) => setBannerVip(e.target.checked)}
                    />
                    VIP only
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={bannerIsNew}
                      onChange={(e) => setBannerIsNew(e.target.checked)}
                    />
                    NEW badge
                  </label>
                  {bannerIsNew && (
                    <label className="portal-inline-select">
                      <span>NEW auto-expiry</span>
                      <select
                        value={bannerNewDays}
                        onChange={(e) => setBannerNewDays(Number(e.target.value))}
                      >
                        {NEW_EXPIRY_OPTIONS.map((o) => (
                          <option key={o.days} value={o.days}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={bannerEnabled}
                      onChange={(e) => setBannerEnabled(e.target.checked)}
                    />
                    Enabled
                  </label>
                </div>

                <div className="row">
                  <button
                    type="submit"
                    className="primary"
                    disabled={busy || !bannerLabel.trim() || (bannerMode === 'asset' && !bannerAssetId)}
                  >
                    <Check size={15} />
                    {bannerEditId ? 'Update banner' : 'Publish banner'}
                  </button>
                </div>
              </form>
            </div>
          </section>

          <section className="portal-card">
            <div className="portal-card-head">
              <h3>Published Animated Banners ({sceneItems.length})</h3>
            </div>
            {sceneItems.length === 0 ? (
              <div className="empty">No Portal banners published yet.</div>
            ) : (
              <div className="portal-item-grid two-col">
                {sceneItems.map((item) => {
                  const isAsset = item.config?.mode === 'asset' || Boolean(item.assetId)
                  return (
                    <article
                      key={item.id}
                      data-portal-item={item.id}
                      className={'portal-item-card' + (!item.enabled ? ' disabled' : '')}
                    >
                      <BannerPreview
                        compact
                        mode={isAsset ? 'asset' : 'template'}
                        template={item.config?.template || 'aurora-ribbons'}
                        colorA={item.config?.colorA || '#172554'}
                        colorB={item.config?.colorB || '#0ea5e9'}
                        colorC={item.config?.colorC || '#a855f7'}
                        angle={Number(item.config?.angle) ?? 135}
                        speed={Number(item.config?.speed) || 10}
                        assetSrc={resolveAssetSrc(item.assetId, item.assetUrl, assetPreviews)}
                        isNew={item.isNew}
                        vip={item.vip}
                      />
                      <div className="portal-item-meta">
                        <strong>{item.label}</strong>
                        <small>
                          {item.group || 'Portal'} ·{' '}
                          {isAsset ? 'Uploaded asset' : item.config?.template || 'aurora-ribbons'}
                        </small>
                      </div>
                      <div className="portal-item-pills">
                        <button
                          type="button"
                          className={'portal-new-toggle' + (item.isNew ? ' on' : '')}
                          aria-pressed={item.isNew}
                          disabled={busy}
                          onClick={() => void toggleItemNew(item)}
                        >
                          {item.isNew ? formatExpiry(item) : '+ NEW'}
                        </button>
                        {item.vip && (
                          <span className="portal-vip-pill">
                            <Crown size={10} />
                            VIP
                          </span>
                        )}
                        {!item.enabled && <span className="portal-muted-pill">Disabled</span>}
                      </div>
                      <div className="portal-item-actions">
                        <button type="button" disabled={busy} onClick={() => editBanner(item)}>
                          <Edit3 size={13} />
                          Edit
                        </button>
                        <button type="button" disabled={busy} onClick={() => void toggleItemEnabled(item)}>
                          {item.enabled ? <EyeOff size={13} /> : <Eye size={13} />}
                          {item.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button type="button" className="danger" disabled={busy} onClick={() => deleteItem(item)}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ────────────────── SUB-TAB 4: ANIMATED NAMES ────────────────── */}
      {subtab === 'nameStyle' && (
        <div className="portal-stack">
          <section className="portal-card">
            <div className="portal-card-head">
              <div>
                <h3>{nameEditId ? 'Edit Animated Name Style' : 'Create Animated Name Style'}</h3>
                <small>
                  Preview English and Persian ligatures side-by-side before publishing live to clients.
                </small>
              </div>
              {nameEditId && (
                <button type="button" onClick={resetNameForm}>
                  Cancel edit
                </button>
              )}
            </div>

            <div className="portal-studio-split wide-preview">
              <div className="portal-preview-box">
                <span className="portal-preview-label">Live Animated Name Preview (EN &amp; FA)</span>
                <NameStylePreview
                  colors={[nameC1, nameC2, nameC3]}
                  angle={nameAngle}
                  animation={nameAnimation}
                  speed={nameSpeed}
                  glowColor={nameGlowColor}
                  glowStrength={nameGlowStrength}
                  weight={nameWeight}
                />
                <div className="portal-preview-badges inline">
                  {nameIsNew && <span className="portal-new-pill">NEW</span>}
                  {nameVip && (
                    <span className="portal-vip-pill">
                      <Crown size={10} />
                      VIP
                    </span>
                  )}
                  <small>{nameAnimation} · {nameSpeed}s · weight {nameWeight}</small>
                </div>
              </div>

              <form className="portal-form" onSubmit={saveNameStyle}>
                <div className="portal-form-grid">
                  <label>
                    Name style label
                    <input
                      required
                      aria-label="Name style label"
                      maxLength={48}
                      placeholder="e.g. Prism Pulse"
                      value={nameLabel}
                      onChange={(e) => setNameLabel(e.target.value)}
                    />
                  </label>
                  <label>
                    Group
                    <input
                      list="portal-name-groups"
                      aria-label="Name style group"
                      maxLength={32}
                      value={nameGroup}
                      onChange={(e) => setNameGroup(e.target.value)}
                    />
                    <datalist id="portal-name-groups">
                      {NAME_GROUPS.map((g) => (
                        <option key={g} value={g} />
                      ))}
                    </datalist>
                  </label>
                </div>

                <div className="portal-color-grid three">
                  <ColorInput label="Gradient color 1" value={nameC1} onChange={setNameC1} />
                  <ColorInput label="Gradient color 2" value={nameC2} onChange={setNameC2} />
                  <ColorInput label="Gradient color 3" value={nameC3} onChange={setNameC3} />
                </div>

                <div className="portal-form-grid four">
                  <label>
                    Animation preset
                    <select
                      aria-label="Name animation"
                      value={nameAnimation}
                      onChange={(e) => setNameAnimation(e.target.value)}
                    >
                      {NAME_ANIMATIONS.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Angle (0–360°)
                    <input
                      type="number"
                      aria-label="Name gradient angle"
                      min={0}
                      max={360}
                      value={nameAngle}
                      onChange={(e) => setNameAngle(Number(e.target.value) || 0)}
                    />
                  </label>
                  <label>
                    Speed (s)
                    <input
                      type="number"
                      aria-label="Name animation speed"
                      min={0.5}
                      max={20}
                      step={0.5}
                      value={nameSpeed}
                      onChange={(e) => setNameSpeed(Number(e.target.value) || 4)}
                    />
                  </label>
                  <label>
                    Font weight
                    <select
                      aria-label="Name font weight"
                      value={nameWeight}
                      onChange={(e) => setNameWeight(Number(e.target.value))}
                    >
                      <option value={600}>600 (Semibold)</option>
                      <option value={700}>700 (Bold)</option>
                      <option value={800}>800 (Extrabold)</option>
                    </select>
                  </label>
                </div>

                <div className="portal-form-grid">
                  <ColorInput label="Glow color" value={nameGlowColor} onChange={setNameGlowColor} />
                  <label>
                    Glow strength ({nameGlowStrength}px)
                    <div className="portal-weight-controls">
                      <input
                        type="range"
                        min={0}
                        max={24}
                        aria-label="Glow strength"
                        value={nameGlowStrength}
                        onChange={(e) => setNameGlowStrength(Number(e.target.value))}
                      />
                      <input
                        type="number"
                        min={0}
                        max={24}
                        value={nameGlowStrength}
                        onChange={(e) =>
                          setNameGlowStrength(Math.max(0, Math.min(24, Number(e.target.value) || 0)))
                        }
                      />
                    </div>
                  </label>
                </div>

                <div className="portal-flags-row">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={nameVip}
                      onChange={(e) => setNameVip(e.target.checked)}
                    />
                    VIP only
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={nameIsNew}
                      onChange={(e) => setNameIsNew(e.target.checked)}
                    />
                    NEW badge
                  </label>
                  {nameIsNew && (
                    <label className="portal-inline-select">
                      <span>NEW auto-expiry</span>
                      <select
                        value={nameNewDays}
                        onChange={(e) => setNameNewDays(Number(e.target.value))}
                      >
                        {NEW_EXPIRY_OPTIONS.map((o) => (
                          <option key={o.days} value={o.days}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={nameEnabled}
                      onChange={(e) => setNameEnabled(e.target.checked)}
                    />
                    Enabled
                  </label>
                </div>

                <div className="row">
                  <button type="submit" className="primary" disabled={busy || !nameLabel.trim()}>
                    <Check size={15} />
                    {nameEditId ? 'Update name style' : 'Publish name style'}
                  </button>
                </div>
              </form>
            </div>
          </section>

          <section className="portal-card">
            <div className="portal-card-head">
              <h3>Published Animated Name Styles ({nameItems.length})</h3>
            </div>
            {nameItems.length === 0 ? (
              <div className="empty">No Portal animated name styles published yet.</div>
            ) : (
              <div className="portal-item-grid two-col">
                {nameItems.map((item) => {
                  const cols = Array.isArray(item.config?.colors)
                    ? (item.config.colors as string[])
                    : ['#b5f369', '#38bdf8', '#c084fc']
                  return (
                    <article
                      key={item.id}
                      data-portal-item={item.id}
                      className={'portal-item-card' + (!item.enabled ? ' disabled' : '')}
                    >
                      <NameStylePreview
                        compact
                        colors={[cols[0] || '#b5f369', cols[1] || '#38bdf8', cols[2] || '#c084fc']}
                        angle={Number(item.config?.angle) ?? 90}
                        animation={item.config?.animation || 'flow'}
                        speed={Number(item.config?.speed) || 4}
                        glowColor={item.config?.glowColor || cols[1] || '#38bdf8'}
                        glowStrength={Number(item.config?.glowStrength) ?? 10}
                        weight={Number(item.config?.weight) || 700}
                      />
                      <div className="portal-item-meta">
                        <strong>{item.label}</strong>
                        <small>
                          {item.group || 'Portal'} · {item.config?.animation || 'flow'}
                        </small>
                      </div>
                      <div className="portal-item-pills">
                        <button
                          type="button"
                          className={'portal-new-toggle' + (item.isNew ? ' on' : '')}
                          aria-pressed={item.isNew}
                          disabled={busy}
                          onClick={() => void toggleItemNew(item)}
                        >
                          {item.isNew ? formatExpiry(item) : '+ NEW'}
                        </button>
                        {item.vip && (
                          <span className="portal-vip-pill">
                            <Crown size={10} />
                            VIP
                          </span>
                        )}
                        {!item.enabled && <span className="portal-muted-pill">Disabled</span>}
                      </div>
                      <div className="portal-item-actions">
                        <button type="button" disabled={busy} onClick={() => editNameStyle(item)}>
                          <Edit3 size={13} />
                          Edit
                        </button>
                        <button type="button" disabled={busy} onClick={() => void toggleItemEnabled(item)}>
                          {item.enabled ? <EyeOff size={13} /> : <Eye size={13} />}
                          {item.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button type="button" className="danger" disabled={busy} onClick={() => deleteItem(item)}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ────────────────── SUB-TAB 5: BANNER EFFECTS ────────────────── */}
      {subtab === 'effect' && (
        <div className="portal-stack">
          <section className="portal-card">
            <div className="portal-card-head">
              <div>
                <h3>{effectEditId ? 'Edit Banner Effect' : 'Create Banner Effect'}</h3>
                <small>
                  Overlay animated particle presets or transparent PNG / WebP / GIF / SVG effects over profile
                  banners.
                </small>
              </div>
              {effectEditId && (
                <button type="button" onClick={resetEffectForm}>
                  Cancel edit
                </button>
              )}
            </div>

            <div className="portal-studio-split wide-preview">
              <div className="portal-preview-box">
                <span className="portal-preview-label">Live Effect Overlay Preview</span>
                <EffectPreview
                  mode={effectMode}
                  preset={effectPreset}
                  colorA={effectColorA}
                  colorB={effectColorB}
                  density={effectDensity}
                  speed={effectSpeed}
                  opacity={effectOpacity}
                  assetSrc={resolveAssetSrc(effectAssetId, undefined, assetPreviews)}
                />
                <small className="portal-preview-caption">
                  {effectLabel.trim() || 'Untitled Effect'} ·{' '}
                  {effectMode === 'asset' ? 'Transparent Upload' : effectPreset}
                </small>
              </div>

              <form className="portal-form" onSubmit={saveEffect}>
                <div className="portal-form-grid">
                  <label>
                    Effect label
                    <input
                      required
                      aria-label="Effect label"
                      maxLength={48}
                      placeholder="e.g. Ember Drift"
                      value={effectLabel}
                      onChange={(e) => setEffectLabel(e.target.value)}
                    />
                  </label>
                  <label>
                    Group
                    <input
                      list="portal-effect-groups"
                      aria-label="Effect group"
                      maxLength={32}
                      value={effectGroup}
                      onChange={(e) => setEffectGroup(e.target.value)}
                    />
                    <datalist id="portal-effect-groups">
                      {EFFECT_GROUPS.map((g) => (
                        <option key={g} value={g} />
                      ))}
                    </datalist>
                  </label>
                </div>

                <div className="portal-mode-bar">
                  <span className="portal-field-label">Source mode</span>
                  <div className="portal-segmented">
                    <button
                      type="button"
                      aria-pressed={effectMode === 'preset'}
                      className={effectMode === 'preset' ? 'active' : ''}
                      onClick={() => setEffectMode('preset')}
                    >
                      Particle Preset
                    </button>
                    <button
                      type="button"
                      aria-pressed={effectMode === 'asset'}
                      className={effectMode === 'asset' ? 'active' : ''}
                      onClick={() => setEffectMode('asset')}
                    >
                      <Upload size={14} />
                      Transparent Image Upload
                    </button>
                  </div>
                </div>

                {effectMode === 'preset' ? (
                  <>
                    <div className="portal-form-grid four">
                      <label>
                        Particle preset
                        <select
                          aria-label="Effect preset"
                          value={effectPreset}
                          onChange={(e) => setEffectPreset(e.target.value)}
                        >
                          {EFFECT_PRESETS.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Density ({effectDensity})
                        <input
                          type="number"
                          min={10}
                          max={100}
                          value={effectDensity}
                          onChange={(e) => setEffectDensity(Number(e.target.value) || 45)}
                        />
                      </label>
                      <label>
                        Speed ({effectSpeed})
                        <input
                          type="number"
                          min={0.5}
                          max={10}
                          step={0.5}
                          value={effectSpeed}
                          onChange={(e) => setEffectSpeed(Number(e.target.value) || 3)}
                        />
                      </label>
                      <label>
                        Opacity ({effectOpacity})
                        <input
                          type="number"
                          min={0.1}
                          max={1}
                          step={0.05}
                          value={effectOpacity}
                          onChange={(e) => setEffectOpacity(Number(e.target.value) || 0.8)}
                        />
                      </label>
                    </div>
                    <div className="portal-color-grid">
                      <ColorInput label="Color A" value={effectColorA} onChange={setEffectColorA} />
                      <ColorInput label="Color B" value={effectColorB} onChange={setEffectColorB} />
                    </div>
                  </>
                ) : (
                  <div className="portal-upload-box">
                    <label className="portal-file-input">
                      <span>Upload transparent overlay (PNG, WebP, GIF, SVG)</span>
                      <input
                        type="file"
                        accept="image/png,image/webp,image/gif,image/svg+xml"
                        disabled={busy || uploadingField === 'effect'}
                        onChange={(e) => void handleAssetUpload('effect', e, setEffectAssetId)}
                      />
                    </label>
                    <label>
                      Opacity ({effectOpacity})
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={effectOpacity}
                        onChange={(e) => setEffectOpacity(Number(e.target.value))}
                      />
                    </label>
                    {uploadingField === 'effect' && <small>Uploading overlay…</small>}
                    {effectAssetId && <small className="good">Asset ready · ID: {effectAssetId}</small>}
                  </div>
                )}

                <div className="portal-flags-row">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={effectVip}
                      onChange={(e) => setEffectVip(e.target.checked)}
                    />
                    VIP only
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={effectIsNew}
                      onChange={(e) => setEffectIsNew(e.target.checked)}
                    />
                    NEW badge
                  </label>
                  {effectIsNew && (
                    <label className="portal-inline-select">
                      <span>NEW auto-expiry</span>
                      <select
                        value={effectNewDays}
                        onChange={(e) => setEffectNewDays(Number(e.target.value))}
                      >
                        {NEW_EXPIRY_OPTIONS.map((o) => (
                          <option key={o.days} value={o.days}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={effectEnabled}
                      onChange={(e) => setEffectEnabled(e.target.checked)}
                    />
                    Enabled
                  </label>
                </div>

                <div className="row">
                  <button
                    type="submit"
                    className="primary"
                    disabled={busy || !effectLabel.trim() || (effectMode === 'asset' && !effectAssetId)}
                  >
                    <Check size={15} />
                    {effectEditId ? 'Update effect' : 'Publish effect'}
                  </button>
                </div>
              </form>
            </div>
          </section>

          <section className="portal-card">
            <div className="portal-card-head">
              <h3>Published Banner Effects ({effectItems.length})</h3>
            </div>
            {effectItems.length === 0 ? (
              <div className="empty">No Portal banner effects published yet.</div>
            ) : (
              <div className="portal-item-grid two-col">
                {effectItems.map((item) => {
                  const isAsset = item.config?.mode === 'asset' || Boolean(item.assetId)
                  return (
                    <article
                      key={item.id}
                      data-portal-item={item.id}
                      className={'portal-item-card' + (!item.enabled ? ' disabled' : '')}
                    >
                      <EffectPreview
                        compact
                        mode={isAsset ? 'asset' : 'preset'}
                        preset={item.config?.preset || 'sparks'}
                        colorA={item.config?.colorA || '#b5f369'}
                        colorB={item.config?.colorB || '#38bdf8'}
                        density={Number(item.config?.density) || 45}
                        speed={Number(item.config?.speed) || 3}
                        opacity={Number(item.config?.opacity) ?? 0.8}
                        assetSrc={resolveAssetSrc(item.assetId, item.assetUrl, assetPreviews)}
                      />
                      <div className="portal-item-meta">
                        <strong>{item.label}</strong>
                        <small>
                          {item.group || 'Portal'} · {isAsset ? 'Image overlay' : item.config?.preset || 'sparks'}
                        </small>
                      </div>
                      <div className="portal-item-pills">
                        <button
                          type="button"
                          className={'portal-new-toggle' + (item.isNew ? ' on' : '')}
                          aria-pressed={item.isNew}
                          disabled={busy}
                          onClick={() => void toggleItemNew(item)}
                        >
                          {item.isNew ? formatExpiry(item) : '+ NEW'}
                        </button>
                        {item.vip && (
                          <span className="portal-vip-pill">
                            <Crown size={10} />
                            VIP
                          </span>
                        )}
                        {!item.enabled && <span className="portal-muted-pill">Disabled</span>}
                      </div>
                      <div className="portal-item-actions">
                        <button type="button" disabled={busy} onClick={() => editEffect(item)}>
                          <Edit3 size={13} />
                          Edit
                        </button>
                        <button type="button" disabled={busy} onClick={() => void toggleItemEnabled(item)}>
                          {item.enabled ? <EyeOff size={13} /> : <Eye size={13} />}
                          {item.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button type="button" className="danger" disabled={busy} onClick={() => deleteItem(item)}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ────────────────── SUB-TAB 6: THEMES & CAMERA ────────────────── */}
      {subtab === 'themes' && (
        <div className="portal-stack">
          <div className="portal-inner-pills" role="tablist" aria-label="Themes and camera categories">
            <button
              type="button"
              role="tab"
              aria-selected={themeSection === 'profileTheme'}
              className={themeSection === 'profileTheme' ? 'active' : ''}
              onClick={() => {
                setThemeSection('profileTheme')
                resetThemeForm()
              }}
            >
              <Palette size={14} />
              Profile Card Themes <span className="portal-chip">{profileThemeItems.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={themeSection === 'appTheme'}
              className={themeSection === 'appTheme' ? 'active' : ''}
              onClick={() => {
                setThemeSection('appTheme')
                resetThemeForm()
              }}
            >
              <Sparkles size={14} />
              App Color Themes <span className="portal-chip">{appThemeItems.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={themeSection === 'cameraBackground'}
              className={themeSection === 'cameraBackground' ? 'active' : ''}
              onClick={() => {
                setThemeSection('cameraBackground')
                resetThemeForm()
              }}
            >
              <Camera size={14} />
              Camera Backgrounds <span className="portal-chip">{cameraBgItems.length}</span>
            </button>
          </div>

          <section className="portal-card">
            <div className="portal-card-head">
              <div>
                <h3>
                  {themeEditId ? 'Edit ' : 'Add '}
                  {themeSection === 'profileTheme'
                    ? 'Profile Card Color Theme'
                    : themeSection === 'appTheme'
                      ? 'App Color Theme'
                      : 'Camera Virtual Background'}
                </h3>
              </div>
              {themeEditId && (
                <button type="button" onClick={resetThemeForm}>
                  Cancel edit
                </button>
              )}
            </div>

            <div className="portal-studio-split">
              <div className="portal-preview-box">
                <span className="portal-preview-label">Live Preview</span>
                {themeSection === 'cameraBackground' ? (
                  <div className="portal-cam-preview">
                    {resolveAssetSrc(cameraAssetId, undefined, assetPreviews) ? (
                      <img
                        src={resolveAssetSrc(cameraAssetId, undefined, assetPreviews)}
                        alt="Camera virtual background preview"
                      />
                    ) : (
                      <div className="portal-banner-placeholder">16:9 Virtual Background</div>
                    )}
                  </div>
                ) : (
                  <ThemeSwatch kind={themeSection} accent={themeAccent} base={themeBase} />
                )}
                <small className="portal-preview-caption">
                  {themeLabel.trim() || 'Untitled'} · {themeGroup.trim() || 'Portal'}
                </small>
              </div>

              <form className="portal-form" onSubmit={saveThemeItem}>
                <div className="portal-form-grid">
                  <label>
                    Label
                    <input
                      required
                      aria-label="Theme or background label"
                      maxLength={48}
                      placeholder={
                        themeSection === 'cameraBackground' ? 'e.g. Cozy Studio' : 'e.g. Emerald Dusk'
                      }
                      value={themeLabel}
                      onChange={(e) => setThemeLabel(e.target.value)}
                    />
                  </label>
                  <label>
                    Group
                    <input
                      maxLength={32}
                      value={themeGroup}
                      onChange={(e) => setThemeGroup(e.target.value)}
                    />
                  </label>
                </div>

                {themeSection === 'cameraBackground' ? (
                  <div className="portal-upload-box">
                    <label className="portal-file-input">
                      <span>Upload camera background image (JPEG, PNG, WebP)</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={busy || uploadingField === 'camera'}
                        onChange={(e) => void handleAssetUpload('camera', e, setCameraAssetId)}
                      />
                    </label>
                    {uploadingField === 'camera' && <small>Uploading image…</small>}
                    {cameraAssetId && <small className="good">Asset ready · ID: {cameraAssetId}</small>}
                  </div>
                ) : (
                  <div className="portal-color-grid">
                    <ColorInput label="Accent color" value={themeAccent} onChange={setThemeAccent} />
                    <ColorInput label="Base color" value={themeBase} onChange={setThemeBase} />
                  </div>
                )}

                <div className="portal-flags-row">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={themeVip}
                      onChange={(e) => setThemeVip(e.target.checked)}
                    />
                    VIP only
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={themeIsNew}
                      onChange={(e) => setThemeIsNew(e.target.checked)}
                    />
                    NEW badge
                  </label>
                  {themeIsNew && (
                    <label className="portal-inline-select">
                      <span>NEW auto-expiry</span>
                      <select
                        value={themeNewDays}
                        onChange={(e) => setThemeNewDays(Number(e.target.value))}
                      >
                        {NEW_EXPIRY_OPTIONS.map((o) => (
                          <option key={o.days} value={o.days}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={themeEnabled}
                      onChange={(e) => setThemeEnabled(e.target.checked)}
                    />
                    Enabled
                  </label>
                </div>

                <div className="row">
                  <button
                    type="submit"
                    className="primary"
                    disabled={
                      busy || !themeLabel.trim() || (themeSection === 'cameraBackground' && !cameraAssetId)
                    }
                  >
                    <Check size={15} />
                    {themeEditId ? 'Update item' : 'Publish item'}
                  </button>
                </div>
              </form>
            </div>
          </section>

          <section className="portal-card">
            <div className="portal-card-head">
              <h3>Published Items ({currentThemeItems.length})</h3>
            </div>
            {currentThemeItems.length === 0 ? (
              <div className="empty">No items published in this category yet.</div>
            ) : (
              <div className="portal-item-grid">
                {currentThemeItems.map((item) => (
                  <article
                    key={item.id}
                    data-portal-item={item.id}
                    className={'portal-item-card' + (!item.enabled ? ' disabled' : '')}
                  >
                    {item.section === 'cameraBackground' ? (
                      <div className="portal-cam-preview compact">
                        {resolveAssetSrc(item.assetId, item.assetUrl, assetPreviews) ? (
                          <img
                            src={resolveAssetSrc(item.assetId, item.assetUrl, assetPreviews)}
                            alt={item.label}
                          />
                        ) : (
                          <div className="portal-banner-placeholder">Camera background</div>
                        )}
                      </div>
                    ) : (
                      <ThemeSwatch
                        kind={item.section === 'appTheme' ? 'appTheme' : 'profileTheme'}
                        accent={item.config?.accent || '#b5f369'}
                        base={item.config?.base || '#181b24'}
                      />
                    )}
                    <div className="portal-item-meta">
                      <strong>{item.label}</strong>
                      <small>{item.group || 'Portal'}</small>
                    </div>
                    <div className="portal-item-pills">
                      <button
                        type="button"
                        className={'portal-new-toggle' + (item.isNew ? ' on' : '')}
                        aria-pressed={item.isNew}
                        disabled={busy}
                        onClick={() => void toggleItemNew(item)}
                      >
                        {item.isNew ? formatExpiry(item) : '+ NEW'}
                      </button>
                      {item.vip && (
                        <span className="portal-vip-pill">
                          <Crown size={10} />
                          VIP
                        </span>
                      )}
                    </div>
                    <div className="portal-item-actions">
                      <button type="button" disabled={busy} onClick={() => editThemeItem(item)}>
                        <Edit3 size={13} />
                        Edit
                      </button>
                      <button type="button" disabled={busy} onClick={() => void toggleItemEnabled(item)}>
                        {item.enabled ? <EyeOff size={13} /> : <Eye size={13} />}
                        {item.enabled ? 'Disable' : 'Enable'}
                      </button>
                      <button type="button" className="danger" disabled={busy} onClick={() => deleteItem(item)}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ────────────────── SUB-TAB 7: CONTENT & EXTRAS ────────────────── */}
      {subtab === 'content' && (
        <div className="portal-stack">
          <div className="portal-inner-pills" role="tablist" aria-label="Content and extras categories">
            <button
              type="button"
              role="tab"
              aria-selected={contentSection === 'announcement'}
              className={contentSection === 'announcement' ? 'active' : ''}
              onClick={() => setContentSection('announcement')}
            >
              <Megaphone size={14} />
              Announcements <span className="portal-chip">{announcementItems.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={contentSection === 'patchNote'}
              className={contentSection === 'patchNote' ? 'active' : ''}
              onClick={() => setContentSection('patchNote')}
            >
              <FileText size={14} />
              Patch Notes <span className="portal-chip">{patchNoteItems.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={contentSection === 'expression'}
              className={contentSection === 'expression' ? 'active' : ''}
              onClick={() => setContentSection('expression')}
            >
              <Smile size={14} />
              Expressions <span className="portal-chip">{expressionItems.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={contentSection === 'game'}
              className={contentSection === 'game' ? 'active' : ''}
              onClick={() => setContentSection('game')}
            >
              <Gamepad2 size={14} />
              Recognized Games <span className="portal-chip">{gameItems.length}</span>
            </button>
          </div>

          {contentSection === 'announcement' && (
            <>
              <section className="portal-card">
                <div className="portal-card-head">
                  <div>
                    <h3>{annEditId ? 'Edit Live Announcement' : 'Publish Live Announcement Banner'}</h3>
                    <small>Displayed at the top of connected Lucid clients immediately.</small>
                  </div>
                  {annEditId && (
                    <button
                      type="button"
                      onClick={() => {
                        setAnnEditId(null)
                        setAnnTitle('')
                        setAnnBody('')
                        setAnnLevel('new')
                        setAnnDismissible(true)
                        setAnnEnabled(true)
                      }}
                    >
                      Cancel edit
                    </button>
                  )}
                </div>

                <div className={'portal-ann-preview level-' + annLevel}>
                  <div>
                    <strong>{annTitle.trim() || 'Announcement headline preview'}</strong>
                    <p>{annBody.trim() || 'Your live announcement body will appear here.'}</p>
                  </div>
                  {annDismissible && <X size={15} />}
                </div>

                <form className="portal-form" onSubmit={saveAnnouncement}>
                  <div className="portal-form-grid">
                    <label>
                      Title
                      <input
                        required
                        aria-label="Announcement title"
                        maxLength={64}
                        placeholder="e.g. New Winter Frames Available!"
                        value={annTitle}
                        onChange={(e) => setAnnTitle(e.target.value)}
                      />
                    </label>
                    <label>
                      Banner level
                      <select
                        aria-label="Announcement level"
                        value={annLevel}
                        onChange={(e) => setAnnLevel(e.target.value as 'info' | 'new' | 'warning')}
                      >
                        <option value="info">Info</option>
                        <option value="new">New Release</option>
                        <option value="warning">Warning / Maintenance</option>
                      </select>
                    </label>
                  </div>
                  <label>
                    Body
                    <textarea
                      rows={3}
                      aria-label="Announcement body"
                      className="portal-textarea"
                      placeholder="Short message shown to every user…"
                      value={annBody}
                      onChange={(e) => setAnnBody(e.target.value)}
                    />
                  </label>
                  <div className="portal-flags-row">
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={annDismissible}
                        onChange={(e) => setAnnDismissible(e.target.checked)}
                      />
                      Dismissible by user
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={annEnabled}
                        onChange={(e) => setAnnEnabled(e.target.checked)}
                      />
                      Enabled
                    </label>
                  </div>
                  <div className="row">
                    <button type="submit" className="primary" disabled={busy || !annTitle.trim()}>
                      <Check size={15} />
                      {annEditId ? 'Update announcement' : 'Publish announcement'}
                    </button>
                  </div>
                </form>
              </section>

              <section className="portal-card">
                <div className="portal-card-head">
                  <h3>Live Announcements ({announcementItems.length})</h3>
                </div>
                {announcementItems.length === 0 ? (
                  <div className="empty">No live announcements published.</div>
                ) : (
                  <div className="portal-rows-list">
                    {announcementItems.map((item) => (
                      <div key={item.id} className={'portal-content-row' + (!item.enabled ? ' disabled' : '')}>
                        <div className="portal-content-main">
                          <div className="portal-phrase-title-line">
                            <span className={'portal-level-pill level-' + (item.config?.level || 'info')}>
                              {item.config?.level || 'info'}
                            </span>
                            <strong>{item.config?.title || item.label}</strong>
                            {!item.enabled && <span className="portal-muted-pill">Disabled</span>}
                          </div>
                          {item.config?.body && <small>{item.config.body}</small>}
                        </div>
                        <div className="portal-item-actions">
                          <button
                            type="button"
                            onClick={() => {
                              setAnnEditId(item.id)
                              setAnnTitle(item.config?.title || item.label)
                              setAnnBody(item.config?.body || '')
                              setAnnLevel(item.config?.level || 'info')
                              setAnnDismissible(item.config?.dismissible !== false)
                              setAnnEnabled(Boolean(item.enabled))
                            }}
                          >
                            <Edit3 size={13} />
                            Edit
                          </button>
                          <button type="button" onClick={() => void toggleItemEnabled(item)}>
                            {item.enabled ? 'Disable' : 'Enable'}
                          </button>
                          <button type="button" className="danger" onClick={() => deleteItem(item)}>
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {contentSection === 'patchNote' && (
            <>
              <section className="portal-card">
                <div className="portal-card-head">
                  <div>
                    <h3>{patchEditId ? 'Edit Patch Note' : 'Publish Live Patch Notes'}</h3>
                    <small>Add categorized new, improved, and fixed items shown in Lucid What&apos;s New.</small>
                  </div>
                  {patchEditId && (
                    <button
                      type="button"
                      onClick={() => {
                        setPatchEditId(null)
                        setPatchVersion('')
                        setPatchTitle('')
                        setPatchChanges([{ kind: 'new', text: '' }])
                      }}
                    >
                      Cancel edit
                    </button>
                  )}
                </div>

                <form className="portal-form" onSubmit={savePatchNote}>
                  <div className="portal-form-grid three">
                    <label>
                      Version
                      <input
                        required
                        aria-label="Patch version"
                        placeholder="e.g. 1.0.41"
                        value={patchVersion}
                        onChange={(e) => setPatchVersion(e.target.value)}
                      />
                    </label>
                    <label>
                      Release date
                      <input
                        type="date"
                        aria-label="Patch date"
                        value={patchDate}
                        onChange={(e) => setPatchDate(e.target.value)}
                      />
                    </label>
                    <label>
                      Headline title
                      <input
                        required
                        aria-label="Patch title"
                        placeholder="e.g. Lucid Portal Live Cosmetics"
                        value={patchTitle}
                        onChange={(e) => setPatchTitle(e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="portal-patch-changes">
                    <div className="portal-patch-changes-head">
                      <span className="portal-field-label">Changes</span>
                      <button
                        type="button"
                        onClick={() => setPatchChanges((prev) => [...prev, { kind: 'new', text: '' }])}
                      >
                        <Plus size={14} />
                        Add change line
                      </button>
                    </div>
                    {patchChanges.map((ch, idx) => (
                      <div key={idx} className="portal-patch-change-row">
                        <select
                          aria-label={`Change kind ${idx + 1}`}
                          value={ch.kind}
                          onChange={(e) =>
                            setPatchChanges((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, kind: e.target.value as 'new' | 'improved' | 'fixed' }
                                  : row,
                              ),
                            )
                          }
                        >
                          <option value="new">New</option>
                          <option value="improved">Improved</option>
                          <option value="fixed">Fixed</option>
                        </select>
                        <input
                          aria-label={`Change text ${idx + 1}`}
                          placeholder="Describe the change…"
                          value={ch.text}
                          onChange={(e) =>
                            setPatchChanges((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, text: e.target.value } : row)),
                            )
                          }
                        />
                        {patchChanges.length > 1 && (
                          <button
                            type="button"
                            className="portal-icon-btn danger"
                            onClick={() => setPatchChanges((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="portal-flags-row">
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={patchIsNew}
                        onChange={(e) => setPatchIsNew(e.target.checked)}
                      />
                      Highlight as NEW
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={patchEnabled}
                        onChange={(e) => setPatchEnabled(e.target.checked)}
                      />
                      Enabled
                    </label>
                  </div>

                  <div className="row">
                    <button
                      type="submit"
                      className="primary"
                      disabled={busy || !patchVersion.trim() || !patchTitle.trim()}
                    >
                      <Check size={15} />
                      {patchEditId ? 'Update patch note' : 'Publish patch note'}
                    </button>
                  </div>
                </form>
              </section>

              <section className="portal-card">
                <div className="portal-card-head">
                  <h3>Published Patch Notes ({patchNoteItems.length})</h3>
                </div>
                {patchNoteItems.length === 0 ? (
                  <div className="empty">No live patch notes published.</div>
                ) : (
                  <div className="portal-rows-list">
                    {patchNoteItems.map((item) => {
                      const changes = Array.isArray(item.config?.changes)
                        ? (item.config.changes as PatchChangeDraft[])
                        : []
                      return (
                        <div key={item.id} className={'portal-content-row' + (!item.enabled ? ' disabled' : '')}>
                          <div className="portal-content-main">
                            <div className="portal-phrase-title-line">
                              <span className="portal-rev-pill">v{item.config?.version || '?'}</span>
                              <strong>{item.config?.title || item.label}</strong>
                              <small>{item.config?.date || ''}</small>
                              {item.isNew && <span className="portal-new-pill">NEW</span>}
                            </div>
                            <small>{changes.length} change item(s)</small>
                          </div>
                          <div className="portal-item-actions">
                            <button
                              type="button"
                              onClick={() => {
                                setPatchEditId(item.id)
                                setPatchVersion(item.config?.version || '')
                                setPatchDate(item.config?.date || '')
                                setPatchTitle(item.config?.title || '')
                                setPatchChanges(
                                  changes.length > 0 ? changes : [{ kind: 'new', text: '' }],
                                )
                                setPatchIsNew(Boolean(item.isNew))
                                setPatchEnabled(Boolean(item.enabled))
                              }}
                            >
                              <Edit3 size={13} />
                              Edit
                            </button>
                            <button type="button" onClick={() => void toggleItemEnabled(item)}>
                              {item.enabled ? 'Disable' : 'Enable'}
                            </button>
                            <button type="button" className="danger" onClick={() => deleteItem(item)}>
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {contentSection === 'expression' && (
            <>
              <section className="portal-card">
                <div className="portal-card-head">
                  <div>
                    <h3>{exprEditId ? 'Edit Expression' : 'Add Sticker / GIF / Animated Emoji'}</h3>
                    <small>Published live into the Expressions picker in Lucid.</small>
                  </div>
                  {exprEditId && (
                    <button
                      type="button"
                      onClick={() => {
                        setExprEditId(null)
                        setExprName('')
                        setExprTags('')
                        setExprAssetId('')
                      }}
                    >
                      Cancel edit
                    </button>
                  )}
                </div>

                <form className="portal-form" onSubmit={saveExpression}>
                  <div className="portal-form-grid three">
                    <label>
                      Kind
                      <select
                        aria-label="Expression kind"
                        value={exprKind}
                        onChange={(e) => setExprKind(e.target.value as (typeof EXPRESSION_KINDS)[number])}
                      >
                        {EXPRESSION_KINDS.map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Name
                      <input
                        required
                        aria-label="Expression name"
                        placeholder="e.g. Party Cat"
                        value={exprName}
                        onChange={(e) => setExprName(e.target.value)}
                      />
                    </label>
                    <label>
                      Tags (comma separated)
                      <input
                        aria-label="Expression tags"
                        placeholder="party, cat, hype"
                        value={exprTags}
                        onChange={(e) => setExprTags(e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="portal-upload-box">
                    <label className="portal-file-input">
                      <span>Upload expression image (PNG, WebP, GIF, SVG)</span>
                      <input
                        type="file"
                        accept="image/png,image/webp,image/gif,image/svg+xml"
                        disabled={busy || uploadingField === 'expression'}
                        onChange={(e) => void handleAssetUpload('expression', e, setExprAssetId)}
                      />
                    </label>
                    {uploadingField === 'expression' && <small>Uploading image…</small>}
                    {exprAssetId && <small className="good">Asset ready · ID: {exprAssetId}</small>}
                  </div>

                  <div className="portal-flags-row">
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={exprVip}
                        onChange={(e) => setExprVip(e.target.checked)}
                      />
                      VIP only
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={exprIsNew}
                        onChange={(e) => setExprIsNew(e.target.checked)}
                      />
                      NEW badge
                    </label>
                    {exprIsNew && (
                      <label className="portal-inline-select">
                        <span>NEW auto-expiry</span>
                        <select
                          value={exprNewDays}
                          onChange={(e) => setExprNewDays(Number(e.target.value))}
                        >
                          {NEW_EXPIRY_OPTIONS.map((o) => (
                            <option key={o.days} value={o.days}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={exprEnabled}
                        onChange={(e) => setExprEnabled(e.target.checked)}
                      />
                      Enabled
                    </label>
                  </div>

                  <div className="row">
                    <button
                      type="submit"
                      className="primary"
                      disabled={busy || !exprName.trim() || !exprAssetId}
                    >
                      <Check size={15} />
                      {exprEditId ? 'Update expression' : 'Publish expression'}
                    </button>
                  </div>
                </form>
              </section>

              <section className="portal-card">
                <div className="portal-card-head">
                  <h3>Published Expressions ({expressionItems.length})</h3>
                </div>
                {expressionItems.length === 0 ? (
                  <div className="empty">No Portal expressions published yet.</div>
                ) : (
                  <div className="portal-item-grid">
                    {expressionItems.map((item) => {
                      const src = resolveAssetSrc(item.assetId, item.assetUrl, assetPreviews)
                      return (
                        <article
                          key={item.id}
                          data-portal-item={item.id}
                          className={'portal-item-card' + (!item.enabled ? ' disabled' : '')}
                        >
                          <div className="portal-expr-preview">
                            {src ? <img src={src} alt={item.label} /> : <Smile size={28} />}
                          </div>
                          <div className="portal-item-meta">
                            <strong>{item.config?.name || item.label}</strong>
                            <small>{item.config?.kind || item.group || 'Stickers'}</small>
                          </div>
                          <div className="portal-item-pills">
                            <button
                              type="button"
                              className={'portal-new-toggle' + (item.isNew ? ' on' : '')}
                              aria-pressed={item.isNew}
                              disabled={busy}
                              onClick={() => void toggleItemNew(item)}
                            >
                              {item.isNew ? formatExpiry(item) : '+ NEW'}
                            </button>
                          </div>
                          <div className="portal-item-actions">
                            <button
                              type="button"
                              onClick={() => {
                                setExprEditId(item.id)
                                setExprKind(item.config?.kind || 'Stickers')
                                setExprName(item.config?.name || item.label)
                                setExprTags(
                                  Array.isArray(item.config?.tags) ? item.config.tags.join(', ') : '',
                                )
                                setExprAssetId(item.assetId || '')
                                setExprVip(Boolean(item.vip))
                                setExprIsNew(Boolean(item.isNew))
                                setExprNewDays(inferExpiryDays(item.newUntil))
                                setExprEnabled(Boolean(item.enabled))
                              }}
                            >
                              <Edit3 size={13} />
                              Edit
                            </button>
                            <button type="button" className="danger" onClick={() => deleteItem(item)}>
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {contentSection === 'game' && (
            <>
              <section className="portal-card">
                <div className="portal-card-head">
                  <div>
                    <h3>{gameEditId ? 'Edit Recognized Game' : 'Add Recognized Game'}</h3>
                    <small>
                      Add new executables so Lucid recognizes newly released games without a client update.
                    </small>
                  </div>
                  {gameEditId && (
                    <button
                      type="button"
                      onClick={() => {
                        setGameEditId(null)
                        setGameExe('')
                        setGameTitle('')
                        setGameEnabled(true)
                      }}
                    >
                      Cancel edit
                    </button>
                  )}
                </div>

                <form className="portal-form" onSubmit={saveGame}>
                  <div className="portal-form-grid">
                    <label>
                      Executable name
                      <input
                        required
                        aria-label="Game executable"
                        placeholder="e.g. gta6.exe"
                        value={gameExe}
                        onChange={(e) => setGameExe(e.target.value)}
                      />
                    </label>
                    <label>
                      Game display title
                      <input
                        required
                        aria-label="Game display title"
                        placeholder="e.g. Grand Theft Auto VI"
                        value={gameTitle}
                        onChange={(e) => setGameTitle(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="portal-flags-row">
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={gameEnabled}
                        onChange={(e) => setGameEnabled(e.target.checked)}
                      />
                      Enabled
                    </label>
                  </div>
                  <div className="row">
                    <button
                      type="submit"
                      className="primary"
                      disabled={busy || !gameExe.trim() || !gameTitle.trim()}
                    >
                      <Check size={15} />
                      {gameEditId ? 'Update game' : 'Add game'}
                    </button>
                  </div>
                </form>
              </section>

              <section className="portal-card">
                <div className="portal-card-head">
                  <h3>Recognized Portal Games ({gameItems.length})</h3>
                </div>
                {gameItems.length === 0 ? (
                  <div className="empty">No Portal game entries added yet.</div>
                ) : (
                  <div className="portal-rows-list">
                    {gameItems.map((item) => (
                      <div key={item.id} className={'portal-content-row' + (!item.enabled ? ' disabled' : '')}>
                        <div className="portal-content-main">
                          <div className="portal-phrase-title-line">
                            <code className="portal-exe-code">{item.config?.exe || '—'}</code>
                            <strong>{item.config?.title || item.label}</strong>
                            {!item.enabled && <span className="portal-muted-pill">Disabled</span>}
                          </div>
                        </div>
                        <div className="portal-item-actions">
                          <button
                            type="button"
                            onClick={() => {
                              setGameEditId(item.id)
                              setGameExe(item.config?.exe || '')
                              setGameTitle(item.config?.title || item.label)
                              setGameEnabled(Boolean(item.enabled))
                            }}
                          >
                            <Edit3 size={13} />
                            Edit
                          </button>
                          <button type="button" onClick={() => void toggleItemEnabled(item)}>
                            {item.enabled ? 'Disable' : 'Enable'}
                          </button>
                          <button type="button" className="danger" onClick={() => deleteItem(item)}>
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {(state?.assets?.length ?? 0) > 0 && (
            <section className="portal-card">
              <div className="portal-card-head">
                <div>
                  <h3>Uploaded Portal Assets ({state!.assets.length})</h3>
                  <small>Manage binary images stored on Core for Portal items.</small>
                </div>
              </div>
              <div className="portal-rows-list">
                {state!.assets.map((asset) => (
                  <div key={asset.id} className="portal-content-row">
                    <div className="portal-content-main">
                      <div className="portal-phrase-title-line">
                        <code className="portal-exe-code">{asset.id}</code>
                        <span>{asset.mime}</span>
                        <small>{formatBytes(asset.size)}</small>
                      </div>
                    </div>
                    <div className="portal-item-actions">
                      <button
                        type="button"
                        className="danger"
                        disabled={busy}
                        onClick={() =>
                          onConfirmPortalOp(
                            `Delete uploaded asset "${asset.id}"? Items using it may lose their image.`,
                            'portalAssetDelete',
                            { id: asset.id },
                          )
                        }
                      >
                        <Trash2 size={13} />
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
