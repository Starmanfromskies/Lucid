// Single source of truth for Lucid feature flags, default roles and animated role badges.
// Shared across the Node server, Lucid desktop client and Lucid Admin without Node-only imports.
// IMPORTANT: Whenever any new user-facing or premium feature is added to Lucid, register it here
// first so Lucid Admin's APP panel, server enforcement and client UI gates stay in sync.

export const DEFAULT_ROLE_ID = 'user'
export const FOUNDER_ROLE_ID = 'founder'
export const VIP_ROLE_ID = 'vip'

export const FEATURE_STATES = ['enabled', 'locked', 'disabled', 'hidden']
export const BADGE_PLACEMENTS = ['hidden', 'profile', 'everywhere']
export const BADGE_SIZES = ['compact', 'standard', 'prominent']

export const FEATURE_GROUPS = [
  {
    id: 'profile',
    label: 'Profile & Identity',
    description: 'Avatars, banners, animated scenes, frames, effects, name styles and server profiles.',
  },
  {
    id: 'stream',
    label: 'Stream Quality & Video',
    description: 'Screen sharing resolutions, frame rates, bitrates, system audio and camera backgrounds.',
  },
  {
    id: 'audio',
    label: 'Voice & Audio',
    description: 'High voice bitrates, neural noise suppression, listening EQ and soundboard.',
  },
  {
    id: 'chat',
    label: 'Chat, Expressions & Files',
    description: 'Tenor GIFs, stickers, animated emoji, super reactions and large file uploads.',
  },
  {
    id: 'app',
    label: 'App & Social',
    description: 'App color themes, custom icons, game activity, server boosts and VIP friend passes.',
  },
  {
    id: 'addons',
    label: 'Server Add-ons',
    description:
      'Add-ons that owners and admins install in a server. Founder and Co-Founder have them by default.',
  },
]

// Roles that start with the add-ons. Every other role gets them from Lucid Admin.
const ADDON_ROLES = ['founder', 'co-founder']

