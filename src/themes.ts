// The app color themes and the matching profile card palettes. IDs are saved on each PC, so keep them
// stable and never reuse one. Every theme has an accent, a window base and a second light, `glow`, for the
// backdrop. `card` is the lighter base for profile cards.
export type AppTheme = {
  id: string
  name: string
  accent: string
  base: string
  glow: string
}

const collection = [
  ['neon-alley', 'Neon Alley', '#ff6fae', '#13111f', '#2fd6ff', '#2b2760'],
  ['deep-reef', 'Deep Reef', '#ff9f80', '#071e26', '#16c2b0', '#0f4a58'],
  ['matcha', 'Matcha', '#c9dc93', '#191e16', '#6f9f5c', '#3c4a2c'],
  ['espresso', 'Espresso', '#e9bd8f', '#1d1613', '#a0592f', '#50362a'],
  ['cobalt', 'Cobalt', '#84abff', '#0a1122', '#2c5cff', '#1b3479'],
  ['persimmon', 'Persimmon', '#ff8f47', '#201417', '#cc3340', '#6b2a2c'],
  ['byzantium', 'Byzantium', '#f2cc62', '#1f1029', '#9a43cc', '#4b2065'],
  ['fjord', 'Fjord', '#a5dcec', '#151e28', '#5b93d6', '#34506b'],
  ['sakura-night', 'Sakura Night', '#ffc4d8', '#1b1822', '#c0527f', '#563449'],
  ['emerald', 'Emerald', '#45e2a4', '#0a1a15', '#0f9a72', '#0d4a38'],
  ['patina', 'Patina', '#62e0cf', '#201a15', '#bb7a3a', '#5a4129'],
  ['graphite', 'Graphite', '#e8eaf0', '#17181b', '#767e8e', '#3a3d46'],
  ['vaporwave', 'Vaporwave', '#7ff2e2', '#231434', '#ff63d3', '#552a78'],
  ['bordeaux', 'Bordeaux', '#f5d7b5', '#260e17', '#b21d43', '#66162f'],
  ['voltage', 'Voltage', '#ffe34f', '#0e0e11', '#ffab00', '#38331a'],
  ['amethyst', 'Amethyst', '#c09aff', '#17122b', '#6f43f5', '#3c2a80'],
  ['abyss', 'Abyss', '#55d4ff', '#050b13', '#0b6d9e', '#0c3a58'],
  ['copper-sky', 'Copper Sky', '#93cbff', '#251813', '#df7640', '#6e3b25'],
  ['citrus-bay', 'Citrus Bay', '#ffb84f', '#0d1a32', '#2f82e6', '#1b3f74'],
  ['lotus-pond', 'Lotus Pond', '#ffa3cf', '#0d1e18', '#2fb380', '#1d5140'],
] as const

export const defaultTheme: AppTheme = {
  id: 'lucid',
  name: 'Lucid',
  accent: '#b5f369',
  base: '#141519',
  glow: '#b5f369',
}
export const appThemes: readonly AppTheme[] = [
  defaultTheme,
  ...collection.map(([id, name, accent, base, glow]) => ({ id, name, accent, base, glow })),
]

// Profile cards store the two chosen colors, so profiles saved with a retired palette keep their look.
// The first entry is the look of every profile without its own colors.
export const profileThemes: readonly (readonly [name: string, accent: string, card: string])[] = [
  ['Twilight', '#baafff', '#372a62'],
  ...collection.map(([, name, accent, , , card]) => [name, accent, card] as const),
]

// Lucid 1.0.46 and earlier saved the position in a list of 24 themes. Each retired theme leads to the
// closest one in the new collection.
export const retiredThemes = [
  'lucid',
  'emerald',
  'amethyst',
  'fjord',
  'persimmon',
  'sakura-night',
  'emerald',
  'cobalt',
  'espresso',
  'bordeaux',
  'amethyst',
  'abyss',
  'amethyst',
  'voltage',
  'lotus-pond',
  'amethyst',
  'espresso',
  'matcha',
  'graphite',
  'graphite',
  'espresso',
  'abyss',
  'sakura-night',
  'graphite',
] as const

// Portal themes keep their `portal:` prefix. Anything unknown returns to the default.
export function savedTheme(value: string | null | undefined): string {
  const saved = value || ''
  if (saved.startsWith('portal:') && saved.length > 'portal:'.length) return saved
  if (/^\d+$/.test(saved)) return retiredThemes[Number(saved)] ?? defaultTheme.id
  return appThemes.some((theme) => theme.id === saved) ? saved : defaultTheme.id
}

type Rgb = [number, number, number]
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const toHex = (rgb: Rgb) =>
  '#' +
  rgb
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
export const mix = (a: string, b: string, share: number) => {
  const under = channels(b)
  return toHex(channels(a).map((v, i) => v * share + under[i] * (1 - share)) as Rgb)
}
const luminance = (hex: string) =>
  channels(hex).reduce((sum, c, i) => {
    const v = c / 255
    return sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  }, 0)
export function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

// Color inputs and the mixing above need six digits. Portal also accepts #rgb, #rgba and #rrggbbaa.
export function fullHex(value: string) {
  const digits = value.slice(1)
  return (
    '#' + (digits.length < 6 ? [...digits].map((c) => c + c).join('') : digits).slice(0, 6)
  ).toLowerCase()
}

// Secondary text on the lightest panel sets the limit. A brighter base is darkened until it is readable.
const quiet = '#a3a5af'
export function readableBase(base: string) {
  let out = base
  for (let i = 0; i < 24 && contrast(quiet, mix('#ffffff', out, 0.09)) < 4.5; i++)
    out = mix(out, '#070811', 0.85)
  return out
}

export function paintTheme({ id, accent, base, glow }: AppTheme) {
  const root = document.documentElement
  root.style.setProperty('--green', accent)
  root.style.setProperty('--tone', base)
  root.style.setProperty('--glow', glow)
  root.toggleAttribute('data-tinted', id !== defaultTheme.id)
}
