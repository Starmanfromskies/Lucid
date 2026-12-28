import { memo, useId, type CSSProperties, type ReactNode } from 'react'
import { pauseOffscreen } from './motion'
import { Pair, Repeat, Spark } from './framesKit'
import { Glow, kit, time } from './scenesKit'
import { MovingDrawing } from './MovingDrawing'
import {
  isPortalDrawing,
  safePortalColor,
  safePortalNumber,
  safePortalSpeed,
  usePortalAsset,
  type PortalItem,
} from '../portal'
import './portal.css'

const VALID_NAME_ANIMS = new Set([
  'flow',
  'shimmer',
  'pulse',
  'rainbow',
  'neon-flicker',
  'wave-glow',
  'glitch-tint',
  'static',
])

const SAFE_FONTS: Record<string, string> = {
  inherit: 'inherit',
  sans: "'Inter Variable', 'Rubik Variable', sans-serif",
  serif: 'Georgia, serif',
  mono: 'Consolas, monospace',
  display: "'Inter Variable', 'Rubik Variable', sans-serif",
  'georgia, serif': 'Georgia, serif',
  'consolas, monospace': 'Consolas, monospace',
}

function safeNameFont(value: unknown): string {
  if (typeof value !== 'string') return 'inherit'
  const key = value.trim().toLowerCase()
  return SAFE_FONTS[key] ?? 'inherit'
}

function safeLetterSpacing(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const clamped = Math.min(0.08, Math.max(-0.04, value))
    return clamped === 0 ? 'normal' : clamped + 'em'
  }
  if (typeof value === 'string') {
    const t = value.trim().toLowerCase()
    if (!t || t === 'normal' || t === '0' || t === '0px' || t === '0em') return 'normal'
    const m = /^(-?\d+(?:\.\d+)?)(em|px)$/.exec(t)
    if (m) {
      const n = Number(m[1])
      if (m[2] === 'em') return Math.min(0.08, Math.max(-0.04, n)) + 'em'
      return Math.min(1.5, Math.max(-0.5, n)) + 'px'
    }
  }
  return 'normal'
}

function extractNameColors(cfg: Record<string, any>): string[] {
  const out: string[] = []
  if (Array.isArray(cfg.colors)) {
    for (const c of cfg.colors) {
      const safe = safePortalColor(c, '')
      if (safe) out.push(safe)
    }
  }
  if (!out.length) {
    for (const key of ['colorA', 'colorB', 'colorC', 'from', 'via', 'to', 'color', 'primary', 'secondary']) {
      const safe = safePortalColor(cfg[key], '')
      if (safe && !out.includes(safe)) out.push(safe)
    }
  }
  if (!out.length) return ['#b5f369', '#79e6ff', '#d6a4ff']
  if (out.length === 1) return [out[0], out[0]]
  return out.slice(0, 6)
}

export type PortalNameStyleAttributes = {
  style: CSSProperties
  'data-portal-anim': string
}

// Single-text-node CSS variable styling so Persian and Arabic ligatures stay intact.
export function portalNameStyleProps(item: PortalItem): PortalNameStyleAttributes {
  const cfg = item.config || {}
  const rawAnim = typeof cfg.animation === 'string' ? cfg.animation.trim().toLowerCase() : 'flow'
  const animation = VALID_NAME_ANIMS.has(rawAnim) ? rawAnim : 'flow'
  const angle = Math.round(safePortalNumber(cfg.angle, 0, 360, 95))
  const colors = extractNameColors(cfg)
  const loopColors =
    animation === 'static' || colors[0] === colors[colors.length - 1] ? colors : [...colors, colors[0]]
  const gradient = `linear-gradient(${angle}deg, ${loopColors.join(', ')})`

  let glow = 'transparent'
  if (cfg.glow !== 'none' && cfg.glow !== false) {
    const explicitGlow = safePortalColor(cfg.glow, '')
    glow = explicitGlow || colors[0] + '88'
  }

  const rawSpeed = Number(cfg.speed)
  let durationSec = 3.6
  if (Number.isFinite(rawSpeed) && rawSpeed > 0) {
    if (rawSpeed > 10) durationSec = Math.min(14, Math.max(0.8, rawSpeed / 1000))
    else durationSec = 3.6 / safePortalSpeed(rawSpeed, 1)
  }

  // Cap weight at 780 to avoid taller fallback metrics on Windows for Persian/Arabic text.
  const weight = Math.round(safePortalNumber(cfg.weight ?? cfg.fontWeight, 400, 780, 720))
  const fontStyle =
    cfg.style === 'italic' || cfg.fontStyle === 'italic' || cfg.italic === true ? 'italic' : 'normal'
  const spacing = safeLetterSpacing(cfg.spacing ?? cfg.letterSpacing)
  const font = safeNameFont(cfg.font ?? cfg.fontFamily)

  return {
    'data-portal-anim': animation,
    style: {
      '--pn-grad': gradient,
      '--pn-glow': glow,
      '--pn-speed': durationSec.toFixed(2) + 's',
      '--pn-weight': String(weight),
      '--pn-style': fontStyle,
      '--pn-spacing': spacing,
      '--pn-font': font,
    } as CSSProperties,
  }
}