export const FEATURES = [
  // Profile & Identity
  {
    key: 'profile.avatar',
    group: 'profile',
    label: 'Custom Avatar Upload',
    description: 'Upload a custom PNG, JPEG or WebP profile picture.',
    defaultUserState: 'enabled',
  },
  {
    key: 'profile.animatedMedia',
    group: 'profile',
    label: 'Animated GIF Profile Media',
    description: 'Upload animated GIFs for avatar, banner or profile background.',
    defaultUserState: 'enabled',
  },
  {
    key: 'profile.banner',
    group: 'profile',
    label: 'Custom Banner Upload',
    description: 'Upload a custom 3:1 wide banner image on profile cards.',
    defaultUserState: 'enabled',
  },
  {
    key: 'profile.background',
    group: 'profile',
    label: 'Profile Card Background',
    description: 'Upload a custom portrait background wallpaper behind profile content.',
    defaultUserState: 'enabled',
  },
  {
    key: 'profile.scenes',
    group: 'profile',
    label: 'Animated Banner Scenes',
    description: 'Choose from the 30 built-in animated profile banner scenes.',
    defaultUserState: 'enabled',
  },
  {
    key: 'profile.colors',
    group: 'profile',
    label: 'Profile Color Themes',
    description: 'Customize profile card palettes, accent color and base color.',
    defaultUserState: 'enabled',
  },
  {
    key: 'profile.frames',
    group: 'profile',
    label: 'Avatar Frames',
    description: 'Equip decorative animated frames around the avatar.',
    defaultUserState: 'enabled',
  },
  {
    key: 'profile.effects',
    group: 'profile',
    label: 'Banner Effects',
    description: 'Overlay animated visual effects on profile banners.',
    defaultUserState: 'enabled',
  },
  {
    key: 'profile.nameStyles',
    group: 'profile',
    label: 'Display Name Styles',
    description: 'Apply stylized gradients and animated effects to display names.',
    defaultUserState: 'enabled',
  },
  {
    key: 'profile.vipCosmetics',
    group: 'profile',
    label: 'Crown Exclusive Cosmetics',
    description: 'Unlock exclusive Royal frame, Eclipse effect and Prism display name style.',
    defaultUserState: 'locked',
  },
  {
    key: 'profile.serverProfiles',
    group: 'profile',
    label: 'Per-Server Profiles',
    description: 'Configure separate custom identity and look per community.',
    defaultUserState: 'enabled',
  },
  {
    key: 'profile.bioAndPronouns',
    group: 'profile',
    label: 'Bio, Pronouns & Custom Status',
    description: 'Edit About Me bio, pronouns and custom status message.',
    defaultUserState: 'enabled',
  },

  // Stream Quality & Video
  {
    key: 'stream.screenShare',
    group: 'stream',
    label: 'Screen Sharing',
    description: 'Share windows or displays live inside voice rooms.',
    defaultUserState: 'enabled',
  },
  {
    key: 'stream.hd1080',
    group: 'stream',
    label: '1080p Full HD Streaming',
    description: 'Stream screen share video at 1080p resolution.',
    defaultUserState: 'enabled',
  },
  {
    key: 'stream.qhd1440',
    group: 'stream',
    label: '1440p QHD Streaming',
    description: 'Stream screen share video at 1440p high detail resolution.',
    defaultUserState: 'enabled',
  },
  {
    key: 'stream.uhd4k',
    group: 'stream',
    label: '4K (2160p) Ultra HD Streaming',
    description: 'Stream screen share video at 4K 2160p resolution.',
    defaultUserState: 'enabled',
  },
  {
    key: 'stream.fps60',
    group: 'stream',
    label: '60 FPS Smooth Streaming',
    description: 'Capture and stream screen shares at 60 frames per second.',
    defaultUserState: 'enabled',
  },
  {
    key: 'stream.highBitrate',
    group: 'stream',
    label: 'High Stream Bitrate (12–64 Mbps)',
    description: 'Select ultra-clear video bitrates above 8 Mbps up to 64 Mbps.',
    defaultUserState: 'enabled',
  },
  {
    key: 'stream.systemAudio',
    group: 'stream',
    label: 'System Audio Sharing',
    description: 'Include Windows desktop audio when sharing your screen.',
    defaultUserState: 'enabled',
  },
  {
    key: 'stream.camera',
    group: 'stream',
    label: 'Camera Video',
    description: 'Publish webcam video inside voice channels and calls.',
    defaultUserState: 'enabled',
  },
  {
    key: 'stream.cameraBackground',
    group: 'stream',
    label: 'Camera Blur & Virtual Backgrounds',
    description: 'Use real-time background blur or custom virtual camera images.',
    defaultUserState: 'enabled',
  },
  {
    key: 'stream.popout',
    group: 'stream',
    label: 'Pop-out Stream Window',
    description: 'Open a live stream in its own resizable window separate from the stage.',
    defaultUserState: 'enabled',
  },
  {
    key: 'stream.audienceTools',
    group: 'stream',
    label: 'Audience Tools (Live Stream Annotations)',
    description:
      'Draw live strokes with animated textures, shapes and text callouts over active screen shares.',
    defaultUserState: 'enabled',
  },

  // Voice & Audio
  {
    key: 'audio.highBitrate',
    group: 'audio',
    label: 'High Voice Bitrate (128–256 kbps)',
    description: 'Configure voice channel or server audio bitrates above 96 kbps.',
    defaultUserState: 'enabled',
  },
  {
    key: 'audio.noiseAi',
    group: 'audio',
    label: 'AI Noise Suppression (RNNoise / GTCRN)',
    description: 'Filter outgoing microphone audio with neural noise reduction.',
    defaultUserState: 'enabled',
  },
  {
    key: 'audio.noiseDfn3',
    group: 'audio',
    label: 'DeepFilterNet 3 Full-Band AI',
    description: 'Enable full-band 48 kHz DeepFilterNet 3 speech enhancement.',
    defaultUserState: 'enabled',
  },
  {
    key: 'audio.listeningEnhancement',
    group: 'audio',
    label: 'Listening Enhancement (Clarity / Studio)',
    description: 'Apply remote voice speech EQ and 4x oversampling Studio mode.',
    defaultUserState: 'enabled',
  },
  {
    key: 'audio.soundboard',
    group: 'audio',
    label: 'Soundboard',
    description: 'Play built-in and shared sound effects inside calls.',
    defaultUserState: 'enabled',
  },
  {
    key: 'audio.customSounds',
    group: 'audio',
    label: 'Custom Soundboard & Entrance Sounds',
    description: 'Import custom audio clips and trigger automatic entrance sounds.',
    defaultUserState: 'enabled',
  },
  {
    key: 'audio.smartUpload',
    group: 'audio',
    label: 'Smart Voice Upload',
    description:
      'Automatically adapts microphone bitrate, packetization and media priority when upload quality drops.',
    defaultUserState: 'enabled',
  },

  // Chat, Expressions & Files
  {
    key: 'chat.tenor',
    group: 'chat',
    label: 'Tenor Online GIFs',
    description: 'Browse, search and share GIFs from Tenor.',
    defaultUserState: 'enabled',
  },
  {
    key: 'chat.expressions',
    group: 'chat',
    label: 'Stickers, Animated Emoji & Local GIFs',
    description: 'Send built-in and custom stickers, animated emoji and GIF library items.',
    defaultUserState: 'enabled',
  },
  {
    key: 'chat.superReactions',
    group: 'chat',
    label: 'Super Reactions',
    description: 'Add glowing animated super reactions to messages.',
    defaultUserState: 'enabled',
  },
  {
    key: 'chat.seen',
    group: 'chat',
    label: 'Seen Count',
    description: 'See how many people have seen a message by pointing at it.',
    defaultUserState: 'enabled',
  },
  {
    key: 'chat.largeFiles',
    group: 'chat',
    label: 'Large File Uploads (8 MiB – 1 GB)',
    description: 'Stream large attachments beyond the standard 8 MiB inline limit.',
    defaultUserState: 'enabled',
  },

  // App & Social
  {
    key: 'app.themes',
    group: 'app',
    label: 'App Color Themes',
    description: 'Switch between the curated Lucid color themes.',
    defaultUserState: 'enabled',
  },
  {
    key: 'app.customColors',
    group: 'app',
    label: 'Custom App Accent & Tint',
    description: 'Define custom accent and window background tint hex colors.',
    defaultUserState: 'enabled',
  },
  {
    key: 'app.customIcon',
    group: 'app',
    label: 'Custom Window & Tray Icon',
    description: 'Customize the Lucid taskbar and system tray icon palette.',
    defaultUserState: 'enabled',
  },
  {
    key: 'app.gameActivity',
    group: 'app',
    label: 'Game Activity Status',
    description: 'Show currently played games and track local playtime history.',
    defaultUserState: 'enabled',
  },
  {
    key: 'app.serverPage',
    group: 'app',
    label: 'Server Picture & Bio',
    description: 'Give a server you manage its own picture and a short bio.',
    defaultUserState: 'enabled',
  },
  {
    key: 'app.boosts',
    group: 'app',
    label: 'Server Boosts',
    description: 'Boost servers to unlock 192–256 kbps voice and booster gem.',
    defaultUserState: 'enabled',
  },
  {
    key: 'app.friendPasses',
    group: 'app',
    label: 'VIP Friend Passes',
    description: 'Share 14-day temporary VIP passes with friends.',
    defaultUserState: 'enabled',
  },
  {
    key: 'app.diagnostics',
    group: 'app',
    label: 'Lucid Diagnostic',
    description:
      'Analyze call, voice upload, GPU encoder and screen-share quality and upload Lucid Diagnostic reports to the server.',
    defaultUserState: 'enabled',
  },

  // Server Add-ons
  {
    key: 'addons.musicBot',
    group: 'addons',
    label: 'Music Bot',
    description: 'Install the music bot in a server, upload songs and control playback in voice rooms.',
    defaultUserState: 'locked',
    defaultRoles: ADDON_ROLES,
  },
  {
    key: 'addons.spotify',
    group: 'addons',
    label: 'Spotify',
    description:
      'Connect a Spotify account, show the current song and listen together in voice rooms. Spotify allows six accounts per app without business access.',
    defaultUserState: 'locked',
    defaultRoles: ADDON_ROLES,
  },
]

