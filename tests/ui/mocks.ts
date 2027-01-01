// Local preview only. Every request to the configured host is answered here; nothing leaves the PC.
import config from '../../desktop/host.json'
import { encryptionKey, openRequest, secureAction } from './secure'
const host = 'https://' + config.host + (config.port === 443 ? '' : ':' + config.port)
const now = Date.now()
const look = (extra: Record<string, string>) => ({
  bio: 'Testing the new cosmetics.',
  pronouns: 'they/them',
  ...extra,
})
const state: any = {
  me: 1,
  ownerId: 1,
  nodes: [
    { id: 0, name: 'Core', online: true },
    { id: 1, name: 'Frankfurt', host: 'media.example.org', online: true },
    { id: 2, name: 'Offline node', host: 'spare.example.org', online: false },
  ],
  canShare: true,
  passes: [],
  users: [
    {
      id: 1,
      username: 'owner',
      displayName: 'Alex',
      status: 'Building things',
      vip: true,
      online: true,
      voiceId: null,
      streaming: false,
      muted: false,
      deafened: false,
      joined: now - 9e9,
      ...look({ accent: '#b5f369', color: '#294532' }),
    },
    {
      id: 2,
      username: 'mina',
      game: { name: 'Lucid Kart', since: Date.now() - 124000, total: 3000 },
      displayName: 'Mina',
      status: 'In game',
      vip: false,
      online: true,
      voiceId: 11,
      streaming: false,
      muted: false,
      deafened: false,
      ...look({ accent: '#79ddff', color: '#144d69' }),
    },
    {
      id: 3,
      username: 'arash',
      displayName: 'آرش',
      status: '',
      vip: false,
      online: true,
      voiceId: 11,
      streaming: true,
      muted: true,
      deafened: false,
      ...look({}),
    },
    {
      id: 4,
      username: 'kai',
      lastSeen: Date.now() - 3600000,
      displayName: 'Kai Storm',
      status: 'AFK',
      vip: false,
      online: false,
      voiceId: null,
      streaming: false,
      muted: false,
      deafened: false,
      ...look({}),
    },
    {
      id: 5,
      username: 'blocked.user',
      displayName: 'Blocked User',
      status: '',
      vip: false,
      online: true,
      voiceId: null,
      streaming: false,
      muted: false,
      deafened: false,
    },
  ],
  servers: [
    {
      id: 1,
      name: 'The Hangout',
      picture: '',
      bio: '',
      protected: true,
      invite: 'abc123',
      quality: { audioBitrate: 64, stream: null },
      boosts: [1],
      channels: [
        { id: 10, name: 'general', type: 'text', topic: 'Say hi', audioBitrate: 64 },
        { id: 12, name: 'clips', type: 'text', topic: '', audioBitrate: 64 },
        { id: 11, name: 'Lounge', type: 'voice', topic: '', audioBitrate: 64, usesServerBitrate: true },
      ],
      members: [
        { userId: 1, role: 'owner' },
        { userId: 2, role: 'admin' },
        { userId: 3, role: 'member' },
        { userId: 4, role: 'member' },
      ],
    },
    {
      id: 2,
      name: 'Raid Night',
      invite: 'def456',
      quality: { audioBitrate: 96, stream: null },
      boosts: [],
      channels: [
        { id: 20, name: 'general', type: 'text', topic: '', audioBitrate: 64 },
        { id: 21, name: 'Squad', type: 'voice', audioBitrate: 96, usesServerBitrate: true },
      ],
      members: [
        { userId: 1, role: 'owner' },
        { userId: 4, role: 'member' },
      ],
    },
  ],
  dms: [
    { userId: 2, channelId: 30 },
    { userId: 5, channelId: 31 },
  ],
  friends: [2, 4],
  incoming: [],
  outgoing: [],
  blocked: [5],
}
if (location.search === '?standard') state.users[0].vip = false
const messages = [
  {
    id: 1,
    channelId: 10,
    userId: 2,
    text: 'Who is up for a match tonight?',
    createdAt: now - 3e6,
    editedAt: null,
    pinned: false,
    replyTo: null,
    reactions: [{ emoji: '🔥', userIds: [1, 3] }],
    file: null,
  },
  {
    id: 2,
    channelId: 10,
    userId: 3,
    text: 'من هستم! **ready**',
    createdAt: now - 2e6,
    editedAt: null,
    pinned: false,
    replyTo: 1,
    reactions: [],
    file: null,
  },
  {
    id: 3,
    channelId: 10,
    userId: 1,
    text: 'Check https://example.com and `code`',
    createdAt: now - 1e6,
    editedAt: null,
    pinned: true,
    replyTo: null,
    reactions: [],
    file: null,
  },
]
// tests/ui/fonts.html fills #general with a longer Persian conversation for font comparison.
// The automated UI test counts rows, so the standard fixture keeps its three messages.
if ((window as any).__fontLab) {
  const lines: [number, string, number?][] = [
    [3, 'سلام بچه‌ها، امشب کی پایه‌ست بریم رنکد؟ 🎮'],
    [2, 'من هستم، فقط تا ساعت ۱۱ شب وقت دارم.'],
    [4, "I'm in, but my ping is 80ms tonight 😅"],
    [3, 'پینگ ۸۰ که خوبه بابا، دیشب من ۱۵۰ داشتم و باز هم بردیم.'],
    [1, 'سرور فرانکفورت رو انتخاب کنید، برای همه‌مون بهتره.'],
    [2, 'کسی لودآوت جدید اسنایپر رو تست کرده؟ می‌گن بعد از آپدیت **۱.۲.۴** ریکویلش خیلی کمتر شده.'],
    [3, 'آره تست کردم. با اسکوپ ۴ ایکس و صداخفه‌کن عالیه، ولی سرعت حرکتت پایین میاد.', 105],
    [4, 'Can someone explain the new map rotation?'],
    [1, 'نقشه‌ها از این هفته هر ۲۴ ساعت عوض می‌شن: «بندر متروکه»، «پایگاه کوهستانی» و «شهر سوخته».'],
    [
      2,
      'یه پیشنهاد: اول راند همه با هم از سمت چپ نقشه بریم، چون تیم مقابل معمولاً از وسط هجوم میاره. من و آرش پوشش می‌دیم، Kai اسموک می‌زنه و Alex هم با شاتگان از پشت انبار وارد می‌شه. اگه این برنامه جواب داد، راند دوم رو عوض می‌کنیم که قابل پیش‌بینی نباشیم.',
    ],
    [3, 'موافقم 👌 فقط یادتون باشه هدست‌ها روشن بمونه و توی ویس حرف اضافه نزنیم.'],
    [1, 'اسکور دیشب: ۱۳ به ۱۱ به نفع ما. MVP هم Mina بود با ۲۷ کیل 🔥'],
    [4, 'GG everyone, that clutch in round 22 was insane'],
    [2, 'مرسی! ولی بدون کاور آرش اون کلاچ امکان‌پذیر نبود.', 112],
    [3, 'کد اتاق خصوصی امشب: `LCD-4821` — رمزش رو توی دایرکت می‌فرستم.'],
    [1, 'یادآوری: تورنمنت آخر هفته شنبه ساعت ۲۰:۳۰ شروع می‌شه. ثبت‌نام تا پنجشنبه باز است.'],
    [2, 'جایزه‌ش چیه؟'],
    [1, 'تیم اول اسکین طلایی و ۵۰۰ امتیاز فصل می‌گیره، تیم دوم ۲۵۰ امتیاز.'],
    [3, 'پس باید جدی تمرین کنیم. فردا ساعت ۹ شب تمرین تیمی داریم؟'],
    [4, 'Works for me. 9 PM my time or yours?'],
    [3, 'به وقت تهران، یعنی ساعت ۲۱:۰۰ 🙂'],
    [2, 'یه کلیپ از راند آخر ضبط کردم، الان توی کانال clips می‌ذارمش.'],
    [1, 'اعداد رو هم مقایسه کنیم: 1234567890 و ۱۲۳۴۵۶۷۸۹۰'],
    [
      3,
      'ضمناً تنظیمات گرافیکم رو گذاشتم روی «متوسط» و FPS از ۹۰ رسید به ۱۴۴. کیفیت تصویر هم تقریباً همون مونده، فقط سایه‌ها یه کم نرم‌تر شدن.',
    ],
    [2, 'سؤال: چرا وقتی استریم می‌کنم صدای بازی قطع و وصل می‌شه؟'],
    [1, 'احتمالاً به‌خاطر بیت‌ریت پایینه. از تنظیمات کانال، کیفیت استریم رو بذار روی 1080p و ۶۰ فریم.', 124],
    [3, 'ژ، پ، چ، گ، ک، ی — همه‌ی حروف خاص فارسی درست نمایش داده می‌شن؟ 😄'],
    [4, 'brb, grabbing snacks 🍕'],
    [2, 'باشه، ما توی لابی منتظریم. همه آماده‌اید؟'],
    [3, 'آماده‌ام! بزن بریم 🚀'],
  ]
  lines.forEach(([userId, text, replyTo], i) =>
    messages.push({
      id: 100 + i,
      channelId: 10,
      userId,
      text,
      createdAt: now - 9e5 + i * 28e3,
      editedAt: null,
      pinned: false,
      replyTo: replyTo ?? null,
      reactions: i % 7 === 4 ? [{ emoji: '👍', userIds: [1, 2, 4] }] : [],
      file: null,
    }),
  )
}
;(window as any).__harness = { state, messages, notifications: [], dismissedNotifications: [] }
const realFetch = window.fetch.bind(window)
// The server signs a new voice token for every join, so a reconnect opens a new call view.
let tokens = 0
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input)
  if (!url.startsWith(host)) return realFetch(input, init)
  const action = url.slice(host.length).replace('/api/', '')
  const sent = init?.body ? JSON.parse(String(init.body)) : {}
  const edited = action === 'edit' && messages.find((m) => m.id === sent.messageId)
  // The tests look at what the member wrote.
  const body = sent.enc ? await openRequest(sent, edited ? edited.channelId : sent.channelId) : sent
  ;(window as any).__harness.calls = [...((window as any).__harness.calls || []), { action, body }]
  let result: any = {}
  const secure = await secureAction(action, body, state)
  if (secure) result = secure
  else if (action === 'state') result = state
  else if (action === '/portal/manifest') result = JSON.parse(localStorage.fixturePortal || '{}')
  else if (action.startsWith('/portal/asset/') && localStorage.fixtureDrawing)
    return new Response(new Blob([localStorage.fixtureDrawing], { type: 'image/svg+xml' }))
  else if (action === 'login' && sent.code) {
    if (sent.code === 'old')
      return new Response(JSON.stringify({ error: 'This link has expired. Sign in with your password.' }), {
        status: 401,
      })
    result = { token: 'b'.repeat(43), username: 'nova' }
  } else if (action === 'seen') result = { count: 3 }
  else if (action === 'messages') {
    if (location.search === '?intro') {
      await new Promise((resolve) => ((window as any).__harness.showMessages = resolve))
    }
    const matches = messages.filter(
      (m) =>
        m.channelId === body.channelId &&
        (!body.after || m.id > body.after) &&
        (!body.before || m.id < body.before) &&
        (!body.pinned || m.pinned) &&
        (!body.search || m.text.includes(body.search)),
    )
    result = { messages: body.after ? matches.slice(0, 100) : matches.slice(-100) }
  } else if (action === 'uploadPicture') {
    const id = 'mock-' + body.data.length
    ;(window as any).__harness.image = body.data
    result = { id }
  } else if (action === 'redeem') {
    if (body.code !== 'LUCID-TEST0-TEST0-TEST0-TEST0')
      return new Response(JSON.stringify({ error: 'This code is not valid.' }), { status: 400 })
    const role = {
      id: 'pro',
      name: 'Pro',
      badgeStyle: 'cyber-hologram',
      badgeEmoji: '⚡',
      badgeText: 'PRO',
      badgePlacement: 'everywhere',
      badgeSize: 'standard',
    }
    state.subscriptions = [{ role, starts: Date.now() - 1000, expires: Date.now() + 30 * 864e5 }]
    result = { role, days: 30, subscriptions: state.subscriptions }
  } else if (action === 'picture') result = { data: (window as any).__harness.image }
  else if (action === 'block')
    state.blocked = body.block
      ? [...state.blocked, body.userId]
      : state.blocked.filter((id: number) => id !== body.userId)
  else if (action === 'profile') {
    const me = body.scope === 'server' ? (state.servers[0].members[0].look ??= {}) : state.users[0]
    for (const [k, v] of Object.entries(body)) if (!['scope', 'serverId', 'reset'].includes(k)) me[k] = v
  } else if (action === 'file' || action === 'download') {
    // Attachments set by a test. `fileGate` holds transfers open so their progress can be checked.
    await (window as any).__harness.fileGate?.(body.messageId)
    const data = (window as any).__harness.files?.[body.messageId]
    if (!data) return new Response(JSON.stringify({ error: 'No attachment.' }), { status: 404 })
    if (action === 'download') return new Response(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)))
    result = { data }
  } else if (action === 'send') {
    const message = {
      id: Math.max(...messages.map((m) => m.id)) + 1,
      channelId: body.channelId,
      userId: 1,
      text: body.text,
      enc: sent.enc,
      createdAt: Date.now(),
      editedAt: null,
      pinned: false,
      replyTo: body.replyTo ?? null,
      reactions: [],
      file: body.file ? { name: 'encrypted.bin', size: atob(sent.file.data).length } : null,
    }
    messages.push(message as any)
    if (body.file) ((window as any).__harness.files ??= {})[message.id] = sent.file.data
    result = { message }
  } else if (action === 'addonInstall') {
    const group = state.servers.find((s: any) => s.id === body.serverId)
    group.addons = group.addons.filter((a: any) => a.id !== body.addon)
    if (body.installed) group.addons.push({ id: body.addon, installedBy: 1, installedAt: Date.now() })
  } else if (action === 'spotifyApp') state.spotifyClientId = body.clientId
  else if (action === 'musicLibrary')
    result = { tracks: (window as any).__harness.songs ?? [], used: 48e6, quota: 2e9 }
  else if (action === 'musicTrack') return new Response((window as any).__harness.song)
  else if (action === 'voice') result = { token: 'fixture-' + body.channelId + '-' + ++tokens }
  else if (action === 'diagReport') {
    const id = ((window as any).__harness.diagReports ??= []).length + 1
    ;(window as any).__harness.diagReports.push({ id, ...body })
    result = {
      id,
      createdAt: Date.now(),
      severity: body.severity || 'healthy',
      summary: body.summary || 'OK',
      findings: body.findings || [],
    }
  }
  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}
