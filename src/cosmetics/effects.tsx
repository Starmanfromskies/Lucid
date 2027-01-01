import { memo, useId, type ReactNode } from 'react'
import { Glow } from './scenesKit'
import { pauseOffscreen } from './motion'
import './effects.css'

type Effect = { id: string; label: string; group: string; vip?: boolean }
export const effects: Effect[] = [
  { id: '', label: 'None', group: 'Classic' },
  { id: 'meteor', label: 'Comet', group: 'Classic' },
  { id: 'petals', label: 'Petals', group: 'Classic' },
  { id: 'aurora', label: 'Aurora', group: 'Classic' },
  { id: 'eclipse', label: 'Eclipse', group: 'Classic' },
  { id: 'coins', label: 'Coin shower', group: 'Arcade' },
  { id: 'oneup', label: 'Extra life', group: 'Arcade' },
  { id: 'boost', label: 'Speed boost', group: 'Arcade' },
  { id: 'level', label: 'Level up', group: 'Arcade' },
  { id: 'confetti', label: 'Victory', group: 'Arcade' },
  { id: 'beat', label: 'Bass drop', group: 'Arcade' },
  { id: 'pulse', label: 'Pulse line', group: 'Cyber' },
  { id: 'scanner', label: 'Sweep', group: 'Cyber' },
  { id: 'hexes', label: 'Force field', group: 'Cyber' },
  { id: 'packet', label: 'Bit rain', group: 'Cyber' },
  { id: 'shards', label: 'Signal loss', group: 'Cyber' },
  { id: 'rails', label: 'Light trails', group: 'Cyber' },
  { id: 'embers', label: 'Hot embers', group: 'Elemental' },
  { id: 'snow', label: 'First snow', group: 'Elemental' },
  { id: 'storm', label: 'Chain lightning', group: 'Elemental' },
  { id: 'bubbles', label: 'Deep dive', group: 'Elemental' },
  { id: 'rain', label: 'Cloudburst', group: 'Elemental' },
  { id: 'wind', label: 'West wind', group: 'Elemental' },
  { id: 'runes', label: 'Spell circle', group: 'Mythic' },
  { id: 'crystals', label: 'Soul gems', group: 'Mythic' },
  { id: 'fireflies', label: 'Lantern flies', group: 'Mythic' },
  { id: 'wings', label: 'Moon moths', group: 'Mythic' },
  { id: 'thorns', label: 'Briar rose', group: 'Mythic' },
  { id: 'spirits', label: 'Ghost lights', group: 'Mythic' },
  { id: 'nova', label: 'Starburst', group: 'Cosmic' },
  { id: 'orbitals', label: 'Satellites', group: 'Cosmic' },
  { id: 'chart', label: 'Star map', group: 'Cosmic' },
  { id: 'rift', label: 'Gravity well', group: 'Cosmic' },
  { id: 'rays', label: 'Solar beams', group: 'Cosmic' },
  { id: 'moons', label: 'Lunar phases', group: 'Cosmic' },
]

function repeat(count: number, draw: (i: number) => ReactNode) {
  return Array.from({ length: count }, (_, i) => <g key={i}>{draw(i)}</g>)
}

const star = <path d="M0 -12Q1 -1 10 0Q1 1 0 12Q-1 1 -10 0Q-1 -1 0 -12" />
const heart = <path d="M-12 -6h3v-4h6v3h6v-3h6v4h3v8H9v3H6v3H3v3h-6V8h-3V5h-3V2h-3Z" />