export const FEATURE_KEYS = FEATURES.map((f) => f.key)
export const FEATURE_MAP = Object.fromEntries(FEATURES.map((f) => [f.key, f]))

export const BADGE_STYLES = [
  {
    id: 'royal-crown',
    name: 'Royal Crown',
    emoji: '👑',
    description: 'Imperial gold foil sweep with subtle crown radiance',
    primary: '#ffd86b',
    secondary: '#6b4510',
    text: '#fff2c2',
  },
  {
    id: 'liquid-gold',
    name: 'Liquid Gold',
    emoji: '💎',
    description: 'Molten metallic gold sheen gliding smoothly across obsidian',
    primary: '#f6c85f',
    secondary: '#4a3219',
    text: '#ffe6a7',
  },
  {
    id: 'hologram-prism',
    name: 'Hologram Prism',
    emoji: '⚡',
    description: 'Iridescent rainbow holographic spectrum foil shift',
    primary: '#90f2ff',
    secondary: '#8f6bff',
    text: '#ffffff',
  },
  {
    id: 'nebula-crest',
    name: 'Nebula Crest',
    emoji: '🌌',
    description: 'Deep cosmic indigo-violet aurora drift with starlight rim',
    primary: '#a78bfa',
    secondary: '#312e81',
    text: '#ede9fe',
  },
  {
    id: 'emerald-spark',
    name: 'Emerald Spark',
    emoji: '✨',
    description: 'Luminous emerald crystal gradient with specular shimmer',
    primary: '#4ade80',
    secondary: '#064e3b',
    text: '#dcfce7',
  },
  {
    id: 'cyber-pulse',
    name: 'Cyber Pulse',
    emoji: '🧪',
    description: 'Electric cyan scanline beam with neon telemetry glow',
    primary: '#22d3ee',
    secondary: '#083344',
    text: '#cffafe',
  },
  {
    id: 'obsidian-foil',
    name: 'Obsidian Foil',
    emoji: '🖤',
    description: 'Smoked black onyx metallic surface with razor silver glint',
    primary: '#d4d4d8',
    secondary: '#18181b',
    text: '#f4f4f5',
  },
  {
    id: 'crimson-ember',
    name: 'Crimson Ember',
    emoji: '🔥',
    description: 'Volcanic ruby-amber heat breathing glow and flare',
    primary: '#fb7185',
    secondary: '#7f1d1d',
    text: '#ffe4e6',
  },
  {
    id: 'frost-crystal',
    name: 'Frost Crystal',
    emoji: '❄️',
    description: 'Glacial diamond-ice shimmer with crisp specular frost',
    primary: '#7dd3fc',
    secondary: '#0c4a6e',
    text: '#e0f2fe',
  },
  {
    id: 'sakura-bloom',
    name: 'Sakura Bloom',
    emoji: '🌸',
    description: 'Soft rose-blossom silk gradient drift with pearl glow',
    primary: '#f9a8d4',
    secondary: '#701a4e',
    text: '#fce7f3',
  },
  {
    id: 'solar-flare',
    name: 'Solar Flare',
    emoji: '☀️',
    description: 'Champagne-amber corona pulse with radiant edge aura',
    primary: '#fbbf24',
    secondary: '#78350f',
    text: '#fef3c7',
  },
  {
    id: 'amethyst-aura',
    name: 'Amethyst Aura',
    emoji: '🔮',
    description: 'Velvet violet-orchid hypnotic ring shimmer',
    primary: '#c084fc',
    secondary: '#4c1d95',
    text: '#f3e8ff',
  },
  {
    id: 'diamond-facet',
    name: 'Diamond Facet',
    emoji: '💠',
    description: 'Platinum-ice double sparkle flash across faceted glass',
    primary: '#e0f2fe',
    secondary: '#1e3a5f',
    text: '#f8fafc',
  },
  {
    id: 'velvet-ribbon',
    name: 'Velvet Ribbon',
    emoji: '🎖️',
    description: 'Luxury royal burgundy and antique gold satin sheen',
    primary: '#fda4af',
    secondary: '#4c0519',
    text: '#fff1f2',
  },
  {
    id: 'plasma-wave',
    name: 'Plasma Wave',
    emoji: '☄️',
    description: 'Electric magenta-to-cyan kinetic plasma flow',
    primary: '#f472b6',
    secondary: '#1e1b4b',
    text: '#fdf2f8',
  },
  {
    id: 'starlight-halo',
    name: 'Starlight Halo',
    emoji: '🌟',
    description: 'Midnight celestial navy with twinkling gold shimmer',
    primary: '#fde047',
    secondary: '#172554',
    text: '#fef9c3',
  },
  {
    id: 'titanium-crest',
    name: 'Titanium Crest',
    emoji: '🛡️',
    description: 'Brushed aerospace titanium sheen with refined edge light',
    primary: '#cbd5e1',
    secondary: '#1e293b',
    text: '#f1f5f9',
  },
  {
    id: 'aurora-veil',
    name: 'Aurora Veil',
    emoji: '🦋',
    description: 'Northern lights teal-emerald-violet wave ribbon',
    primary: '#5eead4',
    secondary: '#134e4a',
    text: '#ccfbf1',
  },
  {
    id: 'sunset-mirage',
    name: 'Sunset Mirage',
    emoji: '🌅',
    description: 'Warm peach-coral-violet twilight silk gradient shift',
    primary: '#fdba74',
    secondary: '#7c2d12',
    text: '#ffedd5',
  },
  {
    id: 'mint-phantom',
    name: 'Mint Phantom',
    emoji: '🍀',
    description: 'Signature Lucid lime-mint luminous energy sweep',
    primary: '#b5f369',
    secondary: '#1c3314',
    text: '#ecfccb',
  },
]

