// Lucid site (lucidapp.ir): language switch (Persian default), hero rotator,
// OS detection, and automatic Windows + Linux release sync.
;(() => {
  const REPO = 'Starmanfromskies/Lucid'
  const API = `https://api.github.com/repos/${REPO}/releases?per_page=100`
  const RELEASES = `https://github.com/${REPO}/releases`
  const CACHE_KEY = 'lucid-releases-v2'
  const CACHE_MS = 5 * 60 * 1000
  const COLLAPSED = 6
  const root = document.documentElement
  const $ = (s, el = document) => el.querySelector(s)
  const $$ = (s, el = document) => [...el.querySelectorAll(s)]

  /* ---------- i18n ---------- */

  // Persian lives in the HTML. Collect it once so switching back needs no second copy.
  const fa = {}
  for (const el of $$('[data-i18n]')) fa[el.dataset.i18n] ??= el.innerHTML.trim()
  for (const el of $$('[data-i18n-attr]'))
    for (const pair of el.dataset.i18nAttr.split(';')) {
      const [attr, key] = pair.split('=')
      fa[key] ??= el.getAttribute(attr)
    }
  fa['meta.title'] = document.title
  fa['meta.desc'] = $('meta[name="description"]')?.content || ''

  const en = {
    'meta.title': 'Lucid — Your squad’s cozy gaming hub for voice, streams & chat',
    'meta.desc':
      'Lucid is a featherweight app for Windows and Linux: crystal voice with neural keyboard filtering, joinable pop-out game streams with separate audio, smart low-ping relay, and snappy chat.',
    skip: 'Skip to content',
    'nav.label': 'Sections',
    'nav.features': 'Features',
    'nav.download': 'Download',
    'nav.versions': 'Versions',
    'nav.faq': 'FAQ',
    'nav.cta': 'Download',
    'hero.title': 'Your squad’s home for',
    'hero.lead':
      'Mechanical keyboards, PC fans, and background noise stay out of clutch callouts. Lucid brings crystal voice, joinable pop-out gameplay streams with independent audio, smart low-ping relay, and snappy chat into one featherweight app that never touches your FPS.',
    'demo.p1': 'SniperWolf',
    'demo.p2': 'AceHunter',
    'demo.p3': 'NovaBlade',
    'demo.p4': 'MidnightX',
    'features.title': 'Why gamers fall in love with Lucid',
    'features.lead':
      'Every standard User account comes ready for clear squad comms, smooth streams, and cozy hangouts from minute one — zero ads, zero FPS tax, plus optional roles for extra perks.',
    'f.voice.title': 'Clutch-clear voice & full sound mixer',
    'f.voice.body':
      'Local neural noise cancellation and a visual Mic Threshold Equalizer silence keyboards and fans before audio ever leaves your PC. Boost any friend up to 200% and mix entrance sounds, soundboard, call cues, and notifications independently.',
    'spec.bitrate': 'Mic control',
    'spec.bitrateVal': 'Mic Threshold + AEC',
    'spec.volume': 'Each teammate',
    'spec.mixer': 'Sound mixer',
    'spec.ptt': 'Entrance, soundboard & cues',
    'f.share.title': 'Joinable streams, pop-out window & separate audio',
    'f.share.body':
      'Hop into or leave a friend’s stream whenever you want so your bandwidth stays free. Mute or adjust stream audio separately from their voice, and pop the stream out into its own resizable window on your second monitor.',
    'st.join': 'Opt-in Watch / Leave',
    'st.audio': 'Independent stream audio',
    'st.pop': 'Separate window',
    'st.resize': 'Any size',
    'st.mon': 'Made for 2nd monitors',
    'st.hud': 'Live FPS & bitrate HUD',
    'f.chat.title': 'Snappy chat with right-click menus & clips',
    'f.chat.body':
      'Fast servers and DMs with native right-click menus on every message and chat — quick reactions, replies, copy, pins, edits, channel mute, and drag-and-drop screenshots and clips with live previews.',
    'f.route.title': 'Low-ping smart relay, with or without a VPN',
    'f.route.body':
      'Before sign-in, Lucid probes direct paths and verified gateways to lock onto the fastest stable route — keeping voice alive behind fullscreen games and rerouting seamlessly without dropping your call.',
    'f.profile.title': 'Gamer presence, profiles & Lucid Dock',
    'f.profile.body':
      'Strictly local game detection (Steam, Epic, GOG, and native Linux titles) shows what you’re playing without uploading file paths. Customize your profile, text/UI scale, Lucid Dock Status Line, and built-in Soundboard.',
    'f.servers.title': 'Private squad servers & animated roles',
    'f.servers.body':
      'Spin up private servers with text and voice rooms and bring friends in with an invite code. Standard User accounts cover all core features, while optional roles like Plus, Pro, and VIP unlock animated badges and extra tiers.',
    'f.updates.title': 'Signed auto-updates on Windows & Linux',
    'f.updates.body':
      'Pinned TLS straight to the core plus Ed25519-signed, SHA-256-verified in-app updates for both Windows and Linux — compact delta downloads on Windows and direct signed updates from Lucid’s servers and GitHub on Linux.',
    'dl.title': 'Grab Lucid & drop into voice',
    'dl.lead':
      'Windows and Linux builds stay synced with every official release — create your account in seconds with no email or phone required.',
    'dl.recommended': 'Recommended for your PC',
    'dl.win.title': 'Windows',
    'dl.win.req': 'Windows 10 & 11 · 64-bit',
    'dl.win.n1': 'One-click per-user installer — no admin prompt needed.',
    'dl.win.n2':
      'The installer has no commercial Authenticode certificate yet. If SmartScreen warns you, choose <b>More info</b>, then <b>Run anyway</b>.',
    'dl.win.n3':
      'Already using Driftcall or an older Lucid? Update in place — your account and settings stay intact.',
    'dl.linux.title': 'Linux',
    'dl.linux.req': 'x64 · Debian / Ubuntu or AppImage',
    'dl.linux.n1': 'Ed25519-signed in-app updates work straight from Lucid’s update servers and GitHub.',
    'dl.linux.n2': 'Native PipeWire/Wayland screen sharing, XDG autostart, and system keyring support.',
    'dl.source': 'Official packages always stay up to date directly from Lucid’s GitHub Releases.',
    'v.title': 'All versions',
    'v.lead':
      'Every release with its files. Versions 1.0.0 to 1.0.7 were published under the earlier name, Driftcall.',
    'faq.title': 'Common questions',
    'faq.lead': 'Didn’t find your answer? Ask the friend who invited you to the squad!',
    q1: 'What’s included in a standard User account vs. special roles?',
    a1: 'Every standard <b>User</b> account includes crystal voice, noise cancellation, the full sound mixer, joinable pop-out streams with separate audio, right-click chat menus, local game presence, and private servers. Optional roles like <b>Plus</b>, <b>Pro</b>, and <b>VIP</b> unlock animated badges and extra perks.',
    q2: 'How do I join a squad server?',
    a2: 'Install Lucid and click <b>Create account</b> — no email or phone number needed. Spin up your own server or hit <b>+</b> → <b>Join with an invite code</b> to hop straight into your friends’ lobby.',
    q3: 'Does Lucid support Persian?',
    a3: 'The app interface is currently in English, while Persian typing, RTL messages, names, and statuses render crisply throughout chat and profiles.',
    q4: 'How do updates work on Windows and Linux?',
    a4: 'Lucid checks for new releases automatically on launch and verifies the <b>Ed25519</b> publisher signature and <b>SHA-256</b> checksum before installing. Click the version badge in the title bar or open <b><bdi dir="ltr">Settings → About</bdi></b> and choose <b>Install &amp; restart</b>.',
    q5: 'Are messages end-to-end encrypted?',
    a5: 'Connections use pinned TLS and voice/streams use WebRTC encryption in transit, while message history and profiles are stored on the private server and accessible to its administrator.',
    q6: 'Is there a Mac or mobile version?',
    a6: 'Not yet — 64-bit desktop builds are published for Windows 10/11 and Linux.',
    'foot.tag': 'Your squad’s hub for voice, streams & chat',
    'foot.label': 'Links',
    'foot.releases': 'Releases on GitHub',
    'foot.source': 'Source code',
  }

  const ROTATOR = {
    fa: ['شب‌های رنکد', 'دورهمی‌های گیمری', 'استریم‌های روان', 'کال‌های بی‌لگ'],
    en: ['ranked nights', 'late-night lobbies', 'smooth streams', 'lag-free comms'],
  }

  // Strings built at runtime, in both languages.
  const T = {
    fa: {
      ctaWindows: 'دانلود برای ویندوز',
      ctaLinux: 'دانلود برای لینوکس',
      ctaAny: 'لوسید رو بگیر',
      altWindows: 'لینوکس و نسخه‌های دیگر',
      altLinux: 'ویندوز و نسخه‌های دیگر',
      altAny: 'همه گزینه‌های دانلود',
      metaWindows: (v, sz) => `نسخه ${v} · ${sz} · ویندوز ۱۰ و ۱۱ (خودکار به‌روز)`,
      metaLinux: (v) => `نسخه ${v} · Debian و Ubuntu یا AppImage (امضاشده)`,
      metaOther: 'لوسید برای ویندوز ۱۰/۱۱ و لینوکس ۶۴ بیتی منتشر می‌شه.',
      noteMac: 'لوسید فعلاً نسخه مک نداره. فایل‌های زیر برای ویندوز و لینوکس ۶۴ بیتی هستن.',
      noteMobile: 'لوسید برنامه دسکتاپه. این صفحه رو روی سیستم ویندوز یا لینوکس باز کن.',
      version: 'نسخه',
      linuxLag: (v) => `نسخه ${v} هنوز بسته لینوکس نداره.`,
      winButton: 'دانلود نصب‌کننده کامل',
      winGithubButton: 'دانلود از GitHub',
      winUpdateButton: 'آپدیتر کم‌حجم (کاربران فعلی)',
      debSub: 'Debian و Ubuntu',
      cmdDeb: 'نصب در Debian و Ubuntu (از پوشه دانلودها):',
      cmdApp: 'یا اجرای AppImage:',
      copy: 'کپی',
      copied: 'کپی شد',
      sums: (v) => `چک‌سام‌های لینوکس ${v}`,
      latest: 'تازه‌ترین',
      pre: 'پیش‌انتشار',
      notes: 'تغییرات',
      fileSetup: 'ویندوز · نصب کامل',
      fileUpdate: 'آپدیتر فشرده',
      fileDeb: 'لینوکس · ‎.deb',
      fileApp: 'لینوکس · AppImage',
      fileSums: 'SHA256',
      more: (n) => `نمایش ${n} نسخه دیگر`,
      less: 'نمایش کمتر',
      count: (n) => `${n} نسخه`,
      live: 'به‌روز از GitHub',
      snapshot: (d) => `فهرست همگام‌شده · ${d}`,
      error: 'فهرست نسخه‌ها بارگیری نشد. همه فایل‌ها در ',
      errorLink: 'صفحه انتشارها در GitHub',
      errorEnd: ' هستن.',
      langLabel: 'English',
      langAria: 'Switch to English',
      mb: 'مگابایت',
    },
    en: {
      ctaWindows: 'Download for Windows',
      ctaLinux: 'Download for Linux',
      ctaAny: 'Download Lucid',
      altWindows: 'Linux & other downloads',
      altLinux: 'Windows & other downloads',
      altAny: 'All downloads',
      metaWindows: (v, sz) => `Version ${v} · ${sz} · Windows 10 & 11 (auto-synced)`,
      metaLinux: (v) => `Version ${v} · Debian / Ubuntu or AppImage (signed)`,
      metaOther: 'Lucid is published for Windows 10/11 and Linux 64-bit.',
      noteMac: 'There is no Mac build yet. The packages below are for Windows and Linux 64-bit.',
      noteMobile: 'Lucid is a desktop app. Open this page on your Windows or Linux PC.',
      version: 'Version',
      linuxLag: (v) => `Version ${v} does not have a Linux package yet.`,
      winButton: 'Download full installer',
      winGithubButton: 'Download from GitHub',
      winUpdateButton: 'Compact updater (existing users)',
      debSub: 'Debian & Ubuntu',
      cmdDeb: 'Install on Debian or Ubuntu from your Downloads folder:',
      cmdApp: 'Or run the AppImage:',
      copy: 'Copy',
      copied: 'Copied',
      sums: (v) => `Linux ${v} checksums`,
      latest: 'Latest',
      pre: 'Pre-release',
      notes: 'Notes',
      fileSetup: 'Windows · Full installer',
      fileUpdate: 'Compact updater',
      fileDeb: 'Linux · .deb',
      fileApp: 'Linux · AppImage',
      fileSums: 'SHA256',
      more: (n) => `Show ${n} more versions`,
      less: 'Show fewer',
      count: (n) => `${n} versions`,
      live: 'Live from GitHub',
      snapshot: (d) => `Synced feed · ${d}`,
      error: 'Could not load the version list. Every build is on the ',
      errorLink: 'GitHub Releases page',
      errorEnd: '.',
      langLabel: 'فارسی',
      langAria: 'تغییر به فارسی',
      mb: 'MB',
    },
  }

  let lang = 'fa'
  try {
    const q = new URLSearchParams(location.search).get('lang')
    lang = q === 'en' || q === 'fa' ? q : localStorage.getItem('lucid-lang') === 'en' ? 'en' : 'fa'
  } catch {}
  const t = (key, ...args) => {
    const v = T[lang][key]
    return typeof v === 'function' ? v(...args) : v
  }

  const faDigits = (s) => String(s).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d])
  const num = (s) => (lang === 'fa' ? faDigits(s) : String(s))
  const size = (bytes) => {
    const mb = bytes / 1048576
    const v = mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10
    return lang === 'fa' ? `${faDigits(String(v).replace('.', '٫'))} ${t('mb')}` : `${v} ${t('mb')}`
  }
  const day = (iso) => {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return ''
    return new Intl.DateTimeFormat(lang === 'fa' ? 'fa-IR' : 'en-US', {
      year: 'numeric',
      month: lang === 'fa' ? 'long' : 'short',
      day: 'numeric',
    }).format(d)
  }

  let rotatorIdx = 0
  function updateRotator() {
    const el = $('#hero-rotator')
    if (!el) return
    const words = ROTATOR[lang]
    el.textContent = words[rotatorIdx % words.length]
  }
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    setInterval(() => {
      rotatorIdx = (rotatorIdx + 1) % ROTATOR[lang].length
      updateRotator()
    }, 3200)
  }

  function applyDigits() {
    for (const el of $$('[data-digits] th, [data-digits] td')) {
      if (el.hasAttribute('data-i18n')) continue
      el.dataset.latin ??= el.textContent
      el.textContent = lang === 'fa' ? faDigits(el.dataset.latin).replace(/%/g, '٪') : el.dataset.latin
    }
  }

  function applyLang() {
    root.lang = lang
    root.dir = lang === 'fa' ? 'rtl' : 'ltr'
    const dict = lang === 'fa' ? fa : en
    for (const el of $$('[data-i18n]')) {
      const v = dict[el.dataset.i18n]
      if (v != null) el.innerHTML = v
    }
    for (const el of $$('[data-i18n-attr]'))
      for (const pair of el.dataset.i18nAttr.split(';')) {
        const [attr, key] = pair.split('=')
        if (dict[key] != null) el.setAttribute(attr, dict[key])
      }
    document.title = dict['meta.title']
    const metaDesc = $('meta[name="description"]')
    if (metaDesc) metaDesc.content = dict['meta.desc']
    for (const b of $$('[data-lang-toggle]')) {
      b.textContent = t('langLabel')
      b.lang = lang === 'fa' ? 'en' : 'fa'
      b.setAttribute('aria-label', t('langAria'))
    }
    updateRotator()
    applyDigits()
    render()
    root.removeAttribute('data-pending')
  }

  function setLang(next) {
    lang = next
    try {
      localStorage.setItem('lucid-lang', lang)
    } catch {}
    const url = lang === 'en' ? `?lang=en${location.hash}` : location.pathname + location.hash
    history.replaceState(null, '', url)
    applyLang()
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-lang-toggle]')) setLang(lang === 'fa' ? 'en' : 'fa')
  })

  /* ---------- platform ---------- */

  const ua = navigator.userAgent
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  const os = (() => {
    if (isIos || /Android/i.test(ua)) return 'mobile'
    if (/Windows/i.test(ua)) return 'windows'
    if (/Macintosh|Mac OS X/i.test(ua)) return 'mac'
    if (/Linux|X11|CrOS/i.test(ua)) return 'linux'
    return 'other'
  })()

  /* ---------- releases ---------- */

  let releases = null
  // The Windows installer on this website. It works while GitHub is out of reach.
  let direct = null
  // The same for the Linux packages.
  let directLinux = null
  let source = null
  let fetchedAt = null
  let failed = false
  let expanded = false

  const safe = (u) => (typeof u === 'string' && /^https:\/\/github\.com\//.test(u) ? u : null)
  const kindOf = (name) => {
    if (/(?:^|[-_])admin(?:[-_.]|$)/i.test(name)) return null
    return /-Setup-[^/]*\.exe$/i.test(name)
      ? 'setup'
      : /-Update-[^/]*\.exe$/i.test(name)
        ? 'update'
        : /\.deb$/i.test(name)
          ? 'deb'
          : /\.AppImage$/i.test(name)
            ? 'appimage'
            : /SHA256SUMS/i.test(name)
              ? 'sums'
              : null
  }
  const cmpVersion = (a, b) => {
    const pa = a.split(/[.-]/).map(Number)
    const pb = b.split(/[.-]/).map(Number)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0)
      if (d) return d
    }
    return 0
  }

  function normalize(list) {
    return (Array.isArray(list) ? list : [])
      .filter((r) => r && !r.draft && typeof r.tag_name === 'string')
      .map((r) => {
        const files = {}
        for (const a of r.assets || []) {
          const kind = kindOf(a.name || '')
          const url = safe(a.browser_download_url)
          if (kind && url && !files[kind]) files[kind] = { name: a.name, size: a.size, url }
        }
        const version = r.tag_name.replace(/^v/i, '')
        const parts = String(r.name || '').split('·')
        return {
          version,
          subtitle: parts.length > 1 ? parts.slice(1).join('·').trim() : '',
          date: r.published_at,
          url: safe(r.html_url) || RELEASES,
          pre: !!r.prerelease,
          legacy: /^Driftcall/i.test(files.setup?.name || ''),
          files,
        }
      })
      .filter((r) => /^\d+(\.\d+)*$/.test(r.version))
      .sort((a, b) => cmpVersion(b.version, a.version))
  }

  function mergeNormalized(existing, incoming) {
    const map = new Map()
    for (const r of existing || []) map.set(r.version, r)
    for (const r of incoming || []) {
      const prev = map.get(r.version)
      if (!prev || Object.keys(r.files).length >= Object.keys(prev.files).length) map.set(r.version, r)
    }
    return [...map.values()].sort((a, b) => cmpVersion(b.version, a.version))
  }

  const newest = (kind) => releases?.find((r) => !r.pre && r.files[kind])
  function windowsRelease() {
    const listed = newest('setup')
    if (!direct) return listed
    const known = releases?.find((r) => r.version === direct.version)
    return {
      ...known,
      version: direct.version,
      files: { ...known?.files, setup: direct, github: known?.files.setup },
    }
  }

  async function getJSON(url, ms) {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), ms)
    try {
      const res = await fetch(url, {
        signal: ctl.signal,
        cache: 'no-cache',
        headers: { Accept: 'application/json' },
      })
      if (!res.ok) throw new Error(String(res.status))
      return await res.json()
    } finally {
      clearTimeout(timer)
    }
  }

  function use(list, from, at) {
    const next = normalize(list)
    if (!next.length) return
    releases = mergeNormalized(releases, next)
    source = from
    fetchedAt = at
    render()
  }

  function linuxRelease() {
    const listed = releases?.find((r) => !r.pre && (r.files.deb || r.files.appimage))
    if (!directLinux) return listed
    const known = releases?.find((r) => r.version === directLinux.version)
    return {
      ...known,
      version: directLinux.version,
      files: { ...known?.files, deb: directLinux.files.deb, appimage: directLinux.files.appimage },
      github: known?.files.deb && known.url,
    }
  }

  async function loadDirect() {
    try {
      const file = await getJSON('download/latest.json', 5000)
      const valid = (version, f) =>
        /^\d+(\.\d+)+$/.test(version) && /^\/download\/[\w.-]+\.(exe|deb|AppImage)$/.test(f?.url)
      if (valid(file?.version, file))
        direct = { name: file.name, size: file.size, url: file.url, version: file.version }
      const linux = file?.linux
      if (valid(linux?.version, linux?.files?.deb) && valid(linux.version, linux.files.appimage))
        directLinux = linux
      if (direct || directLinux) render()
    } catch {}
  }

  async function load() {
    void loadDirect()
    let cached = null
    try {
      cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
    } catch {}
    if (cached?.list) use(cached.list, 'live', cached.t)

    // Always check same-origin releases.json (auto-synced every 5 minutes on the server)
    try {
      const snap = await getJSON('releases.json', 5000)
      if (snap?.releases)
        use(snap.releases, 'snapshot', Date.parse(snap.fetched_at || snap.generated_at || ''))
    } catch {}

    // Always check live GitHub API when cache is older than CACHE_MS
    if (!cached || Date.now() - cached.t >= CACHE_MS) {
      try {
        const live = await getJSON(API, 9000)
        if (!Array.isArray(live)) throw new Error('shape')
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), list: live }))
        } catch {}
        use(live, 'live', Date.now())
      } catch {
        if (!releases) {
          failed = true
          render()
        }
      }
    }
  }

  /* ---------- rendering ---------- */

  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag)
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue
      if (k === 'class') el.className = v
      else if (k === 'text') el.textContent = v
      else el.setAttribute(k, v)
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid)
    return el
  }
  const icon = (id) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('class', 'ic')
    svg.setAttribute('aria-hidden', 'true')
    const useEl = document.createElementNS('http://www.w3.org/2000/svg', 'use')
    useEl.setAttribute('href', '#i-' + id)
    svg.append(useEl)
    return svg
  }

  function renderHero() {
    const win = windowsRelease()
    const lin = linuxRelease()
    const cta = $('#hero-cta')
    const label = $('#hero-cta-label')
    const meta = $('#hero-meta')
    const alt = $('#hero-alt')
    if (!cta || !label || !meta || !alt) return
    meta.textContent = ''
    if (os === 'windows') {
      label.textContent = t('ctaWindows')
      alt.textContent = t('altWindows')
      alt.href = '#download'
      if (win) {
        cta.href = win.files.setup.url
        meta.textContent = t('metaWindows', num(win.version), size(win.files.setup.size))
      }
    } else if (os === 'linux') {
      label.textContent = t('ctaLinux')
      cta.href = lin?.files.deb?.url || lin?.files.appimage?.url || '#download'
      alt.textContent = t('altLinux')
      alt.href = '#download'
      if (lin) meta.textContent = t('metaLinux', num(lin.version))
    } else {
      label.textContent = t('ctaAny')
      cta.href = '#download'
      alt.textContent = t('altAny')
      alt.href = '#download'
      meta.textContent = t('metaOther')
    }
  }

  function bars() {
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('class', 'bars')
    svg.setAttribute('viewBox', '12 12 76 76')
    svg.setAttribute('aria-hidden', 'true')
    for (const [x, y, hgt] of [
      [22, 21, 58],
      [37, 33, 34],
      [52, 26, 48],
      [67, 38, 24],
    ]) {
      const r = document.createElementNS(ns, 'rect')
      for (const [k, v] of Object.entries({ x, y, width: 10, height: hgt, rx: 5 })) r.setAttribute(k, v)
      svg.append(r)
    }
    return svg
  }

  function versionLine(r) {
    const parts = [t('version') + ' ', h('strong', { text: num(r.version) })]
    const formatted = day(r.date)
    if (formatted) parts.push(' · ' + formatted)
    return parts
  }

  function copyRow(label, command) {
    return [
      h('p', { class: 'cmd-label', text: label }),
      h(
        'div',
        { class: 'cmd' },
        h('code', { text: command }),
        h(
          'button',
          { class: 'copy', type: 'button', 'data-copy': command, 'aria-label': t('copy'), title: t('copy') },
          icon('copy'),
        ),
      ),
    ]
  }

  function renderDownloads() {
    for (const card of $$('.dl-card')) card.classList.toggle('is-pick', card.dataset.os === os)
    const note = $('#platform-note')
    if (note) {
      note.hidden = os !== 'mac' && os !== 'mobile'
      note.textContent = os === 'mac' ? t('noteMac') : os === 'mobile' ? t('noteMobile') : ''
    }

    if (!releases && !direct && !directLinux) {
      const winStaticBtn = $('#dl-windows [data-slot="buttons"] a')
      if (winStaticBtn) {
        const winPrimary = os === 'windows' || os === 'other'
        winStaticBtn.classList.toggle('btn-primary', winPrimary)
        winStaticBtn.classList.toggle('btn-ghost', !winPrimary)
      }
      return
    }

    const win = windowsRelease()
    const winCard = $('#dl-windows')
    if (win && winCard) {
      const verSlot = $('[data-slot="version"]', winCard)
      if (verSlot) verSlot.replaceChildren(...versionLine(win))
      const btnSlot = $('[data-slot="buttons"]', winCard)
      if (btnSlot) {
        const winPrimary = os === 'windows' || os === 'other'
        const nodes = [
          h(
            'div',
            {},
            h(
              'a',
              {
                class: `btn ${winPrimary ? 'btn-primary' : 'btn-ghost'} btn-block btn-large`,
                href: win.files.setup.url,
              },
              icon('download'),
              h('span', { text: t('winButton') }),
              h('span', { class: 'sub', text: size(win.files.setup.size) }),
            ),
            h('span', { class: 'file-name', text: win.files.setup.name }),
          ),
        ]
        if (win.files.github)
          nodes.push(
            h(
              'a',
              {
                class: 'btn btn-ghost btn-block',
                href: win.files.github.url,
                title: win.files.github.name,
              },
              icon('download'),
              h('span', { text: t('winGithubButton') }),
            ),
          )
        if (win.files.update) {
          nodes.push(
            h(
              'a',
              {
                class: 'btn btn-ghost btn-block',
                href: win.files.update.url,
                title: win.files.update.name,
              },
              icon('download'),
              h('span', { text: t('winUpdateButton') }),
              h('span', { class: 'sub', text: size(win.files.update.size) }),
            ),
          )
        }
        btnSlot.replaceChildren(...nodes)
      }
    }

    const lin = linuxRelease()
    const linCard = $('#dl-linux')
    if (lin && linCard) {
      const verSlot = $('[data-slot="version"]', linCard)
      if (verSlot) {
        const line = versionLine(lin)
        const top = windowsRelease()
        if (top && top.version !== lin.version)
          line.push(h('br'), h('span', { class: 'dl-req', text: t('linuxLag', num(top.version)) }))
        verSlot.replaceChildren(...line)
      }
      const primary = os === 'linux' ? 'btn-primary' : 'btn-ghost'
      const buttons = []
      if (lin.files.deb)
        buttons.push(
          h(
            'a',
            { class: `btn ${primary} btn-block`, href: lin.files.deb.url, title: lin.files.deb.name },
            icon('download'),
            h('span', { text: '.deb', dir: 'ltr' }),
            h('span', { class: 'sub', text: size(lin.files.deb.size) }),
          ),
        )
      if (lin.files.appimage)
        buttons.push(
          h(
            'a',
            {
              class: 'btn btn-ghost btn-block',
              href: lin.files.appimage.url,
              title: lin.files.appimage.name,
            },
            icon('download'),
            h('span', { text: 'AppImage' }),
            h('span', { class: 'sub', text: size(lin.files.appimage.size) }),
          ),
        )
      if (lin.github)
        buttons.push(
          h(
            'a',
            { class: 'btn btn-ghost btn-block', href: lin.github, style: 'grid-column: 1 / -1' },
            icon('download'),
            h('span', { text: t('winGithubButton') }),
          ),
        )
      const btnSlot = $('[data-slot="buttons"]', linCard)
      if (btnSlot) btnSlot.replaceChildren(...buttons)
      const cmds = []
      if (lin.files.deb) cmds.push(...copyRow(t('cmdDeb'), `sudo apt install ./${lin.files.deb.name}`))
      if (lin.files.appimage)
        cmds.push(
          ...copyRow(t('cmdApp'), `chmod +x ${lin.files.appimage.name} && ./${lin.files.appimage.name}`),
        )
      const cmdSlot = $('[data-slot="cmds"]', linCard)
      if (cmdSlot) cmdSlot.replaceChildren(...cmds)

      const sums = $('[data-slot="checksums"]')
      if (sums) {
        if (lin.files.sums) {
          sums.hidden = false
          sums.href = lin.files.sums.url
          sums.textContent = t('sums', num(lin.version))
        } else sums.hidden = true
      }
    }
  }

  function fileChip(kind, file) {
    const label = {
      setup: t('fileSetup'),
      update: t('fileUpdate'),
      deb: t('fileDeb'),
      appimage: t('fileApp'),
      sums: t('fileSums'),
    }[kind]
    return h(
      'a',
      { class: 'chip', href: file.url, title: file.name },
      icon('download'),
      h('span', { text: label }),
      kind !== 'sums' && h('small', { text: size(file.size) }),
    )
  }

  function renderVersions() {
    const list = $('#versions-list')
    const more = $('#v-more')
    const status = $('#v-status')
    if (!list) return
    if (!releases) {
      if (failed) {
        list.removeAttribute('aria-busy')
        list.replaceChildren(
          h(
            'li',
            { class: 'v-error' },
            t('error'),
            h('a', { href: RELEASES, text: t('errorLink') }),
            t('errorEnd'),
          ),
        )
      }
      return
    }
    list.removeAttribute('aria-busy')
    const top = releases.find((r) => !r.pre)
    const shown = expanded ? releases : releases.slice(0, COLLAPSED)
    list.replaceChildren(
      ...shown.map((r) =>
        h(
          'li',
          { class: 'v-row' },
          h(
            'div',
            { class: 'v-id' },
            h(
              'span',
              { class: 'v-num' },
              h('span', { text: num(r.version), dir: 'ltr' }),
              r === top && h('span', { class: 'v-badge' }, bars(), t('latest')),
              r.pre && h('span', { class: 'v-badge old', text: t('pre') }),
              r.legacy && h('span', { class: 'v-badge old', text: 'Driftcall', lang: 'en' }),
            ),
            h('span', { class: 'v-date', text: day(r.date) }),
            lang === 'en' && r.subtitle && h('span', { class: 'v-sub', text: r.subtitle }),
          ),
          h(
            'div',
            { class: 'v-files' },
            ['setup', 'update', 'deb', 'appimage', 'sums']
              .filter((k) => r.files[k])
              .map((k) => fileChip(k, r.files[k])),
          ),
          h('a', { class: 'v-notes', href: r.url }, h('span', { text: t('notes') }), icon('external')),
        ),
      ),
    )
    const rest = releases.length - COLLAPSED
    if (more) {
      more.hidden = rest <= 0
      more.textContent = expanded ? t('less') : t('more', num(rest))
    }
    if (status) {
      status.textContent =
        t('count', num(releases.length)) +
        ' · ' +
        (source === 'live' ? t('live') : t('snapshot', day(fetchedAt || Date.now())))
    }
  }

  function render() {
    renderHero()
    renderDownloads()
    renderVersions()
  }

  const moreBtn = $('#v-more')
  if (moreBtn) {
    moreBtn.addEventListener('click', () => {
      expanded = !expanded
      renderVersions()
      if (!expanded) $('#versions')?.scrollIntoView({ block: 'start' })
    })
  }

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('.copy')
    if (!btn) return
    try {
      await navigator.clipboard.writeText(btn.dataset.copy)
    } catch {
      const area = h('textarea', { 'aria-hidden': 'true', style: 'position:fixed;opacity:0' })
      area.value = btn.dataset.copy
      document.body.append(area)
      area.select()
      document.execCommand('copy')
      area.remove()
    }
    btn.classList.add('done')
    btn.replaceChildren(icon('check'))
    btn.setAttribute('aria-label', t('copied'))
    setTimeout(() => {
      btn.classList.remove('done')
      btn.replaceChildren(icon('copy'))
      btn.setAttribute('aria-label', t('copy'))
    }, 1600)
  })

  const header = $('#top')
  if (header) {
    const onScroll = () => header.classList.toggle('scrolled', scrollY > 8)
    addEventListener('scroll', onScroll, { passive: true })
    onScroll()
  }

  applyLang()
  load()
})()