// Positions remain visible as a still illustration when animations are disabled.
// Keep transforms for placement on a separate group from the animated elements.
function scatter(count: number, motion: string, draw: (i: number) => ReactNode) {
  return repeat(count, (i) => {
    const x = 12 + ((i * 233 + Math.floor(i / 5) * 31) % 376)
    const y = 10 + ((i * 47 + Math.floor(i / 3) * 17) % 105)
    return (
      <g transform={`translate(${x} ${y}) scale(${0.42 + ((i * 17) % 12) / 19})`}>
        <g
          className={'fx-' + motion}
          style={{
            animationDelay: -i * 1.71 + 's',
            animationDuration: (motion === 'rain' ? 1.2 + (i % 3) * 0.24 : 3.4 + (i % 5) * 0.79) + 's',
          }}
        >
          {draw(i)}
        </g>
      </g>
    )
  })
}

function art(id: string, uid: string, colors: Set<string>) {
  const halo = (color: string, r = 18) => {
    colors.add(color)
    return <circle r={r} fill={'url(#' + uid + color.slice(1) + ')'} />
  }
  const spark = (color: string) => (
    <>
      {halo(color)}
      {star}
    </>
  )
  switch (id) {
    case 'coins':
      return scatter(14, 'fall', () => (
        <g className="fx-flip">
          <circle r="10" fill="#d67111" stroke="#fff094" strokeWidth="2" />
          <circle r="7" fill="#ffd743" />
          <path fill="#fffadc" d="M-3 -5H1V5H-3Z" />
        </g>
      ))
    case 'oneup':
      return scatter(12, 'rise', (i) => (
        <g className="fx-beat" fill={i % 3 ? '#ff568c' : '#ffb4f8'} stroke="#650634" strokeWidth="1.5">
          {heart}
          <path d="M-8 -5h4" stroke="white" strokeWidth="3" />
        </g>
      ))
    case 'boost':
      return repeat(4, (i) => (
        <g transform={`translate(0 ${18 + i * 31}) skewX(-14)`}>
          <g
            className="fx-sprint"
            style={{ animationDelay: -i * 0.83 + 's' }}
            fill={i % 2 ? '#faff89' : '#66ffcd'}
          >
            <path d="M-90 0L45 -3V3Z" opacity=".58" />
            {repeat(4, (j) => (
              <path
                opacity={0.28 + j * 0.22}
                transform={`translate(${45 + j * 14})`}
                d="M0 -10L10 0L0 10H7L17 0L7 -10Z"
              />
            ))}
          </g>
        </g>
      ))
    case 'level':
      return scatter(11, 'rise', (i) => (
        <g fill={i % 2 ? '#8fff75' : '#79f6fc'}>
          <path d="M-11 0L0 -11 11 0V6L0 -5 -11 6ZM-11 9L0 -2 11 9V14L0 3 -11 14Z" />
          <path d="M0 16V35" stroke="white" opacity=".5" />
        </g>
      ))
    case 'confetti':
      return scatter(46, 'fall', (i) => (
        <rect
          className="fx-turn"
          width="6"
          height="13"
          rx="1"
          fill={['#ffc645', '#f186ff', '#84fff5', '#ff5377', '#fff'][i % 5]}
        />
      ))
    case 'beat':
      return repeat(48, (i) => (
        <g transform={`translate(${i * 8.5} 125)`}>
          <rect
            className="fx-eq"
            style={{ animationDelay: -i * 0.31 + 's' }}
            y={-13 - ((i * 29) % 43)}
            width="5.5"
            height="62"
            rx="2.5"
            opacity=".8"
            fill={i % 8 < 4 ? '#ff8ae2' : '#60fff4'}
          />
        </g>
      ))
    case 'pulse':
      return (
        <g fill="none" stroke="#6bfff2">
          <path strokeWidth="6" opacity=".2" d="M0 65H136L155 47 170 95 194 24 213 77 226 65H400" />
          <path strokeWidth="2" d="M0 65H136L155 47 170 95 194 24 213 77 226 65H400" />
          <circle r="4" fill="white" className="fx-heartbeat" />
        </g>
      )
    case 'scanner':
      return (
        <g fill="none" stroke="#86faff">
          <path strokeWidth="2" d="M10 40V10H50M350 10H390V40M10 85V115H50M350 115H390V85" />
          <path strokeDasharray="1 9" strokeWidth="6" d="M65 12H335M65 113H335" />
          <g className="fx-sprint">
            <path opacity=".2" strokeWidth="24" d="M-12 0V125" />
            <path strokeWidth="2" d="M0 0V125" />
          </g>
        </g>
      )
    case 'hexes':
      return repeat(23, (i) => (
        <g
          transform={`translate(${(i % 8) * 53 + (Math.floor(i / 8) % 2) * 26} ${19 + Math.floor(i / 8) * 45})`}
        >
          <path
            className="fx-wink"
            style={{ animationDelay: -i * 0.39 + 's' }}
            d="M0 -28L24 -14V14L0 28 -24 14V-14Z"
            stroke="#9dffff"
            strokeWidth="1.4"
            fill="#53caff"
            fillOpacity=".15"
          />
        </g>
      ))
    case 'packet':
      return scatter(26, 'fall', (i) => (
        <path
          d={i % 2 ? 'M0 -44V0H6V-12H0' : 'M0 -35V-14M-3 -8L1 -12V2'}
          stroke="#79ffb5"
          strokeDasharray="5 2"
          strokeWidth="2"
          fill="none"
        />
      ))
    case 'shards':
      return scatter(26, 'jump', (i) => (
        <g opacity=".8">
          <rect width={10 + (i % 6) * 12} height={3 + (i % 6)} fill={i % 2 ? '#ff3e9b' : '#36fffa'} />
          <rect x="-7" y="-3" width="21" height="2" />
        </g>
      ))
    case 'rails':
      return repeat(6, (i) => (
        <g transform={`translate(0 ${i * 22})`} fill="none" stroke={i % 2 ? '#fd83ff' : '#8fcaff'}>
          <path d="M0 0H120L144 16H268L289 0H400" opacity=".4" />
          <path
            className="fx-dash"
            style={{ animationDelay: -i * 0.6 + 's' }}
            strokeDasharray="46 374"
            strokeWidth="2.4"
            d="M0 0H120L144 16H268L289 0H400"
          />
        </g>
      ))
    case 'embers':
      return scatter(36, 'rise', () => (
        <>
          {halo('#ff4216', 26)}
          <path fill="#ffdb6a" d="M0 0L-3 -3 3 -13 2 -3Z" />
        </>
      ))
    case 'snow':
      return scatter(34, 'fall', (i) =>
        i % 3 ? (
          <circle r={2 + (i % 4)} opacity=".8" />
        ) : (
          <g className="fx-turn" stroke="#d7faff" strokeWidth="2">
            {repeat(6, (j) => (
              <path transform={`rotate(${j * 60})`} d="M0 0V-12M-4 -9L0 -5 4 -9" fill="none" />
            ))}
          </g>
        ),
      )
    case 'storm':
      return repeat(3, (i) => (
        <g
          transform={`translate(${82 + i * 147} -4) scale(${i % 2 ? -1 : 1} 1)`}
          className="fx-flash"
          style={{ animationDelay: -i * 2.7 + 's' }}
        >
          <path
            fill="#9995ff"
            stroke="#bfabff"
            strokeWidth="4"
            opacity=".56"
            d="M0 0L-30 65 -9 58 -54 136 2 47 -18 54Z"
          />
          <path d="M0 0L-30 65 -9 58 -54 136 2 47 -18 54Z" />
          <path fill="none" stroke="#f8faff" d="M-19 41L-47 55 -42 56 -61 76M-24 82L-5 89 13 113" />
        </g>
      ))
    case 'bubbles':
      return scatter(18, 'rise', (i) => (
        <g transform={`scale(${0.5 + (i % 4) * 0.3})`}>
          <circle r="11" fill="#52d9ff" fillOpacity=".17" stroke="#bafcff" />
          <path d="M-7 -3Q-6 -7 0 -8" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" />
        </g>
      ))
    case 'rain':
      return scatter(60, 'rain', (i) => (
        <path stroke="#b6e4ff" strokeWidth={1 + (i % 3) * 0.45} opacity=".78" d="M0 0L8 -29" />
      ))
    case 'wind':
      return scatter(12, 'breeze', (i) => (
        <g transform={`rotate(${i % 2 ? 25 : -18})`} fill={i % 3 ? '#acff96' : '#ffce75'}>
          <path d="M-17 0Q-10 -12 12 0Q-6 13 -17 0" />
          <path fill="#43784e" d="M-19 0H7L-10 2Z" />
        </g>
      ))
    case 'runes':
      return (
        <g transform="translate(276 62)" stroke="#ffe8ae" fill="none">
          <g className="fx-orbit">
            <circle r="59" />
            <circle r="55" strokeDasharray="1 5" strokeWidth="4" />
            <circle r="40" />
            {repeat(12, (i) => (
              <path
                transform={`rotate(${i * 30})`}
                d={i % 2 ? 'M0 -43V-51M-4 -47L0 -51 4 -47' : 'M0 -43L4 -47 0 -51 -4 -47Z'}
              />
            ))}
            <path d="M0 -40L35 20H-35ZM0 40L35 -20H-35Z" />
          </g>
          <g className="fx-beat" fill="#ffeca1">
            {spark('#ffc64a')}
          </g>
        </g>
      )
    case 'crystals':
      return scatter(12, 'drift', (i) => (
        <g transform={`rotate(${i % 2 ? 21 : -21})`}>
          {halo('#9f54ff', 25)}
          <path d="M0 -18L9 -4 0 18 -9 -4Z" fill="#9d86ff" stroke="#e8cdff" />
          <path d="M0 -18V18L-9 -4Z" fill="#fea9ff" />
          <path d="M0 -18V-2L-9 -4Z" />
        </g>
      ))
    case 'fireflies':
      return scatter(27, 'drift', (i) => (
        <g className="fx-wink" style={{ animationDelay: -i * 0.17 + 's' }}>
          {halo('#c6ff29', 20)}
          <circle r="3" fill="#ffffae" />
        </g>
      ))
    case 'wings':
      return scatter(9, 'drift', () => (
        <g className="fx-flip">
          <path fill="#b9ffff" d="M0 0Q-24 -20 -15 -3L-9 1Q-13 12 0 4Q13 12 9 1L15 -3Q24 -20 0 0" />
          <path fill="#7f79ff" d="M0 1L-14 -6 -6 0 -8 6ZM0 1L14 -6 6 0 8 6Z" />
        </g>
      ))
    case 'thorns':
      return repeat(2, (i) => (
        <g transform={i ? 'translate(400 125) rotate(180)' : ''}>
          <path stroke="#ef678f" strokeWidth="3" fill="none" d="M-10 113Q50 93 30 55T98 12Q150 48 190 -5" />
          <path
            fill="#fb709c"
            d="M11 103L36 110 18 98M34 79L53 64 34 71M57 5L74 21 72 7M120 24L142 6 136 24"
          />
          {repeat(3, (j) => (
            <g transform={['translate(30 55)', 'translate(98 13)', 'translate(9 104)'][j]}>
              <g className="fx-turn">
                {repeat(6, (k) => (
                  <ellipse
                    transform={`rotate(${k * 60})`}
                    cy="-8"
                    rx="6"
                    ry="9"
                    fill="#ff91b6"
                    stroke="#a21850"
                  />
                ))}
              </g>
              <circle r="5" fill="#ffed87" />
            </g>
          ))}
        </g>
      ))
    case 'spirits':
      return scatter(9, 'rise', () => (
        <>
          {halo('#41ffe6', 30)}
          <path fill="#bafffa" d="M0 10Q-13 9 -7 -3Q3 -15 -2 -23Q3 -21 5 -10L8 -14Q15 6 0 10" />
          <circle r="5" />
        </>
      ))
    case 'nova':
      return scatter(20, 'wink', (i) => <g className="fx-turn">{spark(i % 2 ? '#ffbe53' : '#ff83da')}</g>)
    case 'orbitals':
      return (
        <g transform="translate(210 64) rotate(-12)">
          {repeat(3, (i) => (
            <g transform={`rotate(${i * 14}) scale(1 .21)`}>
              <circle r={120 + i * 38} stroke="#fff" opacity=".7" fill="none" strokeWidth="2" />
              <g className="fx-orbit" style={{ animationDelay: -i * 5.2 + 's' }}>
                <g transform={`translate(${120 + i * 38}) scale(1 4.76)`}>
                  {halo('#6ae7ff')}
                  <circle r="5" />
                </g>
              </g>
            </g>
          ))}
        </g>
      )
    case 'chart':
      return (
        <>
          <path
            d="M0 77L61 29 107 52 157 19 225 96 272 50 348 63 400 20M61 29L80 96 107 52 225 96 348 63 324 25 272 50"
            fill="none"
            stroke="#c3e3ff"
            opacity=".67"
          />
          {[
            [61, 29],
            [107, 52],
            [157, 19],
            [225, 96],
            [272, 50],
            [348, 63],
            [80, 96],
            [324, 25],
          ].map(([x, y], i) => (
            <g key={x} transform={`translate(${x} ${y})`}>
              <g className="fx-wink" style={{ animationDelay: -i * 0.51 + 's' }}>
                {spark('#79bcff')}
              </g>
            </g>
          ))}
        </>
      )
    case 'rift':
      return (
        <g transform="translate(277 63) rotate(-19) scale(1 .49)">
          <g className="fx-orbit">
            {repeat(8, (i) => (
              <circle
                r={33 + i * 9}
                strokeDasharray={`${70 + i * 21} 52`}
                strokeWidth={5 - i * 0.45}
                stroke={i % 2 ? '#a16aff' : '#ffcaff'}
                fill="none"
                transform={`rotate(${i * 49})`}
              />
            ))}
          </g>
          <circle r="29" fill="#1e0933" stroke="#fff" strokeWidth="3" />
        </g>
      )
    case 'rays':
      return repeat(9, (i) => (
        <g transform={`translate(${i * 61} 0)`}>
          <path
            className="fx-drift"
            fill="#ffe2a1"
            fillOpacity={0.12 + (i % 3) * 0.09}
            style={{ animationDelay: -i * 0.72 + 's' }}
            d="M0 -40H28L-82 180H-144Z"
          />
        </g>
      ))
    case 'moons':
      return repeat(7, (i) => (
        <g
          transform={`translate(${62 + i * 46} ${65 + Math.abs(i - 3) ** 2 * 3}) scale(${i > 3 ? -1 : 1} 1)`}
        >
          <g className="fx-wink" style={{ animationDelay: -i * 0.38 + 's' }}>
            {halo('#eecfff', 24)}
            <circle r="13" fill="#241247" fillOpacity=".6" stroke="#ffe4fc" />
            <path d={`M0 -13A13 13 0 0 1 0 13Q${19 - Math.min(i, 6 - i) * 14} 0 0 -13`} fill="#fff3de" />
          </g>
        </g>
      ))
  }
}

export const BannerOverlay = memo(function BannerOverlay({ id }: { id: string }) {
  const uid = useId()
  const colors = new Set<string>()
  const overlay = art(id, uid, colors)
  return (
    <svg
      ref={pauseOffscreen}
      className="pc-effect"
      data-effect={id}
      viewBox="0 0 400 125"
      preserveAspectRatio="xMidYMid slice"
      fill="white"
      aria-hidden
      focusable="false"
    >
      <defs>
        {[...colors].map((color) => (
          <Glow key={color} id={uid + color.slice(1)} color={color} />
        ))}
      </defs>
      {overlay}
    </svg>
  )
})