export const BADGE_STYLE_MAP = Object.fromEntries(BADGE_STYLES.map((s) => [s.id, s]))

export const BADGE_EMOJIS = [
  '👑',
  '💎',
  '⚡',
  '✨',
  '🌌',
  '🧪',
  '🛡️',
  '🔥',
  '❄️',
  '🌸',
  '☀️',
  '🔮',
  '💠',
  '🎖️',
  '☄️',
  '🌟',
  '🦋',
  '🌅',
  '🍀',
  '🚀',
  '🏆',
  '🎯',
  '⚜️',
  '🪐',
  '💫',
  '🪽',
  '🐉',
  '🦁',
  '🦅',
  '🐺',
  '🎭',
  '🎮',
  '🎧',
  '🪄',
  '🖤',
  '👤',
]

// A feature with `defaultRoles` starts enabled for those roles only. Any other feature starts enabled
// for every role above User.
function makeDefaultFeatures(roleId) {
  const map = {}
  for (const f of FEATURES) {
    const enabled = f.defaultRoles ? f.defaultRoles.includes(roleId) : roleId !== DEFAULT_ROLE_ID
    map[f.key] = enabled ? 'enabled' : f.defaultUserState
  }
  return map
}

export const DEFAULT_ROLES = [
  {
    id: 'founder',
    name: 'Founder',
    description: 'Platform founder and full-access owner tier.',
    priority: 100,
    isDefault: false,
    badgeStyle: 'royal-crown',
    badgeEmoji: '👑',
    badgeText: 'Founder',
    badgePlacement: 'everywhere',
    badgeSize: 'prominent',
    features: makeDefaultFeatures('founder'),
  },
  {
    id: 'co-founder',
    name: 'Co-Founder',
    description: 'Co-founder leadership tier with full capabilities.',
    priority: 90,
    isDefault: false,
    badgeStyle: 'nebula-crest',
    badgeEmoji: '🌌',
    badgeText: 'Co-Founder',
    badgePlacement: 'everywhere',
    badgeSize: 'prominent',
    features: makeDefaultFeatures('co-founder'),
  },
  {
    id: 'vip',
    name: 'VIP',
    description: 'Top supporter tier with all exclusive perks.',
    priority: 80,
    isDefault: false,
    badgeStyle: 'liquid-gold',
    badgeEmoji: '💎',
    badgeText: 'VIP',
    badgePlacement: 'everywhere',
    badgeSize: 'standard',
    features: makeDefaultFeatures('vip'),
  },
  {
    id: 'pro',
    name: 'Pro',
    description: 'Power-user tier for high-definition streams and audio.',
    priority: 70,
    isDefault: false,
    badgeStyle: 'hologram-prism',
    badgeEmoji: '⚡',
    badgeText: 'Pro',
    badgePlacement: 'profile',
    badgeSize: 'standard',
    features: makeDefaultFeatures('pro'),
  },
  {
    id: 'plus',
    name: 'Plus',
    description: 'Enhanced membership tier with upgraded customization.',
    priority: 60,
    isDefault: false,
    badgeStyle: 'emerald-spark',
    badgeEmoji: '✨',
    badgeText: 'Plus',
    badgePlacement: 'profile',
    badgeSize: 'standard',
    features: makeDefaultFeatures('plus'),
  },
  {
    id: 'beta-tester',
    name: 'Beta-Tester',
    description: 'Early-access testers validating new Lucid releases.',
    priority: 50,
    isDefault: false,
    badgeStyle: 'cyber-pulse',
    badgeEmoji: '🧪',
    badgeText: 'Beta-Tester',
    badgePlacement: 'profile',
    badgeSize: 'standard',
    features: makeDefaultFeatures('beta-tester'),
  },
  {
    id: 'user',
    name: 'User',
    description: 'Default role assigned automatically to newly registered accounts.',
    priority: 0,
    isDefault: true,
    badgeStyle: 'titanium-crest',
    badgeEmoji: '👤',
    badgeText: 'User',
    badgePlacement: 'hidden',
    badgeSize: 'compact',
    features: makeDefaultFeatures('user'),
  },
]