function frameTemplateArt(
  template: string,
  paint: string,
  low: string,
  mid: string,
  bright: string,
): ReactNode {
  switch (template) {
    case 'prism-halo':
      return (
        <>
          <g className="af-twirl">
            <Repeat n={8}>
              <path fill={paint} d="M46 -4L50 -15L54 -4L50 2Z" />
              <path fill={bright} d="M50 -15L54 -4L50 2Z" opacity="0.85" />
            </Repeat>
          </g>
          <circle
            cx="50"
            cy="50"
            r="56"
            fill="none"
            stroke={bright}
            strokeWidth="1.4"
            strokeDasharray="10 12"
            className="af-revolve"
            opacity="0.8"
          />
          <Spark x={14} y={16} r={9} color={bright} />
          <Spark x={86} y={84} r={9} color={bright} late />
        </>
      )
    case 'pulse-crown':
      return (
        <>
          <g className="af-pulse">
            <circle
              cx="50"
              cy="50"
              r="55"
              fill="none"
              stroke={mid}
              strokeWidth="2.4"
              strokeDasharray="24 14"
            />
          </g>
          <g className="af-drift">
            <path
              fill={paint}
              stroke={low}
              strokeWidth="1.1"
              d="M29 5L25 -13L40 -5L50 -18L60 -5L75 -13L71 5Z"
            />
            <path fill={bright} d="M32 1H68L67 4H33Z" />
            <circle cx="50" cy="-9" r="2.6" fill={bright} />
            <circle cx="36" cy="-2" r="2" fill={bright} />
            <circle cx="64" cy="-2" r="2" fill={bright} />
          </g>
          <path d="M36 96L50 90L64 96L50 112Z" fill={paint} />
          <path d="M44 98L50 93L56 98L50 107Z" fill={bright} />
          <Spark x={50} y={100} r={7} color={bright} late />
        </>
      )
    case 'cyber-hex':
      return (
        <>
          <polygon
            points="50,-8 100,21 100,79 50,108 0,79 0,21"
            fill="none"
            stroke={low}
            strokeWidth="4.2"
          />
          <polygon
            points="50,-8 100,21 100,79 50,108 0,79 0,21"
            fill="none"
            stroke={mid}
            strokeWidth="2"
          />
          <g className="af-revolve">
            <circle
              cx="50"
              cy="50"
              r="58"
              fill="none"
              stroke={bright}
              strokeWidth="2.4"
              strokeDasharray="16 28 5 18"
            />
          </g>
          <Pair>
            <g className="af-pulse" fill={bright}>
              <path d="M-8 34H-2V66H-8L-12 58V42Z" />
              <rect x="-13" y="47" width="4" height="6" rx="1" fill={mid} />
            </g>
          </Pair>
        </>
      )
    case 'ember-sparks':
      return (
        <>
          <Pair>
            <g className="af-flame">
              <path
                fill={paint}
                d="M50 108C22 106 -5 88 -4 52Q3 66 9 62Q6 44 16 32Q11 54 22 68Q20 84 50 97Z"
              />
              <path fill={bright} d="M50 104Q24 98 15 74Q27 88 50 96Z" opacity="0.9" />
            </g>
            <path className="af-ember" fill={bright} d="M6 26L10 15L14 26L10 31Z" />
            <path className="af-ember af-late" fill={mid} d="M-6 46L-2 36L2 46L-2 50Z" />
          </Pair>
          <Spark x={50} y={102} r={8} color={bright} />
        </>
      )
    case 'starlight':
      return (
        <>
          <g className="af-twirl">
            <Repeat n={8}>
              <path fill={bright} d="M50 -14L52 -6L59 -4L52 -2L50 5L48 -2L41 -4L48 -6Z" />
            </Repeat>
          </g>
          <circle
            cx="50"
            cy="50"
            r="55"
            fill="none"
            stroke={mid}
            strokeWidth="1.5"
            strokeDasharray="2 7"
            className="af-revolve"
          />
          <Spark x={10} y={24} r={10} color={bright} />
          <Spark x={92} y={76} r={10} color={bright} late />
          <Spark x={84} y={14} r={6} color={mid} />
        </>
      )
    case 'neon-double':
      return (
        <>
          <g className="af-revolve">
            <circle
              cx="50"
              cy="50"
              r="57"
              fill="none"
              stroke={mid}
              strokeWidth="2.8"
              strokeDasharray="46 18 14 18"
              strokeLinecap="round"
            />
          </g>
          <g className="af-twirl">
            <circle
              cx="50"
              cy="50"
              r="61"
              fill="none"
              stroke={bright}
              strokeWidth="1.6"
              strokeDasharray="24 38"
              strokeLinecap="round"
            />
          </g>
          <g className="af-pulse">
            <Repeat n={4}>
              <circle cx="50" cy="-7" r="3.4" fill={bright} />
              <circle cx="50" cy="-7" r="6" fill="none" stroke={mid} strokeWidth="1.2" opacity="0.6" />
            </Repeat>
          </g>
        </>
      )
    case 'crystal-shards':
      return (
        <>
          <Pair>
            <g className="af-shimmer">
              <path fill={low} d="M-8 16L4 26L6 52L-6 54L-14 34Z" />
              <path fill={mid} d="M-8 16L-5 36L6 52L4 26ZM-9 78L7 79L-6 44L-13 60Z" />
              <path fill={bright} d="M-8 16L-5 36L-14 34ZM-6 44L1 71L-13 60Z" />
              <path fill={paint} d="M10 80L-2 56L10 61L20 80L22 94Z" />
            </g>
          </Pair>
          <path fill={paint} d="M35 98L50 88L65 98L50 116Z" />
          <path fill={bright} d="M35 98L50 88V115Z" opacity="0.85" />
          <Spark x={50} y={99} r={9} color={bright} />
          <Spark x={6} y={24} r={8} color={bright} late />
        </>
      )
    case 'flame-aura':
      return (
        <>
          <Pair>
            <g className="af-flame">
              <path
                fill={paint}
                d="M50 111C6 109 -22 82 -10 30Q-5 51 2 43Q-5 12 24 -8Q7 14 14 27Q19 18 25 21Q5 39 11 66Q16 61 20 61Q10 84 50 98Z"
              />
              <path
                fill={mid}
                d="M50 107Q-4 101 -5 50Q1 63 5 66Q2 38 12 25Q5 64 25 87Q40 96 50 98Z"
              />
              <path fill={bright} d="M50 105Q16 102 13 74Q24 91 33 90Q37 94 50 98Z" />
            </g>
            <path className="af-ember" fill={bright} d="M8 14Q0 12 8 0Q10 7 8 14" />
            <path className="af-ember af-late" fill={mid} d="M-4 58Q-10 54 -3 42Z" />
          </Pair>
        </>
      )
    case 'aurora-wave':
      return (
        <>
          <g className="af-sway">
            <path
              d="M-8 44C-2 10 24 -10 58 -6C86 -3 108 18 110 48"
              fill="none"
              stroke={paint}
              strokeWidth="6"
              strokeLinecap="round"
              opacity="0.85"
            />
            <path
              d="M-5 42C2 12 26 -6 57 -2C82 1 102 20 105 46"
              fill="none"
              stroke={bright}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </g>
          <g className="af-drift">
            <path
              d="M-6 58C2 90 28 110 60 107C88 104 108 82 110 54"
              fill="none"
              stroke={mid}
              strokeWidth="5"
              strokeLinecap="round"
              opacity="0.8"
            />
          </g>
          <g className="af-bubble" fill={bright}>
            <circle cx="14" cy="24" r="3.2" />
            <circle cx="88" cy="28" r="2.4" />
            <circle cx="84" cy="86" r="3" />
          </g>
          <Spark x={22} y={90} r={7} color={bright} late />
        </>
      )
    case 'orbit-ring':
    default:
      return (
        <>
          <g className="af-tilt">
            <g transform="rotate(-24 50 50)">
              <path
                d="M-19 50A69 16 0 0 1 2 38M98 38A69 16 0 0 1 119 50"
                strokeWidth="2.8"
                stroke={mid}
                fill="none"
              />
              <path
                d="M-19 50A69 18 0 0 0 119 50"
                strokeWidth="3.8"
                stroke={paint}
                fill="none"
                strokeLinecap="round"
              />
              <path
                d="M-17 52A67 19 0 0 0 117 52"
                strokeWidth="1.4"
                stroke={bright}
                fill="none"
                strokeLinecap="round"
              />
            </g>
          </g>
          <g className="af-revolve">
            <circle fill={paint} cx="55" cy="-4" r="8.5" />
            <circle fill={bright} cx="58" cy="-7" r="2.7" />
            <circle fill={mid} cx="20" cy="96" r="4.8" />
          </g>
          <Spark x={94} y={30} r={8} color={bright} />
          <Spark x={16} y={82} r={6} color={mid} late />
        </>
      )
  }
}

