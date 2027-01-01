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
  // Texts for search engines and shared links. The English ones are in data-en.
  const valueOf = (el) => (el.tagName === 'TITLE' ? 'textContent' : el.tagName === 'LINK' ? 'href' : 'content')
  const heads = $$('head [data-en]').map((el) => {
    // serve.mjs has already swapped the two when the address asks for English.
    return { el, fa: el.dataset.fa ?? el[valueOf(el)], en: el.dataset.en }
  })

  const en = {
    skip: 'Skip to content',
    'nav.label': 'Sections',
    'nav.menu': 'Menu',
    'nav.privacy': 'Privacy',
    'sec.title': 'Your conversations, only for you',
    'sec.lead':
      'Messages, files, voice calls, cameras and screen shares in Lucid are end-to-end encrypted. Everything locks on your PC and opens only for the people in that conversation. Even we cannot read or hear it.',
    'sec.you': 'You',
    'sec.server': 'Your team’s private server',
    'sec.message': 'Be ready at 9',
    'sec.calls': 'New keys for every call',
    'sec.callsb': 'Every call has its own keys, and they change whenever somebody leaves.',
    'sec.future': 'Ready for the future',
    'sec.futureb':
      'Conversation keys are protected by <bdi>X25519</bdi> combined with <bdi>ML-KEM-768</bdi>, a method designed to resist quantum computers.',
    'sec.device': 'New PC, same conversations',
    'sec.deviceb':
      'Sign in with your username and password to open your conversations. If you forget the password, your 30-character recovery key brings them back.',
    'sec.verify': 'See for yourself',
    'sec.verifyb': 'Compare the safety number with your friend to know that nobody is between you.',
    'sec.promise': 'You first, features second',
    'sec.promiseb':
      'Nothing matters more to the Lucid team than <b>your privacy</b> and <b>making it easy for Iranian gamers to reach their friends</b>, so playing together feels better. For us, this comes before every feature in Lucid.',
    'sec.p2': 'No email or phone number',
    'sec.p2b': 'You are not asked for contact details to create an account.',
    'sec.p3': 'Processed on your own PC',
    'sec.p3b': 'Noise cancellation and game detection run on your own computer.',
    'nav.features': 'Features',
    'nav.download': 'Download',
    'nav.versions': 'Versions',
    'nav.faq': 'FAQ',
    'nav.cta': 'Download',
    'hero.title': '<b class="hero-name">Lucid</b> means',
    'hero.lead':
      'Hear your teammates clearly, watch their game live, and stay in sync.',
    'hero.cta': 'Download for Linux & Windows',
    'features.title': 'Why Lucid?',
    'features.lead': 'The essential tools for team communication, with a standard account and no ads.',
    'f.voice.title': 'Your voice, without the noise around it',
    'f.voice.body':
      'Smart noise cancellation runs on your own PC and removes keyboard and fan noise before your voice is sent.',
    'f.mixer.title': 'Volume for each person',
    'f.mixer.body':
      'Adjust every teammate up to 200%. The soundboard and notifications have their own volume too.',
    'f.share.title': 'Streams in their own window',
    'f.share.body':
      'Join a stream whenever you like, move it to your second monitor, and set its audio separately from the microphone.',
    'f.chat.title': 'Fast, tidy chat',
    'f.chat.body':
      'Reply, react, pin and edit with a right-click, and share files, screenshots and clips.',
    'f.route.title': 'The most stable route',
    'f.route.body':
      'Routes are checked before you sign in, and the stable one with the lowest ping is chosen.',
    'f.servers.title': 'A private server for your team',
    'f.servers.body':
      'Create text and voice channels and add teammates with an invite code. Special roles are optional.',
    'f.profile.title': 'Show what you are playing',
    'f.profile.body':
      'Steam, Epic, GOG and Linux games are detected on your own PC and shown on your profile.',
    'viz.chat1': 'One more round?',
    'viz.chat2': 'I’m ready',
    'viz.chat3': 'Let’s start, then',
    'viz.playing': 'Playing now',
    'dl.title': 'Get Lucid',
    'dl.lead': 'Choose the version for your system. No email or phone number is needed to sign up.',
    'dl.recommended': 'Recommended for your PC',
    'dl.win.title': 'Windows',
    'dl.win.req': 'Windows 10 & 11 · 64-bit',
    'dl.win.button': 'Download for Windows',
    'dl.win.more': 'Install guide and SmartScreen warning',
    'dl.close': 'Close guide',
    'dl.win.guide': 'Install on Windows',
    'dl.win.s1': 'Run the installer',
    'dl.win.s1b': 'It installs for the current user only, with no admin access needed.',
    'dl.win.s2': 'If SmartScreen shows a warning',
    'dl.win.s2b':
      'The installer has no publisher certificate yet. Choose <kbd>More info</kbd>, then <kbd>Run anyway</kbd>.',
    'dl.win.s3': 'Create your account',
    'dl.win.s3b': 'Choose <kbd>Create account</kbd>. No email or phone number is needed.',
    'dl.win.note':
      'Already have Driftcall or an older Lucid? Update it in place, and your account and settings are kept.',
    'dl.linux.guide': 'Install on Linux',
    'dl.linux.title': 'Linux',
    'dl.linux.req': 'x64 · Debian / Ubuntu or AppImage',
    'dl.linux.more': 'Install guide and terminal commands',
    'dl.linux.n1': 'Updates are installed from inside the app.',
    'dl.linux.n2': 'Supports PipeWire and Wayland, XDG autostart, and the desktop keyring.',
    'dl.source': 'All official versions are also available on Lucid’s GitHub Releases page.',
    'v.title': 'All versions',
    'v.lead':
      'Every release with its files. Versions 1.0.0 to 1.0.7 were published under the earlier name, Driftcall.',
    'faq.title': 'Common questions',
    'faq.lead': 'Choose a question to see its answer.',
    q1: 'What does a standard account include?',
    a1: 'Voice with noise cancellation, the sound mixer, pop-out streams, chat, game detection and private servers. Special roles such as <b>Plus</b>, <b>Pro</b> and <b>VIP</b> have animated badges and extra features.',
    q2: 'How do I join a server?',
    a2: 'After creating your account, choose <kbd>+</kbd>, then <kbd>Join with an invite code</kbd>, and enter the code. You can also create a server of your own.',
    q3: 'Is the app available in Persian?',
    a3: 'The app interface is currently in English, but Persian text, names and statuses are shown right-to-left and clearly in chat and profiles.',
    q4: 'How do updates work?',
    a4: 'Lucid checks for a new version when it starts. To install, open <kbd>Settings → About</kbd> and choose <kbd>Install &amp; restart</kbd>.',
    q5: 'Are messages end-to-end encrypted?',
    a5: 'Yes. Messages, files, calls and streams are end-to-end encrypted from version 1.0.61 on. The server sees only things like the sender, time, size, reactions and profiles. Older messages and songs of the music bot are not included. Choose a strong password, because it opens your chats on a new PC.',
    q6: 'Is there a Mac or mobile version?',
    a6: 'Not at the moment. Lucid is available for Windows 10 and 11 and for Linux, both 64-bit.',
    'foot.title': 'Bring your team together in Lucid',
    'foot.lead': 'Download it, create an account, and add your teammates with an invite code.',
    'foot.cta': 'Download Lucid',
    'foot.tag': 'Your team’s voice, streams and chat in one app.',
    'foot.sections': 'Sections',
    'foot.label': 'Links',
    'foot.label2': 'Links',
    'foot.up': 'Back to top',
    'foot.releases': 'All versions on GitHub',
    'foot.source': 'Source code',
  }

  const ROTATOR = {
    fa: ['صدای شفاف', 'استریم روان', 'اتصال پایدار', 'چت سریع', 'ارتباط امن'],
    en: ['clear voice', 'smooth streams', 'stable connections', 'fast chat', 'secure calls'],
  }

  // Strings built at runtime, in both languages.
  const T = {
    fa: {
      noteMac: 'لوسید در حال حاضر نسخه‌ی مک ندارد. فایل‌های زیر برای ویندوز و لینوکس ۶۴ بیتی هستند.',
      noteMobile: 'لوسید برنامه‌ی دسکتاپ است. این صفحه را در ویندوز یا لینوکس باز کنید.',
      version: 'نسخه',
      newest: (v) => `تازه‌ترین نسخه: ${v}`,
      linuxLag: (v) => `نسخه ${v} هنوز بسته‌ی لینوکس ندارد.`,
      winButton: 'دانلود برای ویندوز',
      winGithubButton: 'دانلود از GitHub',
      winUpdateButton: 'به‌روزرسان کم‌حجم برای کاربران فعلی',
      debSub: 'Debian و Ubuntu',
      cmdDeb: 'Debian و Ubuntu، از پوشه‌ی دانلودها',
      cmdApp: 'اجرای AppImage',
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
      noteMac: 'There is no Mac build yet. The packages below are for Windows and Linux 64-bit.',
      noteMobile: 'Lucid is a desktop app. Open this page on your Windows or Linux PC.',
      version: 'Version',
      newest: (v) => `Latest version: ${v}`,
      linuxLag: (v) => `Version ${v} does not have a Linux package yet.`,
      winButton: 'Download for Windows',
      winGithubButton: 'Download from GitHub',
      winUpdateButton: 'Compact updater (existing users)',
      debSub: 'Debian & Ubuntu',
      cmdDeb: 'Debian & Ubuntu, from your Downloads folder',
      cmdApp: 'Run the AppImage',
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
    // Split by word only: splitting letters would break the joined Persian script.
    const words = ROTATOR[lang][rotatorIdx].split(' ').map((word) => {
      const span = document.createElement('span')
      span.className = 'word'
      span.textContent = word
      return span
    })
    el.replaceChildren(...words.flatMap((word, i) => (i ? [' ', word] : [word])))
    $$('.hero-sign g').forEach((sign, i) => sign.classList.toggle('on', i === rotatorIdx))
  }

  // One entrance per phrase, in ROTATOR order; each acts out what the phrase says.
  // `side` is 1 when the word sits on the right of the line, -1 on the left.
  const ENTRANCES = [
    // Clear voice: comes into focus.
    () => ({ duration: 700, stagger: 0, from: { filter: 'blur(10px)' }, to: { filter: 'blur(0px)' } }),
    // Smooth streams: glides in along the reading direction.
    (side, flow) => ({ duration: 750, stagger: 80, from: { transform: `translateX(${-26 * flow}px)` } }),
    // Stable connection: the two words close the gap between them.
    (side) => ({ duration: 700, stagger: 0, from: { transform: `translateX(${side * 26}px)` } }),
    // Fast chat: rises quickly, one word after the other.
    () => ({ duration: 380, stagger: 90, from: { transform: 'translateY(12px)' } }),
    // Secure: settles into place.
    () => ({ duration: 700, stagger: 0, from: { transform: 'scale(1.06)' } }),
  ]

  function enterPhrase(delay = 0) {
    const rtl = lang === 'fa'
    $$('#hero-rotator .word').forEach((word, i) => {
      const side = (i === 0) === rtl ? 1 : -1
      const { from, to, duration, stagger } = ENTRANCES[rotatorIdx](side, rtl ? -1 : 1)
      word.animate(
        [
          { opacity: 0, ...from },
          { opacity: 1, ...(to ?? { transform: 'none' }) },
        ],
        {
          duration,
          delay: delay + i * stagger,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'backwards',
        },
      )
    })
    for (const line of $$('.hero-sign .on path'))
      line.animate(
        { strokeDashoffset: [100, 0], opacity: [0, 1, 1] },
        { duration: 900, delay: delay + 200, easing: 'cubic-bezier(0.6, 0, 0.2, 1)', fill: 'backwards' },
      )
    $$('.hero-sign .on circle').forEach((dot, i) =>
      dot.animate(
        { transform: ['scale(0)', 'scale(1)'] },
        { duration: 350, delay: delay + 200 + i * 90, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
      ),
    )
  }
  async function rotate() {
    if (document.hidden || $('#intro')) return
    const fade = { duration: 260, easing: 'ease-in', fill: 'both' }
    const leaving = $$('#hero-rotator .word').map((word) => word.animate({ opacity: [1, 0] }, fade))
    const sign = $('.hero-sign .on')?.animate({ opacity: [1, 0] }, fade)
    await Promise.all(leaving.map((a) => a.finished))
    sign?.cancel()
    rotatorIdx = (rotatorIdx + 1) % ROTATOR[lang].length
    updateRotator()
    enterPhrase()
  }
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(rotate, 3800)

  // The questions for search engines always say what the page says.
  function describeFaq() {
    const holder = $('#structured-data')
    if (!holder) return
    const data = JSON.parse(holder.textContent)
    const faq = data['@graph'].find((part) => part['@type'] === 'FAQPage')
    const say = (key) => $(`[data-i18n="${key}"]`, $('.ask-body')).textContent.replace(/\s+/g, ' ').trim()
    faq.inLanguage = lang
    faq.mainEntity = faq.mainEntity.map((_, i) => ({
      '@type': 'Question',
      name: say('q' + (i + 1)),
      acceptedAnswer: { '@type': 'Answer', text: say('a' + (i + 1)) },
    }))
    holder.textContent = JSON.stringify(data)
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
    for (const head of heads) head.el[valueOf(head.el)] = head[lang]
    describeFaq()
    for (const b of $$('[data-lang-toggle]')) {
      b.textContent = t('langLabel')
      b.lang = lang === 'fa' ? 'en' : 'fa'
      b.setAttribute('aria-label', t('langAria'))
    }
    updateRotator()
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
        const { setup, github, update } = win.files
        const alts = []
        if (github)
          alts.push(h('a', { href: github.url, title: github.name, text: t('winGithubButton') }))
        if (update)
          alts.push(
            h('a', {
              href: update.url,
              title: update.name,
              text: `${t('winUpdateButton')} · ${size(update.size)}`,
            }),
          )
        btnSlot.replaceChildren(
          h(
            'a',
            {
              class: `btn ${winPrimary ? 'btn-primary' : 'btn-ghost'} btn-block btn-large`,
              href: setup.url,
              title: setup.name,
            },
            icon('download'),
            h('span', { text: t('winButton') }),
            h('span', { class: 'sub', text: size(setup.size) }),
          ),
          ...(alts.length ? [h('div', { class: 'dl-alts' }, alts)] : []),
        )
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
            { class: `btn ${primary} btn-block btn-large`, href: lin.files.deb.url, title: lin.files.deb.name },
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
              class: 'btn btn-ghost btn-block btn-large',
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
          h('div', { class: 'dl-alts' }, h('a', { href: lin.github, text: t('winGithubButton') })),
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

  function renderFooter() {
    const slot = $('[data-slot="foot-version"]')
    const latest = windowsRelease() || linuxRelease()
    if (!slot || !latest) return
    slot.hidden = false
    slot.textContent = t('newest', num(latest.version))
  }

  function render() {
    renderFooter()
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
    const nav = $('.nav', header)
    const line = $('.nav-line', nav)
    const links = $$('a', nav)
    const sections = links.map((a) => $(a.getAttribute('href')))
    let active = -1
    let lineLeft = 0

    const placeLine = () => {
      const link = links[active]
      line.style.opacity = link ? 1 : 0
      if (!link) return
      const left = link.offsetLeft + 12
      // The leading edge moves faster, so the line stretches towards the next link.
      line.style.transitionDuration = left > lineLeft ? '520ms, 260ms, 200ms' : '260ms, 520ms, 200ms'
      line.style.left = `${left}px`
      line.style.right = `${nav.clientWidth - link.offsetLeft - link.offsetWidth + 12}px`
      lineLeft = left
    }
    const onScroll = () => {
      header.classList.toggle('scrolled', scrollY > 8)
      const atEnd = scrollY > 8 && scrollY + innerHeight >= root.scrollHeight - 4
      const next = atEnd
        ? sections.length - 1
        : sections.filter((s) => s.getBoundingClientRect().top <= innerHeight * 0.4).length - 1
      if (next === active) return
      links[active]?.removeAttribute('aria-current')
      links[next]?.setAttribute('aria-current', 'true')
      active = next
      placeLine()
    }
    addEventListener('scroll', onScroll, { passive: true })
    onScroll()

    const menu = $('.menu-btn', header)
    const setMenu = (open) => {
      header.classList.toggle('menu-open', open)
      menu.setAttribute('aria-expanded', String(open))
    }
    menu.addEventListener('click', () => setMenu(!header.classList.contains('menu-open')))
    document.addEventListener('click', (e) => {
      if (e.target.closest('.nav a') || !e.target.closest('#top')) setMenu(false)
    })
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !header.classList.contains('menu-open')) return
      setMenu(false)
      menu.focus()
    })
    matchMedia('(min-width: 761px)').addEventListener('change', () => setMenu(false))

    const resized = new ResizeObserver(placeLine)
    for (const link of links) resized.observe(link)

    new IntersectionObserver(
      (entries) => header.classList.toggle('cta-quiet', entries[entries.length - 1].isIntersecting),
      { rootMargin: '-72px 0px 0px' },
    ).observe($('#hero-cta'))
  }

  /* ---------- intro ---------- */

  const WINDUP = 280
  const TRAVEL = 500
  const SETTLE = 900

  // Wind-up, launch and spring landing, squashed and stretched along the line of travel.
  function flightFrames(dx, dy, endScale) {
    const dist = Math.hypot(dx, dy) || 1
    const ux = dx / dist
    const uy = dy / dist
    const angle = Math.atan2(dy, dx)
    const pull = Math.min(48, dist * 0.08)
    const overshoot = Math.min(26, dist * 0.045)
    const omega = (2 * Math.PI) / 300
    const bow = dist * 0.13 * (ux < 0 ? -1 : 1)
    // Arrival speed equals the spring's starting speed, so the landing has no visible seam.
    const slope = (overshoot * omega * TRAVEL) / (dist + pull)
    const total = WINDUP + TRAVEL + SETTLE
    const steps = 110
    const frames = []
    for (let n = 0; n <= steps; n++) {
      const ms = (n / steps) * total
      let along
      let side = 0
      let stretch
      let scale
      let tilt = 0
      if (ms < WINDUP) {
        const u = ms / WINDUP
        const e = u * u * (3 - 2 * u)
        along = -pull * e
        stretch = -0.2 * e
        scale = 1 + 0.1 * e
        tilt = -10 * e
      } else if (ms < WINDUP + TRAVEL) {
        const u = (ms - WINDUP) / TRAVEL
        const e = (3 - slope) * u * u + (slope - 2) * u * u * u
        along = -pull + (dist + pull) * e
        side = bow * Math.sin(Math.PI * e)
        stretch = -0.2 * (1 - u) ** 3 + 0.55 * Math.sin(Math.PI * u) ** 2
        scale = 1.1 + (endScale - 1.1) * e
        tilt = -10 * (1 - u) ** 2
      } else {
        const s = ms - WINDUP - TRAVEL
        const wave = Math.sin(omega * s)
        along = dist + overshoot * Math.exp(-s / 190) * wave
        stretch = -0.36 * Math.exp(-s / 220) * wave
        scale = endScale
        tilt = 9 * Math.exp(-s / 200) * wave
      }
      if (n === steps) {
        along = dist
        stretch = 0
        tilt = 0
      }
      const x = ux * along - uy * side
      const y = uy * along + ux * side
      const long = 1 + stretch
      frames.push({
        transform:
          `translate(${x}px, ${y}px) rotate(${angle}rad) scale(${long}, ${1 / long}) ` +
          `rotate(${-angle}rad) rotate(${tilt}deg) scale(${scale})`,
      })
    }
    return { frames, total }
  }

  async function playIntro() {
    const intro = $('#intro')
    if (!intro) return
    try {
      const style = getComputedStyle(intro)
      const target = $('.top .brand-mark')
      if (style.display === 'none' || style.visibility === 'hidden' || !target) return

      const loading = intro
        .getAnimations({ subtree: true })
        .filter((a) => a.animationName !== 'intro-failsafe')
      await Promise.all(loading.map((a) => a.finished))

      intro.style.animation = 'none'
      intro.style.pointerEvents = 'none'
      root.classList.add('intro-flying')

      const mark = $('.intro-mark', intro)
      const from = mark.getBoundingClientRect()
      const to = target.getBoundingClientRect()
      const dx = to.left + to.width / 2 - (from.left + from.width / 2)
      const dy = to.top + to.height / 2 - (from.top + from.height / 2)
      const endScale = to.width / from.width
      const impact = WINDUP + TRAVEL
      const { frames, total } = flightFrames(dx, dy, endScale)

      $('.intro-line', intro).animate({ opacity: [1, 0] }, { duration: 200, fill: 'forwards' })
      $('.intro-bg', intro).animate(
        { opacity: [1, 0] },
        { duration: 500, delay: WINDUP, easing: 'ease-out', fill: 'forwards' },
      )
      $('#main').animate(
        { opacity: [0, 1], transform: ['translateY(28px)', 'none'] },
        { duration: 800, delay: WINDUP + 100, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
      )
      $('.top .brand span').animate(
        { opacity: [0, 1], transform: [`translateX(${root.dir === 'rtl' ? 16 : -16}px)`, 'none'] },
        { duration: 520, delay: impact + 40, easing: 'cubic-bezier(0.34, 1.8, 0.64, 1)', fill: 'backwards' },
      )
      $('.top-row').animate(
        { transform: ['none', 'translateY(-4px)', 'translateY(2px)', 'none'] },
        { duration: 420, delay: impact, easing: 'ease-out' },
      )
      $('.intro-ring', intro).animate(
        {
          opacity: [0.7, 0],
          transform: [endScale, endScale * 2.6].map((s) => `translate(${dx}px, ${dy}px) scale(${s})`),
        },
        { duration: 520, delay: impact, easing: 'ease-out' },
      )
      $$('g rect', mark).forEach((bar, i) =>
        bar.animate(
          { transform: [1, 0.45, 1.2, 0.9, 1].map((s) => `scaleY(${s})`) },
          { duration: 560, delay: impact + i * 45, easing: 'ease-in-out' },
        ),
      )
      enterPhrase(impact - 150)
      const spring = 'cubic-bezier(0.34, 1.5, 0.64, 1)'
      $('.orbit-enter').animate(
        { transform: ['scale(0) rotate(-40deg)', 'none'] },
        { duration: 800, delay: impact - 250, easing: spring, fill: 'backwards' },
      )
      $$('.orbit-lane').forEach((lane, i) =>
        lane.animate(
          { opacity: [0, 1], transform: ['scale(0.4)', 'none'] },
          { duration: 900, delay: impact - 100 + i * 90, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
        ),
      )
      // Each group's origin is the centre of the orbit, so scaling throws the avatar out of the logo.
      $$('.mate').forEach((mate, i) =>
        mate.animate(
          { transform: ['rotate(-70deg) scale(0)', 'none'] },
          { duration: 950, delay: impact + i * 85, easing: spring, fill: 'backwards' },
        ),
      )
      await mark.animate(frames, { duration: total, fill: 'forwards' }).finished
    } finally {
      root.classList.remove('intro-flying')
      intro.remove()
    }
  }

  /* ---------- orbit tilt ---------- */

  function followPointer() {
    const orbit = $('.orbit')
    const core = $('.orbit-enter')
    const allowed = matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches
    if (!orbit || !core || !allowed) return
    const aim = { x: 0, y: 0 }
    const pos = { x: 0, y: 0 }
    const speed = { x: 0, y: 0 }
    let running = false
    const step = () => {
      let moving = false
      for (const axis of ['x', 'y']) {
        speed[axis] = (speed[axis] + (aim[axis] - pos[axis]) * 0.045) * 0.86
        pos[axis] += speed[axis]
        if (Math.abs(speed[axis]) > 0.0004 || Math.abs(aim[axis] - pos[axis]) > 0.001) moving = true
      }
      orbit.style.transform = `perspective(900px) rotateX(${-pos.y * 13}deg) rotateY(${pos.x * 13}deg)`
      core.style.transform = `translate(${pos.x * 12}px, ${pos.y * 12}px)`
      running = moving
      if (moving) requestAnimationFrame(step)
    }
    const aimAt = (x, y) => {
      aim.x = x
      aim.y = y
      if (!running) {
        running = true
        requestAnimationFrame(step)
      }
    }
    addEventListener(
      'pointermove',
      (e) => aimAt((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1),
      { passive: true },
    )
    root.addEventListener('pointerleave', () => aimAt(0, 0))
  }

  /* ---------- voice strings ---------- */

  // Inner avatars push the outer avatars' voice lines aside, slip through, and leave them ringing.
  function pluckStrings() {
    const orbit = $('.orbit')
    if (!orbit || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const RADIUS = 132
    const REACH = 22
    const OMEGA = 2 * Math.PI * 3.2
    const DAMPING = 0.11
    const [outerSpin, innerSpin] = $$('.orbit-spin', orbit)
    const baseAngle = (mate) => mate.parentNode.transform.baseVal.getItem(0).angle
    const strings = $$('.mate', outerSpin).map((mate) => ({
      base: baseAngle(mate),
      line: $('.mate-string', mate),
      beam: $('.mate-beam', mate),
      bend: 0,
      speed: 0,
    }))
    const ghosts = $$('.mate', innerSpin).map((mate) => ({
      base: baseAngle(mate),
      body: $('.orbit-upright', mate),
      echoes: $$('.mate-ghost', mate),
    }))
    const spun = (el) => (el.getAnimations()[0]?.effect.getComputedTiming().progress ?? 0) * 360

    let frame = 0
    let last = 0
    const step = (now) => {
      const dt = Math.min(0.032, (now - last) / 1000)
      last = now
      const outer = spun(outerSpin)
      const inner = spun(innerSpin)
      for (const ghost of ghosts) ghost.fade = 0

      for (const string of strings) {
        let pushed = false
        for (const ghost of ghosts) {
          const turn = ghost.base + inner - string.base - outer
          const gap = ((((turn + 180) % 360) + 360) % 360) - 180
          if (Math.abs(gap) > 40) continue
          const side = RADIUS * Math.sin((gap * Math.PI) / 180)
          ghost.fade = Math.max(ghost.fade, Math.exp(-((side / 24) ** 2)))
          if (side > 0 && side < REACH) {
            string.bend = side - REACH
            string.speed = 0
            pushed = true
          }
        }
        if (!pushed) {
          string.speed -= (OMEGA * OMEGA * string.bend + 2 * DAMPING * OMEGA * string.speed) * dt
          string.bend += string.speed * dt
        }
        const b = string.bend.toFixed(2)
        const d = `M0 -168C0 -148 ${b} -150 ${b} -132S0 -112 0 -88`
        string.line.setAttribute('d', d)
        string.beam.setAttribute('d', d)
        string.line.style.opacity = 0.14 + Math.min(1, Math.abs(string.bend) / REACH) * 0.66
      }

      for (const { body, echoes, fade } of ghosts) {
        body.style.opacity = 1 - fade * 0.55
        echoes[0].style.opacity = fade * 0.2
        echoes[1].style.opacity = fade * 0.36
      }
      frame = requestAnimationFrame(step)
    }
    new IntersectionObserver((entries) => {
      cancelAnimationFrame(frame)
      if (!entries[entries.length - 1].isIntersecting) return
      last = performance.now()
      frame = requestAnimationFrame(step)
    }).observe(orbit)
  }

  /* ---------- feature cards ---------- */

  function animateCards() {
    const cards = $$('.vault, .why .card, .dl-card')
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const cipher = $('.cipher bdi')
    if (cipher && !still)
      setInterval(() => {
        if (document.hidden || !cipher.closest('.in')) return
        cipher.textContent = cipher.textContent.replace(/[0-9a-f]/g, (c) =>
          Math.random() < 0.35 ? Math.floor(Math.random() * 16).toString(16) : c,
        )
      }, 90)
    const seen = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          target.classList.toggle('in', isIntersecting)
          if (isIntersecting) target.classList.remove('waiting')
        }
      },
      { threshold: 0.15 },
    )
    for (const card of cards) {
      if (!still) card.classList.add('waiting')
      seen.observe(card)
      card.addEventListener('pointermove', (e) => {
        const box = card.getBoundingClientRect()
        const zoom = card.currentCSSZoom ?? 1
        card.style.setProperty('--mx', `${(e.clientX - box.left) / zoom}px`)
        card.style.setProperty('--my', `${(e.clientY - box.top) / zoom}px`)
      })
    }
  }

  /* ---------- questions ---------- */

  function setupQuestions() {
    const ask = $('.ask')
    if (!ask) return
    const tabs = $$('[role="tab"]', ask)
    const select = (chosen) => {
      for (const tab of tabs) {
        const on = tab === chosen
        tab.setAttribute('aria-selected', String(on))
        tab.tabIndex = on ? 0 : -1
        document.getElementById(tab.getAttribute('aria-controls')).classList.toggle('on', on)
      }
      // On phones the questions are a sideways strip; keep the chosen one in the middle.
      const list = $('.ask-list', ask)
      const box = list.getBoundingClientRect()
      const own = chosen.getBoundingClientRect()
      list.scrollBy({ left: own.left + own.width / 2 - (box.left + box.width / 2), behavior: 'smooth' })
    }
    for (const [i, tab] of tabs.entries()) {
      tab.addEventListener('click', () => select(tab))
      tab.addEventListener('keydown', (e) => {
        const forward = e.key === 'ArrowDown' || e.key === (root.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight')
        const back = e.key === 'ArrowUp' || e.key === (root.dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft')
        if (!forward && !back) return
        e.preventDefault()
        const next = tabs[(i + (forward ? 1 : -1) + tabs.length) % tabs.length]
        select(next)
        next.focus()
      })
    }
    ask.classList.add('ready')
    new IntersectionObserver(
      (entries, seen) => {
        if (!entries.some((e) => e.isIntersecting)) return
        seen.disconnect()
        if (!$('[aria-selected="true"]', ask)) select(tabs[0])
      },
      { threshold: 0.25 },
    ).observe(ask)
  }

  /* ---------- footer ---------- */

  // The header is sticky, so a plain #top link finds it already in view and does not scroll.
  document.addEventListener('click', (e) => {
    if (!e.target.closest('a[href="#top"]')) return
    e.preventDefault()
    scrollTo({ top: 0 })
  })

  function setupFooter() {
    const end = $('.foot-end')
    const wave = $('.foot-wave')
    if (!end || !wave) return
    const count = innerWidth < 700 ? 26 : 56
    const bars = Array.from({ length: count }, () => ({ el: h('i'), level: 0, speed: 0 }))
    wave.append(...bars.map((bar) => bar.el))
    const idle = (i, time) =>
      0.24 + 0.1 * Math.sin(time * 1.5 + i * 0.34) + 0.07 * Math.sin(time * 2.6 - i * 0.71)

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const [i, bar] of bars.entries()) bar.el.style.transform = `scaleY(${idle(i, 0)})`
      return
    }

    // Without a mouse the crest wanders on its own.
    const touch = matchMedia('(hover: none)').matches
    let pointer = null
    end.addEventListener('pointermove', (e) => {
      pointer = (e.clientX / innerWidth) * count
    })
    end.addEventListener('pointerleave', () => {
      pointer = null
    })

    let frame = 0
    let last = 0
    const step = (now) => {
      const dt = Math.min(0.032, (now - last) / 1000)
      last = now
      const crest = pointer ?? (touch ? count * (0.5 + 0.42 * Math.sin(now / 1600)) : null)
      for (const [i, bar] of bars.entries()) {
        const lift = crest === null ? 0 : 0.6 * Math.exp(-(((i + 0.5 - crest) / (count * 0.07)) ** 2))
        const aim = idle(i, now / 1000) + lift
        bar.speed += ((aim - bar.level) * 130 - bar.speed * 9) * dt
        bar.level += bar.speed * dt
        bar.el.style.transform = `scaleY(${Math.max(0.03, bar.level).toFixed(3)})`
      }
      frame = requestAnimationFrame(step)
    }
    end.classList.add('waiting')
    new IntersectionObserver(
      (entries) => {
        cancelAnimationFrame(frame)
        if (!entries[entries.length - 1].isIntersecting) return
        end.classList.remove('waiting')
        end.classList.add('in')
        last = performance.now()
        frame = requestAnimationFrame(step)
      },
      { threshold: 0.2 },
    ).observe(end)
  }

  /* ---------- one section per screen ---------- */

  // A turn of the wheel or a key moves to the next section. Phones and small windows scroll as usual.
  function setupPages() {
    const pages = $$('.hero, .section, .foot')
    const pager = $('.pager')
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    const wide = matchMedia('(min-width: 1000px) and (min-height: 560px) and (hover: hover) and (pointer: fine)')
    const SMALLEST = 0.78
    const MOVE = 900
    let frame = 0
    let active = -1

    const dots = pages.map((page, i) => {
      const dot = h('button', { type: 'button', tabindex: '-1' })
      dot.append(h('i'))
      dot.addEventListener('click', () => moveTo(topOf(i)))
      return dot
    })
    pager.append(...dots)

    const end = () => root.scrollHeight - innerHeight
    const topOf = (i) => (i ? Math.min(end(), pages[i].getBoundingClientRect().top + scrollY) : 0)

    // A section taller than the screen gets more than one stop.
    function stops() {
      const all = []
      for (const [i, page] of pages.entries()) {
        const top = topOf(i)
        const extra = page.getBoundingClientRect().bottom + scrollY - innerHeight - top
        const parts = extra > 8 ? Math.ceil(extra / (innerHeight * 0.75)) : 0
        for (let n = 0; n <= parts; n++) all.push(Math.min(end(), top + (parts && (extra * n) / parts)))
      }
      return all
    }

    function mark() {
      const middle = innerHeight / 2
      let now = pages.findLastIndex((page) => page.getBoundingClientRect().top <= middle)
      if (now < 0) now = 0
      if (now === active) return
      active = now
      for (const [i, page] of pages.entries()) {
        page.classList.toggle('on', i === now)
        dots[i].classList.toggle('on', i === now)
      }
    }

    function moveTo(to) {
      cancelAnimationFrame(frame)
      frame = 0
      if (still.matches) return scrollTo({ top: to, behavior: 'instant' })
      const from = scrollY
      const start = performance.now()
      const step = (now) => {
        const t = Math.min(1, Math.max(0, (now - start) / MOVE))
        const eased = t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2
        scrollTo({ top: from + (to - from) * eased, behavior: 'instant' })
        frame = t < 1 ? requestAnimationFrame(step) : 0
        if (!frame) arrived = now
      }
      frame = requestAnimationFrame(step)
    }

    function turn(forward) {
      const y = scrollY
      const to = forward ? stops().find((stop) => stop > y + 4) : stops().findLast((stop) => stop < y - 4)
      if (to !== undefined) moveTo(to)
    }

    const paged = () => root.classList.contains('paged')
    // Lists inside the page keep their own scrolling.
    const scrollsInside = (el, down) => {
      for (; el && el !== document.body; el = el.parentElement) {
        if (el.scrollHeight <= el.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(el).overflowY)) continue
        if (down ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return true
      }
      return false
    }

    let arrived = 0
    let lastWheel = 0
    let lastSize = 0
    addEventListener(
      'wheel',
      (e) => {
        if (!paged() || e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
        if (!frame && scrollsInside(e.target, e.deltaY > 0)) return
        e.preventDefault()
        const now = performance.now()
        const size = Math.abs(e.deltaY) * (e.deltaMode === 1 ? 33 : 1)
        // A touchpad keeps sending ever smaller steps after the fingers have left it.
        const fresh =
          now - lastWheel > 140 || size > lastSize * 1.6 + 8 || (size >= lastSize && size >= 80 && now - arrived > 200)
        lastWheel = now
        lastSize = size
        if (!frame && fresh && size > 2 && !$('#intro')) turn(e.deltaY > 0)
      },
      { passive: false },
    )

    addEventListener('keydown', (e) => {
      if (!paged() || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return
      if (e.target.closest('input, textarea, select, [contenteditable], [role="tab"]')) return
      if (e.key === ' ' && e.target.closest('button, a, summary')) return
      const down = e.key === 'ArrowDown' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)
      const up = e.key === 'ArrowUp' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)
      if (!down && !up) return
      e.preventDefault()
      if (!frame && !$('#intro')) turn(down)
    })

    $('.hero-next').addEventListener('click', () => turn(true))
    document.addEventListener('click', (e) => {
      if (!e.target.closest('a[href^="#"]')) return
      cancelAnimationFrame(frame)
      frame = 0
    })
    addEventListener('scroll', mark, { passive: true })

    // Sections a little taller than the screen become smaller until they fit.
    function fit() {
      const on = wide.matches
      const keep = Math.max(0, active)
      const wasAtTop = on && paged() && Math.abs(topOf(keep) - scrollY) < innerHeight / 2
      root.classList.toggle('paged', on)
      for (const page of pages) {
        if (!page.matches('.section')) continue
        const wrap = $('.wrap', page)
        wrap.style.zoom = ''
        wrap.style.maxWidth = ''
        if (!on) continue
        const width = parseFloat(getComputedStyle(wrap).maxWidth)
        for (let zoom = 1; page.offsetHeight > innerHeight + 1 && zoom > SMALLEST; ) {
          zoom = Math.max(SMALLEST, zoom - 0.02)
          wrap.style.zoom = zoom
          wrap.style.maxWidth = width / zoom + 'px'
        }
      }
      if (wasAtTop && !frame) scrollTo({ top: topOf(keep), behavior: 'instant' })
      mark()
    }
    addEventListener('resize', fit)
    wide.addEventListener('change', fit)
    new MutationObserver(fit).observe(root, { attributes: true, attributeFilter: ['lang'] })
    document.fonts?.ready.then(fit)
    fit()
  }

  /* ---------- the promise, told word by word ---------- */

  function tellPromise() {
    const promise = $('.promise')
    if (!promise || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // Persian letters join, so the text is split into words and never into letters.
    function split() {
      let at = 450
      for (const part of $$('h2, p', promise)) {
        const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT)
        const texts = []
        while (walker.nextNode()) texts.push(walker.currentNode)
        for (const text of texts) {
          if (text.parentElement.closest('.word')) continue
          const pieces = text.data.split(/(\s+)/).map((piece) => {
            if (!piece.trim()) return piece
            const time = 75 + piece.length * 20
            const word = h('span', { class: 'word', style: `--at: ${at}ms; --for: ${time}ms`, text: piece })
            at += time + (/[.؛;،,]$/.test(piece) ? 320 : 0)
            return word
          })
          text.replaceWith(...pieces)
        }
        at += 350
      }
    }
    split()
    new MutationObserver(split).observe(root, { attributes: true, attributeFilter: ['lang'] })
    new IntersectionObserver(
      (entries) => {
        const { intersectionRatio } = entries[entries.length - 1]
        if (intersectionRatio >= 0.6) promise.classList.add('telling')
        else if (!intersectionRatio) promise.classList.remove('telling')
      },
      { threshold: [0, 0.6] },
    ).observe($('p', promise))
  }

  applyLang()
  tellPromise()
  setupPages()
  load()
  setupFooter()
  setupQuestions()
  animateCards()
  playIntro()
  followPointer()
  pluckStrings()
})()
