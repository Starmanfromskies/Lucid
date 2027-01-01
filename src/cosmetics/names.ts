import { findPortalNameStyle } from '../portal'

// Display name styles. IDs are saved in profiles, so never rename or remove one.
// The look of every style lives in names.css, keyed by `data-style` on the DisplayName span.
export type NameStyle = { id: string; label: string; vip?: boolean; group: string }

export const nameStyles: NameStyle[] = [
  { id: '', label: 'Classic', group: 'Classic' },
  { id: 'tint', label: 'Tint', group: 'Classic' },
  { id: 'neon', label: 'Neon', group: 'Classic' },
  { id: 'serif', label: 'Serif', group: 'Classic' },
  { id: 'mono', label: 'Mono', group: 'Classic' },
  { id: 'prism', label: 'Prism', group: 'Classic' },
  { id: 'neonpulse', label: 'Neon Pulse', group: 'Neon' },
  { id: 'neonflicker', label: 'Flicker Tube', group: 'Neon' },
  { id: 'neondual', label: 'Dual Neon', group: 'Neon' },
  { id: 'neonsign', label: 'Night Sign', group: 'Neon' },
  { id: 'blacklight', label: 'Blacklight', group: 'Neon' },
  { id: 'synthwave', label: 'Synthwave', group: 'Neon' },
  { id: 'pixeldrop', label: 'Pixel Drop', group: 'Arcade' },
  { id: 'bitsteps', label: '8-Bit Steps', group: 'Arcade' },
  { id: 'coinshine', label: 'Coin Shine', group: 'Arcade' },
  { id: 'hiscore', label: 'High Score', group: 'Arcade' },
  { id: 'powerup', label: 'Power Up', group: 'Arcade' },
  { id: 'crt', label: 'CRT Phosphor', group: 'Arcade' },
  { id: 'glitch', label: 'Glitch Split', group: 'Cyber' },
  { id: 'scansweep', label: 'Scan Sweep', group: 'Cyber' },
  { id: 'chromatic', label: 'Chromatic', group: 'Cyber' },
  { id: 'hologram', label: 'Hologram', group: 'Cyber' },
  { id: 'overclock', label: 'Overclock', group: 'Cyber' },
  { id: 'datastream', label: 'Datastream', group: 'Cyber' },
  { id: 'wildfire', label: 'Wildfire', group: 'Elemental' },
  { id: 'frostbite', label: 'Frostbite', group: 'Elemental' },
  { id: 'toxic', label: 'Toxic', group: 'Elemental' },
  { id: 'plasma', label: 'Plasma', group: 'Elemental' },
  { id: 'thunder', label: 'Thunderstrike', group: 'Elemental' },
  { id: 'tidal', label: 'Tidal', group: 'Elemental' },
  { id: 'goldfoil', label: 'Gold Foil', group: 'Legendary' },
  { id: 'rarityclimb', label: 'Rarity Climb', group: 'Legendary' },
  { id: 'mythic', label: 'Mythic', group: 'Legendary' },
  { id: 'ascendant', label: 'Ascendant', group: 'Legendary' },
  { id: 'spectrum', label: 'Spectrum', group: 'Legendary' },
  { id: 'starlit', label: 'Starlit', group: 'Legendary' },
]

const byId = new Map(nameStyles.map((style) => [style.id, style]))

// The style a member shows: unknown IDs fall back to Classic ('').
export function shownNameStyle(id: string | undefined) {
  if (!id) return ''
  return byId.get(id)?.id ?? findPortalNameStyle(id)?.id ?? ''
}