export const PortalAvatarFrame = memo(function PortalAvatarFrame({
  item,
  compact,
}: {
  item: PortalItem
  compact: boolean
}) {
  const uid = useId()
  const blobUrl = usePortalAsset(item.assetUrl)
  const cfg = item.config || {}
  const low = safePortalColor(cfg.low, '#3b2a8f')
  const mid = safePortalColor(cfg.mid, '#7c8cff')
  const bright = safePortalColor(cfg.bright, '#e8f4ff')
  const speed = safePortalSpeed(cfg.speed, 1)

  if (item.assetUrl) {
    if (!blobUrl) return null
    const scale = safePortalNumber(cfg.scale, 1, 1.5, 1.32)
    if (isPortalDrawing(item.assetUrl))
      return <MovingDrawing src={blobUrl} id={item.id} compact={compact} scale={compact ? scale * 0.94 : scale} />
    const insetPct = -((scale - 1) * 50)
    return (
      <img
        ref={pauseOffscreen}
        className="af-portal-img"
        data-compact={compact}
        data-portal-frame={item.id}
        src={blobUrl}
        alt=""
        draggable={false}
        style={
          {
            inset: `${insetPct}%`,
            width: `${scale * 100}%`,
            height: `${scale * 100}%`,
          } as CSSProperties
        }
      />
    )
  }

  const template = typeof cfg.template === 'string' ? cfg.template : 'orbit-ring'
  const paint = 'url(#' + uid + ')'
  return (
    <svg
      viewBox="0 0 100 100"
      ref={pauseOffscreen}
      className="af-art af-portal-svg"
      data-compact={compact}
      data-portal-frame={item.id}
      data-template={template}
      style={{ '--p-speed': String(speed) } as CSSProperties}
      aria-hidden
      focusable="false"
    >
      <defs>
        <linearGradient id={uid} x1="25%" x2="65%" y1="0%" y2="100%">
          <stop offset="0%" stopColor={bright} />
          <stop offset="26%" stopColor={mid} />
          <stop offset="53%" stopColor={low} />
          <stop offset="80%" stopColor={mid} />
          <stop offset="100%" stopColor={bright} />
        </linearGradient>
      </defs>
      <g className="af-rail" fill="none">
        <circle cx="50" cy="50" r="51" stroke="#111221" strokeWidth={compact ? 8 : 6} />
        <circle cx="50" cy="50" r="51" stroke={paint} strokeWidth={compact ? 6 : 4} />
        {!compact && (
          <circle
            cx="50"
            cy="50"
            r="52"
            stroke={bright}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeDasharray="19 147"
            className="af-revolve"
          />
        )}
      </g>
      {frameTemplateArt(template, paint, low, mid, bright)}
    </svg>
  )
})