class FakeSocket extends EventTarget {
  static OPEN = 1
  readyState = 0
  onopen: any = null
  onmessage: any = null
  onclose: any = null
  constructor() {
    super()
    ;(window as any).__harness.emit = (data: unknown) => this.onmessage?.({ data: JSON.stringify(data) })
    setTimeout(() => {
      this.readyState = 1
      this.onopen?.({})
    }, 30)
  }
  send(data: string) {
    if (JSON.parse(data).type === 'auth')
      setTimeout(() => this.onmessage?.({ data: JSON.stringify({ type: 'ready' }) }), 30)
  }
  close() {
    this.readyState = 3
  }
}
;(window as any).WebSocket = FakeSocket
let settings = { closeToTray: true, openAtLogin: false, startHidden: false }
;(window as any).drift = {
  route: async () =>
    location.search === '?linux'
      ? { via: 'gateway.example.org', reachable: true, ms: 31 }
      : { reachable: true },
  platform: location.search === '?linux' ? 'linux' : 'win32',
  expand:
    location.search === '?intro'
      ? async () => {
          ;(window as any).__harness.expanded = performance.now()
          await new Promise((resolve) => ((window as any).__harness.finishExpansion = resolve))
        }
      : undefined,
  probeNodes: async () => ({ [config.host]: 98, 'media.example.org': 37 }),
  init: async () =>
    location.search === '?keyring'
      ? { version: '1.0.7', token: '', invite: '', locked: true }
      : { version: '1.0.7', token: location.search === '?signin' ? '' : 'a'.repeat(43), invite: '' },
  savedSession: () => new Promise<string>((resolve) => ((window as any).__harness.answerKeyring = resolve)),
  signInCode: async () => {
    const code = (window as any).__harness.signInCode ?? ''
    ;(window as any).__harness.signInCode = ''
    return code
  },
  onSignInLink: (cb: () => void) => {
    ;(window as any).__harness.openLink = (code: string) => {
      ;(window as any).__harness.signInCode = code
      cb()
    }
    return () => {}
  },
  session: async () => {},
  copy: async (text: string) => {
    ;(window as any).__harness.copied = text
  },
  paste: async () => (window as any).__harness.copied || '',
  sources: async () =>
    [
      ['window:1', 'Lucid', '#2d4321'],
      ['window:2', 'متن جدید سایت', '#3a2d5c'],
      ['window:3', 'lucid - File Explorer', '#5c4a2d'],
      ['window:4', 'Counter-Strike 2', '#2d4a5c'],
      ['window:5', 'Sticky Notes', '#5c572d'],
      ['window:6', 'An app without a picture', ''],
      ['window:7', 'Terminal', '#26282f'],
      ['screen:0', 'Screen 1', '#2d5c55'],
      ['screen:1', 'Screen 2', '#5c2d45'],
    ].map(([id, name, color]) => ({
      id,
      name,
      thumbnail:
        color &&
        'data:image/svg+xml,' +
          encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><path fill="${color}" d="M0 0h320v180H0z"/><path fill="#fff3" d="M0 0h320v14H0zM16 34h90v130H16zM122 34h182v60H122zM122 108h120v8H122zM122 126h150v8H122z"/></svg>`,
          ),
    })),
  select: async () => {},
  open: async (u: string) => {
    ;(window as any).__harness.opened = u
  },
  save: async () => true,
  check: async () => (window as any).__harness.update ?? null,
  upgrade: async () => {},
  chrome: () => {},
  popoutChrome: (action: string) => {
    ;(window as any).__harness.popoutChrome = action
  },
  // Electron zooms the page with webFrame. The browser preview approximates it with CSS zoom.
  zoom: (factor: number) => {
    ;(window as any).__harness.zoom = factor
    document.documentElement.style.zoom = String(factor)
    // CSS zoom also scales vh, unlike Electron page zoom, so keep the window filled exactly.
    document.getElementById('root')!.style.height = 100 / factor + 'vh'
  },
  // Every search has its own 20 GIFs. A test counts the requests, or makes them fail with tenorDown.
  tenorSearch: async (query: string) => {
    const h = (window as any).__harness
    ;(h.tenorSearches ??= []).push(query)
    if (h.tenorDown) throw Error('offline')
    const name = query || 'trending'
    return {
      items: Array.from({ length: query === 'nothing' ? 0 : 20 }, (_, i) => ({
        id: '/view/' + name + '-gif-' + i,
        title: name + ' ' + (i + 1),
        previewUrl: 'https://media.tenor.com/' + encodeURIComponent(name) + i + 'AAAA1/a.webp',
        previewSize: 40_000,
        mediaUrl: 'https://media.tenor.com/' + encodeURIComponent(name) + i + 'AAAPo/a.mp4',
        link: 'https://tenor.com/view/' + encodeURIComponent(name) + '-gif-' + i,
        width: [240, 180, 320][i % 3],
        height: [180, 240, 180][i % 3],
      })),
      tags: query.startsWith('more') ? [] : ['more ' + name, 'happy', 'gaming', 'خنده'],
    }
  },
  tenorMedia: async (url: string) => {
    const h = (window as any).__harness
    ;(h.tenorMedia ??= []).push(url)
    if (h.tenorDown) throw Error('offline')
    if (h.tenorVideo && url.endsWith('.mp4')) return { bytes: h.tenorVideo, mime: 'video/mp4' }
    if (h.tenorArt && !url.endsWith('.mp4'))
      return {
        bytes: Uint8Array.from(atob(h.tenorArt[h.tenorMedia.length % h.tenorArt.length]), (c) =>
          c.charCodeAt(0),
        ),
        mime: 'image/gif',
      }
    return {
      bytes: Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='), (c) =>
        c.charCodeAt(0),
      ),
      mime: 'image/gif',
    }
  },
  // Set by tests/ui/addons.mjs. Without it the page behaves like a client without Spotify.
  get spotify() {
    return (window as any).__harness.spotify
  },
  download: async () => {},
  encryptionKey,
  icon: async (_png: string, art: unknown) => {
    ;(window as any).__harness.trayArt = art
  },
  transferProgress: () => () => {},
  trackGames: (value: unknown) => {
    ;(window as any).__harness.watchGames = value
  },
  onGame: (cb: unknown) => {
    ;(window as any).__harness.sample = cb
    return () => {
      delete (window as any).__harness.sample
    }
  },
  trayState: (s: unknown) => {
    ;(window as any).__harness.tray = s
  },
  onTrayAction: (cb: unknown) => {
    ;(window as any).__harness.trayAction = cb
    return () => {
      delete (window as any).__harness.trayAction
    }
  },
  notify: (payload: unknown, body?: unknown) => {
    ;((window as any).__harness.notifications ??= []).push(
      typeof payload === 'string' ? { title: payload, body } : payload,
    )
  },
  dismissNotification: (id?: string) => {
    ;((window as any).__harness.dismissedNotifications ??= []).push(id ?? '*')
  },
  onNotificationAction: (cb: unknown) => {
    ;(window as any).__harness.notificationAction = cb
    return () => {
      delete (window as any).__harness.notificationAction
    }
  },
  progress: () => () => {},
  appSettings: async () => settings,
  setAppSettings: async (c: any) => (settings = { ...settings, ...c }),
  streamOverlay: {
    start: (opts: unknown) => {
      ;(window as any).__harness.overlayStart = opts
    },
    setAnnotate: (opts: unknown) => {
      ;(window as any).__harness.overlayAnnotate = opts
    },
    sync: (payload: unknown) => {
      ;(window as any).__harness.overlaySync = payload
    },
    stop: () => {
      ;(window as any).__harness.overlayStopped = true
    },
    onPacket: () => () => {},
    onControl: () => () => {},
  },
}