export function normalizeFeatureState(value, fallback = 'enabled') {
  return FEATURE_STATES.includes(value) ? value : fallback
}

export function normalizeRoleFeatures(raw, roleId = DEFAULT_ROLE_ID) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const defaultMap = makeDefaultFeatures(roleId)
  const out = {}
  for (const key of FEATURE_KEYS) {
    out[key] = normalizeFeatureState(source[key], defaultMap[key])
  }
  return out
}

export function resolveFeatures(roleFeatures, overrides, extraEnabled = []) {
  const out = {}
  const base = roleFeatures && typeof roleFeatures === 'object' ? roleFeatures : {}
  const over = overrides && typeof overrides === 'object' ? overrides : {}
  for (const key of FEATURE_KEYS) {
    const fallback = FEATURE_MAP[key]?.defaultUserState ?? 'enabled'
    let state = normalizeFeatureState(base[key], fallback)
    if (Object.hasOwn(over, key) && FEATURE_STATES.includes(over[key])) state = over[key]
    out[key] = state
  }
  for (const key of extraEnabled) {
    if (Object.hasOwn(out, key) && out[key] === 'locked') out[key] = 'enabled'
  }
  return out
}

export function getFeatureState(features, key, fallback = 'enabled') {
  if (!features || typeof features !== 'object') return fallback
  return normalizeFeatureState(features[key], fallback)
}

export function isFeatureEnabled(features, key, fallback = 'enabled') {
  return getFeatureState(features, key, fallback) === 'enabled'
}

export function featureMessage(state, label) {
  if (state === 'disabled') return 'This feature is currently unavailable.'
  return label ? `${label} is locked for your role.` : 'This feature is locked for your role.'
}