function sceneTemplateArt(
  template: string,
  uid: string,
  sceneId: string,
  colorA: string,
  colorB: string,
  colorC: string,
  angle: number,
  speed: number,
): ReactNode {
  const k = kit(uid, sceneId)
  const scaleT = (sec: number) => sec / speed
  const bgUrl = `url(#${uid}bg)`
  const gB = `url(#${uid}gb)`
  const gC = `url(#${uid}gc)`

  const baseDefs = (
    <defs>
      <linearGradient id={uid + 'bg'} x1="0" y1="0" x2="1" y2="1" gradientTransform={`rotate(${angle - 45} 0.5 0.5)`}>
        <stop offset="0%" stopColor={colorA} />
        <stop offset="58%" stopColor={colorB} />
        <stop offset="100%" stopColor={colorC} stopOpacity="0.65" />
      </linearGradient>
      <Glow id={uid + 'gb'} color={colorB} opacity={0.65} />
      <Glow id={uid + 'gc'} color={colorC} opacity={0.75} />
    </defs>
  )

  switch (template) {
    case 'cyber-grid':
      return (
        <>
          {baseDefs}
          <rect width="800" height="250" fill={bgUrl} />
          <circle cx="400" cy="115" r="78" fill={gC} opacity="0.85" />
          <circle cx="400" cy="115" r="42" fill={colorC} opacity="0.9" />
          <g fill="#080a16" opacity="0.85">
            <rect y="128" width="800" height="122" />
          </g>
          <g stroke={colorC} strokeWidth="1.2" opacity="0.55" fill="none">
            {Array.from({ length: 15 }, (_, i) => {
              const x = -220 + i * 88
              return <line key={i} x1="400" y1="128" x2={x} y2="250" />
            })}
            {Array.from({ length: 7 }, (_, i) => (
              <line
                key={'h' + i}
                x1="0"
                y1="130"
                x2="800"
                y2="130"
                className="sc-approach"
                style={time(scaleT(4.5), (i * 4.5) / 7 / speed, { '--from': '0px', '--to': '120px' })}
              />
            ))}
          </g>
          <line x1="0" y1="128" x2="800" y2="128" stroke={colorC} strokeWidth="2.2" opacity="0.9" />
        </>
      )
    case 'starfield-warp':
      return (
        <>
          {baseDefs}
          <rect width="800" height="250" fill={colorA} />
          <ellipse cx="400" cy="125" rx="360" ry="150" fill={gB} opacity="0.45" />
          <circle cx="400" cy="125" r="95" fill={gC} opacity="0.45" />
          <g strokeLinecap="round">
            {Array.from({ length: 34 }, (_, i) => {
              const theta = k.r() * Math.PI * 2
              const dx = Math.round(Math.cos(theta) * 340)
              const dy = Math.round(Math.sin(theta) * 150)
              const sx = 400 + Math.round(Math.cos(theta) * 18)
              const sy = 125 + Math.round(Math.sin(theta) * 10)
              const dur = scaleT(1.8 + k.r() * 1.8)
              return (
                <g key={i} transform={`translate(${sx} ${sy})`}>
                  <line
                    x1="0"
                    y1="0"
                    x2={Math.round(Math.cos(theta) * 18)}
                    y2={Math.round(Math.sin(theta) * 10)}
                    stroke={i % 3 === 0 ? colorC : i % 3 === 1 ? colorB : '#ffffff'}
                    strokeWidth={1 + (i % 3) * 0.6}
                    className="sc-rush"
                    style={time(dur, k.r() * dur, { '--x': dx + 'px', '--y': dy + 'px', '--s': 2.2 })}
                  />
                </g>
              )
            })}
          </g>
        </>
      )
    case 'neon-horizon':
      return (
        <>
          {baseDefs}
          <rect width="800" height="250" fill={bgUrl} />
          <circle cx="520" cy="125" r="145" fill={gC} opacity="0.6" />
          <circle cx="520" cy="126" r="56" fill={colorC} />
          <g fill={colorB} opacity="0.55">
            <rect x="460" y="130" width="120" height="4" />
            <rect x="460" y="142" width="120" height="6" />
            <rect x="460" y="156" width="120" height="8" />
          </g>
          <path
            d="M0 170 L95 112 L185 152 L285 95 L380 155 L465 128 L575 162 L685 104 L800 146 V250 H0 Z"
            fill={colorA}
            opacity="0.88"
          />
          <path
            d="M0 194 L125 148 L245 186 L360 150 L495 190 L640 144 L800 184 V250 H0 Z"
            fill="#090a14"
            opacity="0.86"
          />
          <g fill={colorC} opacity="0.45">
            {Array.from({ length: 8 }, (_, i) => (
              <rect
                key={i}
                x={445 + (i % 3) * 18}
                y={192 + i * 7}
                width={150 - i * 14}
                height="2.5"
                rx="1.2"
                className="sc-pulse"
                style={time(scaleT(2.6 + (i % 3)), i * 0.4)}
              />
            ))}
          </g>
        </>
      )
    case 'ember-drift':
      return (
        <>
          {baseDefs}
          <rect width="800" height="250" fill={colorA} />
          <ellipse cx="400" cy="255" rx="460" ry="110" fill={gB} opacity="0.85" />
          <ellipse cx="400" cy="260" rx="340" ry="70" fill={gC} opacity="0.7" />
          {Array.from({ length: 28 }, (_, i) => {
            const x = Math.round(k.r() * 800)
            const y = Math.round(135 + k.r() * 125)
            const dur = scaleT(3.5 + k.r() * 3.5)
            const c = i % 2 ? colorC : colorB
            return (
              <g key={i} transform={`translate(${x} ${y})`}>
                <g
                  className="sc-float"
                  style={time(dur, k.r() * dur, {
                    '--x': Math.round((k.r() - 0.5) * 90) + 'px',
                    '--y': Math.round(-120 - k.r() * 90) + 'px',
                    '--rot': Math.round((k.r() - 0.5) * 120) + 'deg',
                    '--o': 0.95,
                  })}
                >
                  <circle r="10" fill={i % 2 ? gC : gB} opacity="0.45" />
                  <circle r={1.6 + (i % 3) * 0.9} fill={c} />
                </g>
              </g>
            )
          })}
        </>
      )
    case 'ocean-waves':
      return (
        <>
          {baseDefs}
          <rect width="800" height="250" fill={bgUrl} />
          <circle cx="630" cy="72" r="95" fill={gC} opacity="0.6" />
          <circle cx="630" cy="72" r="30" fill="#fffdf2" opacity="0.9" />
          {[
            { y: 122, op: 0.36, fill: colorC, dur: 22, back: false },
            { y: 146, op: 0.54, fill: colorB, dur: 16, back: true },
            { y: 174, op: 0.78, fill: colorA, dur: 11, back: false },
            { y: 202, op: 0.95, fill: '#080c18', dur: 8, back: true },
          ].map((wave, idx) => {
            const d = `M0 ${wave.y} Q100 ${wave.y - 20} 200 ${wave.y} T400 ${wave.y} T600 ${wave.y} T800 ${wave.y} V250 H0 Z`
            return (
              <g
                key={idx}
                className={wave.back ? 'sc-pan sc-back' : 'sc-pan'}
                style={time(scaleT(wave.dur), idx * 2.1)}
              >
                <path d={d} fill={wave.fill} opacity={wave.op} />
                <path d={d} transform="translate(800 0)" fill={wave.fill} opacity={wave.op} />
              </g>
            )
          })}
        </>
      )
    case 'prism-mesh':
      return (
        <>
          {baseDefs}
          <rect width="800" height="250" fill={colorA} />
          <g className="sc-bob" style={time(scaleT(7), 0, { '--a': '14px' })}>
            <circle cx="190" cy="95" r="190" fill={gB} opacity="0.85" />
          </g>
          <g className="sc-bob" style={time(scaleT(8.5), 2.5, { '--a': '18px' })}>
            <circle cx="610" cy="145" r="210" fill={gC} opacity="0.8" />
          </g>
          <g fill="none" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="1.2">
            <polygon points="110,20 260,180 40,220" />
            <polygon points="480,10 720,90 540,240" />
            <polygon points="290,40 490,110 340,235" />
          </g>
          {Array.from({ length: 14 }, (_, i) => (
            <circle
              key={i}
              cx={Math.round(k.r() * 800)}
              cy={Math.round(k.r() * 250)}
              r={1 + (i % 3) * 0.7}
              fill="#fff"
              className="sc-twinkle"
              style={time(scaleT(2.5 + k.r() * 2.5), k.r() * 5)}
            />
          ))}
        </>
      )
    case 'floating-orbs':
      return (
        <>
          {baseDefs}
          <rect width="800" height="250" fill={bgUrl} />
          {Array.from({ length: 14 }, (_, i) => {
            const x = Math.round(40 + k.r() * 720)
            const y = Math.round(25 + k.r() * 200)
            const r = Math.round(16 + k.r() * 44)
            const dur = scaleT(4.5 + k.r() * 5)
            return (
              <g key={i} transform={`translate(${x} ${y})`}>
                <g className="sc-bob" style={time(dur, k.r() * dur, { '--a': `${6 + (i % 4) * 4}px` })}>
                  <circle r={r} fill={i % 2 ? gC : gB} opacity={0.42 + (i % 3) * 0.14} />
                  <circle r={Math.max(3, r * 0.22)} fill="#ffffff" opacity="0.55" />
                </g>
              </g>
            )
          })}
        </>
      )
    case 'aurora-ribbons':
    default:
      return (
        <>
          {baseDefs}
          <rect width="800" height="250" fill={colorA} />
          <rect width="800" height="250" fill={bgUrl} opacity="0.4" />
          {Array.from({ length: 36 }, (_, i) => (
            <circle
              key={i}
              cx={Math.round(k.r() * 800)}
              cy={Math.round(k.r() * 165)}
              r={0.6 + (i % 3) * 0.45}
              fill="#ffffff"
              opacity={0.35 + (i % 5) * 0.12}
              className={i % 3 === 0 ? 'sc-twinkle' : undefined}
              style={i % 3 === 0 ? time(scaleT(2.5 + k.r() * 3), k.r() * 5) : undefined}
            />
          ))}
          <g className="sc-aurora" style={time(scaleT(11), 0)}>
            <path
              d="M-40 165 C 120 45, 290 195, 470 70 C 620 -15, 730 135, 850 60 L850 220 L-40 220 Z"
              fill={colorB}
              opacity="0.34"
            />
          </g>
          <g className="sc-aurora" style={time(scaleT(14), 4.5)}>
            <path
              d="M-30 190 C 160 85, 320 20, 520 120 C 660 185, 740 50, 840 105 L840 245 L-30 245 Z"
              fill={colorC}
              opacity="0.36"
            />
          </g>
          <path
            d="M0 205 L110 175 L230 200 L370 168 L510 196 L660 170 L800 195 V250 H0 Z"
            fill="#070812"
            opacity="0.72"
          />
        </>
      )
  }
}

export const PortalBannerScene = memo(function PortalBannerScene({ item }: { item: PortalItem }) {
  const uid = useId()
  const blobUrl = usePortalAsset(item.assetUrl)
  const cfg = item.config || {}
  const colorA = safePortalColor(cfg.colorA, '#14172b')
  const colorB = safePortalColor(cfg.colorB, '#5e42d6')
  const colorC = safePortalColor(cfg.colorC, '#6df5d5')
  const angle = safePortalNumber(cfg.angle, 0, 360, 135)
  const speed = safePortalSpeed(cfg.speed, 1)

  if (item.assetUrl) {
    if (!blobUrl) {
      return (
        <div
          className="sc-scene pc-portal-scene-fallback"
          style={{ background: `linear-gradient(${angle}deg, ${colorA}, ${colorB})` }}
          aria-hidden
        />
      )
    }
    return (
      <img
        ref={pauseOffscreen}
        className="pc-portal-scene-img"
        data-portal-scene={item.id}
        src={blobUrl}
        alt=""
        draggable={false}
      />
    )
  }

  const template = typeof cfg.template === 'string' ? cfg.template : 'aurora-ribbons'
  return (
    <svg
      ref={pauseOffscreen}
      className="sc-scene pc-portal-scene"
      data-portal-scene={item.id}
      data-template={template}
      viewBox="0 0 800 250"
      preserveAspectRatio="xMidYMid slice"
      style={{ '--p-speed': String(speed) } as CSSProperties}
      aria-hidden
      focusable="false"
    >
      {sceneTemplateArt(template, uid, item.id, colorA, colorB, colorC, angle, speed)}
    </svg>
  )
})

function scatterPortal(
  count: number,
  motion: string,
  speed: number,
  draw: (i: number) => ReactNode,
) {
  return Array.from({ length: count }, (_, i) => {
    const x = 10 + ((i * 227 + Math.floor(i / 4) * 37) % 380)
    const y = 8 + ((i * 53 + Math.floor(i / 3) * 19) % 109)
    const baseDur = motion === 'rain' ? 1.15 + (i % 3) * 0.24 : 3.2 + (i % 5) * 0.72
    const dur = baseDur / speed
    return (
      <g key={i} transform={`translate(${x} ${y}) scale(${0.45 + ((i * 19) % 11) / 18})`}>
        <g
          className={'fx-' + motion}
          style={{
            animationDelay: (-i * 1.37) / speed + 's',
            animationDuration: dur.toFixed(2) + 's',
          }}
        >
          {draw(i)}
        </g>
      </g>
    )
  })
}

function effectTemplateArt(
  template: string,
  uid: string,
  colorA: string,
  colorB: string,
  density: number,
  speed: number,
): ReactNode {
  const glowA = `url(#${uid}ea)`
  const glowB = `url(#${uid}eb)`
  const starPath = <path d="M0 -11Q1 -1 9 0Q1 1 0 11Q-1 1 -9 0Q-1 -1 0 -11" />

  switch (template) {
    case 'snow':
      return scatterPortal(density, 'fall', speed, (i) =>
        i % 3 ? (
          <circle r={2.2 + (i % 4) * 0.9} fill={i % 2 ? colorA : '#ffffff'} opacity="0.88" />
        ) : (
          <g className="fx-turn" stroke={colorB} strokeWidth="1.6" fill="none">
            {[0, 60, 120].map((deg) => (
              <path key={deg} transform={`rotate(${deg})`} d="M0 -9V9" />
            ))}
          </g>
        ),
      )
    case 'petals':
      return scatterPortal(density, 'fall', speed, (i) => (
        <g className="fx-turn" fill={i % 2 ? colorA : colorB} opacity="0.9">
          <path d="M0 -9C5 -5 6 4 0 9C-6 4 -5 -5 0 -9Z" />
        </g>
      ))
    case 'rain':
      return scatterPortal(Math.min(48, Math.round(density * 1.6)), 'rain', speed, (i) => (
        <path
          stroke={i % 2 ? colorA : colorB}
          strokeWidth={1 + (i % 3) * 0.45}
          strokeLinecap="round"
          opacity="0.78"
          d="M0 0L7 -24"
        />
      ))
    case 'orbs':
      return scatterPortal(Math.max(8, Math.round(density * 0.7)), 'drift', speed, (i) => (
        <g className="fx-wink" style={{ animationDelay: -i * 0.35 + 's' }}>
          <circle r="18" fill={i % 2 ? glowA : glowB} opacity="0.7" />
          <circle r="4.5" fill={i % 2 ? colorA : colorB} opacity="0.9" />
        </g>
      ))
    case 'stars':
      return scatterPortal(density, 'wink', speed, (i) => (
        <g fill={i % 3 === 0 ? '#ffffff' : i % 2 ? colorA : colorB}>
          <circle r="15" fill={i % 2 ? glowA : glowB} opacity="0.55" />
          {starPath}
        </g>
      ))
    case 'scanlines':
      return (
        <>
          <g fill={colorA} opacity="0.16">
            {Array.from({ length: 32 }, (_, i) => (
              <rect key={i} y={i * 4} width="400" height="1.5" />
            ))}
          </g>
          <g className="fx-sprint" style={{ animationDuration: (3 / speed).toFixed(2) + 's' }}>
            <rect x="-26" y="0" width="26" height="125" fill={colorB} opacity="0.24" />
            <line x1="0" y1="0" x2="0" y2="125" stroke={colorA} strokeWidth="2" opacity="0.85" />
          </g>
        </>
      )
    case 'embers':
      return scatterPortal(density, 'rise', speed, (i) => (
        <>
          <circle r="18" fill={i % 2 ? glowA : glowB} opacity="0.65" />
          <path fill={i % 2 ? colorA : colorB} d="M0 0L-3 -3 2 -12 3 -3Z" />
        </>
      ))
    case 'bubbles':
      return scatterPortal(Math.max(8, Math.round(density * 0.8)), 'rise', speed, (i) => (
        <g transform={`scale(${0.6 + (i % 4) * 0.25})`}>
          <circle r="10" fill={i % 2 ? colorA : colorB} fillOpacity="0.18" stroke={i % 2 ? colorB : colorA} />
          <path d="M-6 -3Q-5 -6 0 -7" fill="none" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
        </g>
      ))
    case 'sparks':
    default:
      return scatterPortal(density, 'rise', speed, (i) => (
        <g fill={i % 2 ? colorA : colorB}>
          <circle r="16" fill={i % 2 ? glowA : glowB} opacity="0.65" />
          {starPath}
        </g>
      ))
  }
}

export const PortalBannerEffect = memo(function PortalBannerEffect({ item }: { item: PortalItem }) {
  const uid = useId()
  const blobUrl = usePortalAsset(item.assetUrl)
  const cfg = item.config || {}
  const opacity = safePortalNumber(cfg.opacity, 0.1, 1, 0.9)

  if (item.assetUrl) {
    if (!blobUrl) return null
    return (
      <img
        ref={pauseOffscreen}
        className="pc-effect pc-portal-effect-img"
        data-portal-effect={item.id}
        src={blobUrl}
        alt=""
        draggable={false}
        style={{ opacity }}
      />
    )
  }

  const template = typeof cfg.template === 'string' ? cfg.template : 'sparks'
  const colorA = safePortalColor(cfg.colorA, '#fff29c')
  const colorB = safePortalColor(cfg.colorB, '#79e6ff')
  const density = Math.round(safePortalNumber(cfg.density, 6, 42, 22))
  const speed = safePortalSpeed(cfg.speed, 1)

  return (
    <svg
      ref={pauseOffscreen}
      className="pc-effect pc-portal-effect"
      data-portal-effect={item.id}
      data-template={template}
      viewBox="0 0 400 125"
      preserveAspectRatio="xMidYMid slice"
      style={{ '--p-speed': String(speed), opacity } as CSSProperties}
      aria-hidden
      focusable="false"
    >
      <defs>
        <Glow id={uid + 'ea'} color={colorA} opacity={0.85} />
        <Glow id={uid + 'eb'} color={colorB} opacity={0.85} />
      </defs>
      {effectTemplateArt(template, uid, colorA, colorB, density, speed)}
    </svg>
  )
})
