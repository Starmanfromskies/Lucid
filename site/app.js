(() => {
  const REPO = 'Starmanfromskies/Lucid'
  const RELEASES_API = `https://api.github.com/repos/${REPO}/releases?per_page=20`
  const STATIC_FEED = './releases.json'
  const STORAGE_KEY = 'lucid.site.lang'
  const CACHE_KEY = 'lucid.site.releases.v1'

  // Latest verified release snapshot (automatically refreshed by ops/sync-site.cjs on every release).
  // AUTO-FALLBACK-START
  const FALLBACK_RELEASES = [
    {
      "tag_name": "v1.0.61",
      "published_at": "2027-01-01T18:57:24Z",
      "assets": [
        {
          "name": "Lucid-Update-1.0.61.exe",
          "size": 1135104,
          "browser_download_url": "https://github.com/Starmanfromskies/Lucid/releases/download/v1.0.61/Lucid-Update-1.0.61.exe"
        },
        {
          "name": "Lucid-Setup-1.0.61.exe",
          "size": 156504810,
          "browser_download_url": "https://github.com/Starmanfromskies/Lucid/releases/download/v1.0.61/Lucid-Setup-1.0.61.exe"
        },
        {
          "name": "Lucid-1.0.61-linux-update.json",
          "size": 541,
          "browser_download_url": "https://github.com/Starmanfromskies/Lucid/releases/download/v1.0.61/Lucid-1.0.61-linux-update.json"
        },
        {
          "name": "Lucid-1.0.61-linux-SHA256SUMS.txt",
          "size": 196,
          "browser_download_url": "https://github.com/Starmanfromskies/Lucid/releases/download/v1.0.61/Lucid-1.0.61-linux-SHA256SUMS.txt"
        }
      ]
    },
    {
      "tag_name": "v1.0.50",
      "published_at": "2026-12-23T22:37:18Z",
      "assets": [
        {
          "name": "Lucid-1.0.50-linux-update.json",
          "size": 541,
          "browser_download_url": "https://github.com/Starmanfromskies/Lucid/releases/download/v1.0.50/Lucid-1.0.50-linux-update.json"
        },
        {
          "name": "Lucid-1.0.50-linux-amd64.deb",
          "size": 131707212,
          "browser_download_url": "https://github.com/Starmanfromskies/Lucid/releases/download/v1.0.50/Lucid-1.0.50-linux-amd64.deb"
        },
        {
          "name": "Lucid-1.0.50-linux-SHA256SUMS.txt",
          "size": 196,
          "browser_download_url": "https://github.com/Starmanfromskies/Lucid/releases/download/v1.0.50/Lucid-1.0.50-linux-SHA256SUMS.txt"
        },
        {
          "name": "Lucid-Update-1.0.50.exe",
          "size": 13912064,
          "browser_download_url": "https://github.com/Starmanfromskies/Lucid/releases/download/v1.0.50/Lucid-Update-1.0.50.exe"
        },
        {
          "name": "Lucid-1.0.50-linux-x86_64.AppImage",
          "size": 159292502,
          "browser_download_url": "https://github.com/Starmanfromskies/Lucid/releases/download/v1.0.50/Lucid-1.0.50-linux-x86_64.AppImage"
        },
        {
          "name": "Lucid-Setup-1.0.50.exe",
          "size": 150940415,
          "browser_download_url": "https://github.com/Starmanfromskies/Lucid/releases/download/v1.0.50/Lucid-Setup-1.0.50.exe"
        }
      ]
    }
  ]
  // AUTO-FALLBACK-END

  const I18N = {
    fa: {
      pageTitle: 'لوسید — پاتوق گیمری دوستان؛ ویس کریستالی، استریم روان و چت سریع',
      pageDesc:
        'لوسید (Lucid) پاتوق دسکتاپ سریع، سبک و اختصاصی برای گیمرها و دوستان است: صدای شفاف با حذف نویز هوش مصنوعی، استریم جوین‌شدنی با پنجره جداگانه و ولوم مستقل، مسیریابی هوشمند ضداختلال و چت روان روی ویندوز و لینوکس.',
      'nav.features': 'امکانات',
      'nav.download': 'دانلود',
      'nav.faq': 'سوالات متداول',
      'nav.github': 'گیت‌هاب',
      'nav.cta': 'دانلود لوسید',
      'hero.title': 'خونه‌ی جدید اسکواد شما؛ صدای کریستالی، استریم روان، بدون لگ',
      'hero.subtitle':
        'لوسید برای شب‌های گیم، کال‌های طولانی با رفقا و استریم بی‌دردسر ساخته شده — با حذف نویز هوش مصنوعی که صدای کیبورد مکانیکی رو محو می‌کنه، استریم جوین‌شدنی با پنجره جداگانه و صدای مستقل، پینگ پایدار و طراحی فوق‌سبک که حتی یک فریم از بازیتون کم نمی‌کنه.',
      'hero.primaryWin': 'دانلود برای ویندوز (x64)',
      'hero.primaryLinux': 'دانلود برای لینوکس (.deb)',
      'hero.secondaryCta': 'دانلود برای لینوکس',
      'hero.secondaryWin': 'دانلود برای ویندوز',
      'hero.metaTrust': 'آپدیت خودکار امضاشده با Ed25519 (ویندوز و لینوکس)',
      'demo.label': 'فیلتر نویز میکروفون:',
      'demo.rnnoise': 'حذف نویز متعادل و کم‌مصرف در ۴۸ کیلوهرتز روی سیستم شما',
      'demo.gtcrn': 'جداسازی عصبی صدا برای محیط‌های پرنویز و کیبورد مکانیکی',
      'demo.dfn3': 'مدل تمام‌باند DeepFilterNet 3 (۴۸ کیلوهرتز) + حذف اکوی Chrome-wide',
      'stats.audio': 'حذف نویز عصبی کیبورد + اکولایزر آستانه صدا',
      'stats.stream': 'استریم جوین‌شدنی با پنجره جداگانه و ولوم مستقل',
      'stats.files': 'مسیریابی هوشمند برای پینگ پایین و بدون قطعی',
      'stats.free': 'فوق‌سبک روی CPU و رم، بدون افت FPS وسط بازی',
      'download.kicker': 'دریافت مستقیم و همیشه به‌روز',
      'download.title': 'آخرین نسخه لوسید رو دانلود کن',
      'download.subtitle':
        'لینک‌های ویندوز و لینوکس به‌صورت خودکار با آخرین ریلیز رسمی همگام می‌شن. آپدیت‌های بعدی هم مستقیم داخل خود برنامه با تایید امضای Ed25519 نصب می‌شن.',
      'download.recommended': 'پیشنهادی برای سیستم شما',
      'download.win.title': 'ویندوز ۱۰ و ۱۱ (x64)',
      'download.win.desc':
        'نصب سریع تک‌کلیک بدون نیاز به دسترسی ادمین. شامل استریم با صدای مستقل، تشخیص خودکار بازی‌ها و آیکون زنده Clearwave در تسک‌بار که با صداتون نبض می‌زنه.',
      'download.win.full': 'دانلود فایل نصب کامل (.exe)',
      'download.win.compact': 'آپدیتر کم‌حجم (برای کاربران فعلی)',
      'download.win.note1': 'پروفایل و تنظیمات نسخه‌های قبلی Driftcall / Lucid حفظ می‌شه.',
      'download.win.note2': 'آپدیت‌های بعدی با امضای Ed25519 مستقیم از داخل برنامه نصب می‌شن.',
      'download.linux.title': 'لینوکس (x64)',
      'download.linux.desc':
        'یکپارچه‌سازی بومی با دسکتاپ لینوکس، XDG autostart، Keyring امن، اسکرین‌شیر با PipeWire/Wayland و سیستم آپدیت درون‌برنامه‌ای امضاشده.',
      'download.linux.deb': 'بسته Debian / Ubuntu (.deb)',
      'download.linux.appimage': 'فایل مستقل AppImage',
      'download.copy': 'کپی',
      'download.copied': 'کپی شد!',
      'download.linux.note': 'امضای ناشر Ed25519 و هش SHA-256 پیش از نصب بررسی می‌شه.',
      'features.kicker': 'چرا گیمرها عاشق لوسید می‌شن؟',
      'features.title': 'همه‌چیز برای یه اسکواد سرحال و دورهمی بی‌دردسر',
      'features.subtitle':
        'از همون لحظه‌ی اول با حساب عادی همه ابزارهای اصلی ویس، استریم و چت آماده است — بدون شلوغی اضافه، بدون تبلیغات و با قابلیت ارتقا به نقش‌های ویژه برای امکانات پیشرفته‌تر.',
      'features.f1.title': 'صدای کریستالی وسط فایت + میکسر کامل صدا',
      'features.f1.desc':
        'اکولایزر آستانه میکروفون (Mic Threshold) و حذف نویز هوشمند که صدای کلیدهای مکانیکی و فن کیس رو حذف می‌کنه، همراه با حذف اکوی واقعی، تنظیم صدای هر رفیق تا ۲۰۰٪ و اسلایدرهای جداگانه برای صدای اینترنس، ساوندبورد، تماس و پیام‌ها.',
      'features.f2.title': 'استریم جوین‌شدنی با پنجره جداگانه',
      'features.f2.desc':
        'هر وقت خواستی روی استریم رفیقت جوین شو یا خارج شو، صدای استریم رو جدا از میکروفونش کم‌وزیاد یا میوت کن و با دکمه Open in another window استریم رو بنداز روی مانیتور دوم با اندازه دلخواه!',
      'features.f3.title': 'مسیریابی هوشمند و پینگ پایدار',
      'features.f3.desc':
        'قبل از ورود، مسیر مستقیم و گیت‌وی‌های رله تاییدشده رو تست می‌کنه و کم‌پینگ‌ترین مسیر پایدار رو می‌چینه — بدون قطع تماس وسط بازی تمام‌صفحه و حتی روی شبکه‌های پُر اختلال.',
      'features.f4.title': 'هویت گیمری، وضعیت بازی و پروفایل شیک',
      'features.f4.desc':
        'نمایش خودکار بازی در حال اجرا (Steam، Epic، GOG و بازی‌های لینوکس)، پروفایل شخصی با آواتار و استاتوس و بایو، بج‌های متحرک نقش‌ها و کلی افکت و ساوندبورد باحال برای جمع‌های صمیمی.',
      'features.f5.title': 'چت سریع با منوی راست‌کلیک و اشتراک فایل',
      'features.f5.desc':
        'سرورهای خصوصی و پی‌وی سریع با منوی راست‌کلیک روی پیام‌ها و چت، ریپلای، پین، جستجوی آنی، ری‌اکشن و ایموجی، و ارسال راحت اسکرین‌شات و کلیپ با پیش‌نمایش زنده.',
      'features.f6.title': 'طراحی Lucid Dock و صفر افت FPS',
      'features.f6.desc':
        'داک مدرن با Status Line زنده، تنظیم سایز فونت و رابط کاربری، کنترل کامل از System Tray و مصرف منابع ناچیز تا حتی وسط سنگین‌ترین بازی‌ها هم هیچ لگی حس نکنی.',
      'features.f7.title': 'امنیت واقعی، حریم خصوصی و آپدیت امضاشده روی ویندوز و لینوکس',
      'features.f7.desc':
        'اتصال مستقیم با TLS Pinning، تشخیص بازی ۱۰۰٪ محلی بدون ارسال مسیر فایل‌های سیستم، و آپدیت‌های خودکار امضاشده با Ed25519 برای هر دو سیستم‌عامل ویندوز و لینوکس — به همراه نقش‌های اختیاری (Plus، Pro و VIP) برای کاربرهایی که امکانات حرفه‌ای‌تر و استایل‌های اختصاصی می‌خوان.',
      'start.kicker': 'شروع سریع',
      'start.title': 'کمتر از یک دقیقه تا اولین ویس با اسکواد',
      'start.s1.title': 'دانلود و نصب',
      'start.s1.desc':
        'فایل نصب ویندوز یا بسته لینوکس رو دانلود و اجرا کن. روی ویندوز با یک کلیک بدون نیاز به تنظیم اضافه نصب می‌شه.',
      'start.s2.title': 'ساخت حساب کاربری در چند ثانیه',
      'start.s2.desc':
        'روی Create account بزن و بدون نیاز به ایمیل یا شماره، حساب عادی خودت رو بساز؛ بعدش سرور اسکوادت رو راه بنداز یا با کد دعوت بپر تو جمع رفقات.',
      'start.s3.title': 'بپر تو ویس و استریم کن!',
      'start.s3.desc':
        'وارد Lounge شو، آستانه میکروفون و حذف نویز رو با تست زنده تنظیم کن، استریم بازیت رو بذار و از دورهمی لذت ببر.',
      'faq.kicker': 'پاسخ به سوالات رایج',
      'faq.title': 'سوالات متداول',
      'faq.q1.q': 'چرا ویندوز هنگام اجرای فایل نصب هشدار SmartScreen نشان می‌دهد؟',
      'faq.q1.a':
        'نسخه ویندوز لوسید گواهی تجاری Authenticode ندارد؛ روی «More info» و سپس «Run anyway» کلیک کنید. آپدیت‌های درون‌برنامه‌ای لوسید به‌طور جداگانه با کلید Ed25519 و هش SHA-256 بررسی و تایید می‌شوند.',
      'faq.q2.q': 'فرق فایل نصب کامل (Setup) با فایل آپدیت (Update) در ویندوز چیست؟',
      'faq.q2.a':
        'برای نصب اول حتماً فایل کامل Lucid-Setup را دانلود کنید. فایل کم‌حجم Lucid-Update (حدود ۲۵ تا ۳۰ مگابایت) فقط تغییرات نسخه جدید نسبت به نسخه‌های قبلی نصب‌شده روی سیستم شما را دارد.',
      'faq.q3.q': 'چطور می‌توانم عضو سرور شوم؟ آیا نیاز به ایمیل یا شماره تلفن هست؟',
      'faq.q3.a':
        'خیر. در نسخه بتای باز لوسید نیازی به ایمیل، شماره تلفن یا کد دعوت برای ساخت حساب نیست؛ فقط با یک نام کاربری و رمز عبور می‌توانید ثبت‌نام کنید.',
      'faq.q4.q': 'روی لینوکس نسخه .deb بهتر است یا AppImage؟',
      'faq.q4.a':
        'روی اوبونتو و دبیان، بسته .deb راحت‌تر و سازگارتر است (بدون نیاز به FUSE 2). روی سایر توزیع‌ها می‌توانید از AppImage استفاده کنید. هر دو از آپدیت امضاشده درون‌برنامه‌ای (هم از سرور لوسید و هم از GitHub) پشتیبانی می‌کنند.',
      'faq.q5.q': 'آیا هنگام اختلال اینترنت یا با VPN هم کار می‌کند؟',
      'faq.q5.a':
        'بله! لوسید به‌صورت خودکار مسیر مستقیم و گیت‌وی‌های رله تاییدشده را تست می‌کند و کم‌تاخیرترین مسیر پایدار را انتخاب می‌کند؛ بدون جمع‌آوری موقعیت مکانی و بدون قطع تماس وسط بازی.',
      'faq.q6.q': 'حساب عادی چه امکاناتی دارد و نقش‌های ویژه چیست؟',
      'faq.q6.a':
        'با حساب عادی (User) از همان ابتدا به ویس شفاف، چت، سرورهای خصوصی، استریم جوین‌شدنی، پنجره جداگانه، میکسر صدا و شخصی‌سازی پروفایل دسترسی دارید. نقش‌های ویژه مثل Plus، Pro و VIP نیز برای اعضای خاص، بج‌های متحرک و امکانات اضافه را باز می‌کنند.',
      'footer.tagline': 'پاتوق گیمری ویس، استریم و چت برای رفقا',
      badgeText: (v) => `نسخه ${v} Beta منتشر شد · آماده برای اسکواد روی ویندوز و لینوکس`,
    },
    en: {
      pageTitle: 'Lucid — Your squad’s cozy gaming hub for voice, streams & chat',
      pageDesc:
        'Lucid is a fast, featherweight desktop app for gamers and friends on Windows and Linux x64 — neural noise suppression, joinable pop-out gameplay streams with independent audio, smart low-ping relay routing, and snappy chat.',
      'nav.features': 'Features',
      'nav.download': 'Download',
      'nav.faq': 'FAQ',
      'nav.github': 'GitHub',
      'nav.cta': 'Download Lucid',
      'hero.title': 'Your squad’s new home — crystal voice, silky streams, zero bloat',
      'hero.subtitle':
        'Built for late-night lobbies, clutch callouts, and hanging out with friends — neural noise suppression that silences mechanical keyboards, joinable pop-out gameplay streams with separate audio, smart low-ping relay routing, and a featherweight client that never touches your FPS.',
      'hero.primaryWin': 'Download for Windows (x64)',
      'hero.primaryLinux': 'Download for Linux (.deb)',
      'hero.secondaryCta': 'Download for Linux',
      'hero.secondaryWin': 'Download for Windows',
      'hero.metaTrust': 'Ed25519-signed auto updates on Windows & Linux',
      'demo.label': 'Mic noise filter:',
      'demo.rnnoise': 'Balanced low-CPU 48 kHz speech noise suppression on your PC',
      'demo.gtcrn': 'Neural voice isolation tuned for noisy rooms and mechanical keyboards',
      'demo.dfn3': 'Full-band 48 kHz DeepFilterNet 3 + Chrome-wide echo cancellation',
      'stats.audio': 'Neural keyboard filtering + Mic Threshold EQ',
      'stats.stream': 'Joinable streams with pop-out window & separate audio',
      'stats.files': 'Smart relay routing for low-ping, drop-free calls',
      'stats.free': 'Whisper-light on CPU & RAM — zero FPS drop in-game',
      'download.kicker': 'Always Up-to-Date Direct Downloads',
      'download.title': 'Grab the latest Lucid build',
      'download.subtitle':
        'Windows and Linux links stay synced automatically with every official release. Future updates install smoothly inside Lucid with Ed25519 signature verification.',
      'download.recommended': 'Recommended for your OS',
      'download.win.title': 'Windows 10 & 11 (x64)',
      'download.win.desc':
        'One-click per-user installer with zero admin prompts. Packed with own-audio-excluded gameplay streaming, local game detection, and a live Clearwave taskbar pulse.',
      'download.win.full': 'Download Full Installer (.exe)',
      'download.win.compact': 'Compact Updater (existing users)',
      'download.win.note1': 'Keeps existing Driftcall / Lucid accounts, settings, and local cache.',
      'download.win.note2': 'Future releases verify Ed25519 signatures and update cleanly in-app.',
      'download.linux.title': 'Linux (x64)',
      'download.linux.desc':
        'First-class Linux desktop citizen with XDG autostart, system keyring support, PipeWire/Wayland screen sharing, and signed in-app updates.',
      'download.linux.deb': 'Debian / Ubuntu Package (.deb)',
      'download.linux.appimage': 'Universal AppImage',
      'download.copy': 'Copy',
      'download.copied': 'Copied!',
      'download.linux.note': 'Publisher Ed25519 signature and SHA-256 digest are verified before install.',
      'features.kicker': 'Why squads love Lucid',
      'features.title': 'Everything your crew needs for lag-free nights',
      'features.subtitle':
        'Every standard User account comes ready for clear voice, smooth streams, and cozy hangouts right out of the box — with zero ads, zero bloat, and optional community roles for extra perks.',
      'features.f1.title': 'Clutch-clear voice & full sound mixer',
      'features.f1.desc':
        'Local neural noise cancellation and a visual Mic Threshold Equalizer keep mechanical keyboards and PC fans out of comms, paired with Chrome-wide echo cancellation, 200% per-friend volume boost, and separate sliders for entrance sounds, soundboard, call cues, and alerts.',
      'features.f2.title': 'Joinable streams & pop-out window',
      'features.f2.desc':
        'Hop in or leave a friend’s stream whenever you want, adjust or mute stream audio independently from their voice, and pop the stream out into its own resizable window on your second monitor.',
      'features.f3.title': 'Smart relay routing & rock-solid ping',
      'features.f3.desc':
        'Probes direct paths and verified gateways before you even sign in, keeping calls alive behind fullscreen games and rerouting seamlessly without dropping your squad.',
      'features.f4.title': 'Gamer presence, profiles & squad vibes',
      'features.f4.desc':
        'Automatic local game detection (Steam, Epic, GOG, and native Linux titles), custom avatars, bios, per-server profiles, animated role badges, and built-in Soundboard fun.',
      'features.f5.title': 'Snappy chat with right-click menus & media',
      'features.f5.desc':
        'Private servers and DMs with native right-click menus on every message and chat, quick reactions, replies, pins, instant search, emojis, and drag-and-drop clips with inline previews.',
      'features.f6.title': 'Lucid Dock UI & zero FPS tax',
      'features.f6.desc':
        'Sleek Liquid Glass dock with a live Status Line, adjustable text and interface scaling, full tray controls, and tiny resource usage so your games stay locked at max FPS.',
      'features.f7.title': 'Pinned TLS, local privacy & signed Windows + Linux updates',
      'features.f7.desc':
        'Certificate-pinned connections straight to the core, 100% local game detection that never uploads file paths, and Ed25519-signed in-app updates on both Windows and Linux — plus optional community roles (Plus, Pro, VIP) for power users who want extra cosmetics and higher tiers.',
      'start.kicker': 'Quick Start',
      'start.title': 'From download to squad comms in 60 seconds',
      'start.s1.title': 'Download & install',
      'start.s1.desc':
        'Grab the Windows installer or Linux package above. On Windows, Lucid installs per-user in a single click.',
      'start.s2.title': 'Create your account in seconds',
      'start.s2.desc':
        'Hit Create account — no email, phone number, or invite code needed. Spin up your own server or hop into your friends’ lobby.',
      'start.s3.title': 'Drop into voice & go live',
      'start.s3.desc':
        'Join Lounge, dial in your mic threshold and noise filter with live preview, share your gameplay, and enjoy the night.',
      'faq.kicker': 'Common Questions',
      'faq.title': 'Frequently asked questions',
      'faq.q1.q': 'Why does Windows SmartScreen warn on the first install?',
      'faq.q1.a':
        'Lucid Windows builds do not carry a commercial Authenticode certificate. Click "More info" and then "Run anyway". In-app updates independently verify the Ed25519 publisher signature and SHA-256 checksum.',
      'faq.q2.q': 'What is the difference between Lucid-Setup and Lucid-Update on Windows?',
      'faq.q2.a':
        'Use Lucid-Setup for fresh installations. Lucid-Update (~25–30 MB) is a compact differential updater for existing Lucid users that reconstructs the new build from your cached previous installer.',
      'faq.q3.q': 'Do I need an email address or phone number to join?',
      'faq.q3.a':
        'No. During Lucid Open Beta you do not need an email, phone number, or invite code to sign up — just pick a username and password.',
      'faq.q4.q': 'Should I pick .deb or AppImage on Linux?',
      'faq.q4.a':
        'On Debian and Ubuntu, the .deb package is recommended (no FUSE 2 needed). On other distros, use the AppImage. Both support signed in-app updates from Lucid’s update servers and GitHub.',
      'faq.q5.q': 'Does Lucid work with VPNs or unstable routes?',
      'faq.q5.a':
        'Yes. Lucid probes both the direct path and authenticated gateways before sign-in, picking the lowest-latency stable route without collecting location or dropping live sockets.',
      'faq.q6.q': 'What is included in a standard User account vs. special roles?',
      'faq.q6.a':
        'Every standard User account includes clear voice comms, private servers and DMs, joinable streams with pop-out windows and independent audio, sound mixer controls, and profile customization. Optional roles like Plus, Pro, and VIP unlock animated badges and extra perks.',
      'footer.tagline': 'Your squad’s home for voice, streams & chat',
      badgeText: (v) => `Version ${v} Beta · Built for squads on Windows & Linux`,
    },
  }

  const MODE_TITLES = {
    rnnoise: 'RNNoise · Balanced',
    gtcrn: 'GTCRN · Neural isolation',
    dfn3: 'DeepFilterNet 3 · Full band',
  }

  let lang = detectInitialLang()
  let currentMode = 'dfn3'
  function parseVersion(tag) {
    const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(tag || '').trim())
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null
  }

  function compareVersions(a, b) {
    const va = parseVersion(a)
    const vb = parseVersion(b)
    if (!va && !vb) return 0
    if (!va) return -1
    if (!vb) return 1
    for (let i = 0; i < 3; i++) {
      if (va[i] !== vb[i]) return va[i] - vb[i]
    }
    return 0
  }

  function normalizeReleases(rawList) {
    return (Array.isArray(rawList) ? rawList : [])
      .filter((r) => r && !r.draft && !r.prerelease && parseVersion(r.tag_name) && Array.isArray(r.assets))
      .map((r) => ({
        tag_name: r.tag_name,
        published_at: r.published_at || '',
        assets: r.assets.filter(
          (a) =>
            a &&
            typeof a.name === 'string' &&
            typeof a.browser_download_url === 'string' &&
            a.browser_download_url.startsWith(`https://github.com/${REPO}/releases/download/`),
        ),
      }))
      .filter((r) => r.assets.length > 0)
      .sort((a, b) => compareVersions(b.tag_name, a.tag_name))
  }

  function mergeReleases(currentList, incomingList) {
    const byTag = new Map()
    for (const rel of normalizeReleases(currentList)) byTag.set(rel.tag_name, rel)
    for (const rel of normalizeReleases(incomingList)) {
      const existing = byTag.get(rel.tag_name)
      if (!existing || rel.assets.length >= existing.assets.length) byTag.set(rel.tag_name, rel)
    }
    return Array.from(byTag.values()).sort((a, b) => compareVersions(b.tag_name, a.tag_name))
  }

  function loadCachedReleases() {
    try {
      const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
      if (raw && Array.isArray(raw.releases) && Date.now() - Number(raw.at || 0) < 24 * 60 * 60 * 1000) {
        return raw.releases
      }
    } catch {}
    return []
  }

  function saveCachedReleases(list) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), releases: list.slice(0, 6) }))
    } catch {}
  }

  let releases = mergeReleases(FALLBACK_RELEASES, loadCachedReleases())
  const isLinux = /linux/i.test(navigator.userAgent || '') && !/android/i.test(navigator.userAgent || '')

  function detectInitialLang() {
    const param = new URLSearchParams(location.search).get('lang')
    if (param === 'en' || param === 'fa') return param
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved === 'en' || saved === 'fa') return saved
    } catch {}
    return 'fa'
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return ''
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
    return Math.max(1, Math.round(bytes / 1024)) + ' KB'
  }

  function safeGitHubUrl(url) {
    try {
      const parsed = new URL(url)
      if (parsed.protocol === 'https:' && parsed.hostname === 'github.com') return parsed.href
    } catch {}
    return `https://github.com/${REPO}/releases/latest`
  }

  function findLatestForPlatform(list) {
    let winRelease = null
    let winSetup = null
    let winUpdate = null
    let linuxRelease = null
    let linuxDeb = null
    let linuxAppImage = null
    let linuxSums = null

    for (const rel of list) {
      const assets = Array.isArray(rel.assets) ? rel.assets : []
      if (!winSetup) {
        const setup = assets.find((a) => /^Lucid-Setup-.*\.exe$/i.test(a.name))
        if (setup) {
          winRelease = rel
          winSetup = setup
          winUpdate = assets.find((a) => /^Lucid-Update-.*\.exe$/i.test(a.name)) || null
        }
      }
      if (!linuxDeb && !linuxAppImage) {
        const deb = assets.find((a) => /\.deb$/i.test(a.name))
        const appImage = assets.find((a) => /\.AppImage$/i.test(a.name))
        if (deb || appImage) {
          linuxRelease = rel
          linuxDeb = deb || null
          linuxAppImage = appImage || null
          linuxSums = assets.find((a) => /SHA256SUMS\.txt$/i.test(a.name)) || null
        }
      }
    }
    return { winRelease, winSetup, winUpdate, linuxRelease, linuxDeb, linuxAppImage, linuxSums }
  }

  function applyReleases() {
    const { winRelease, winSetup, winUpdate, linuxRelease, linuxDeb, linuxAppImage, linuxSums } =
      findLatestForPlatform(releases)
    const dict = I18N[lang]
    const topTag =
      winRelease && linuxRelease
        ? compareVersions(winRelease.tag_name, linuxRelease.tag_name) >= 0
          ? winRelease.tag_name
          : linuxRelease.tag_name
        : winRelease?.tag_name || linuxRelease?.tag_name || releases[0]?.tag_name || 'v1.0.29'
    const topVersion = topTag.replace(/^v/, '')

    const navVer = document.getElementById('nav-version')
    if (navVer) navVer.textContent = `${topTag} Beta`

    const badgeEl = document.querySelector('[data-i18n="hero.badge"]')
    if (badgeEl) badgeEl.textContent = dict.badgeText(topVersion)

    if (winRelease && winSetup) {
      const winVer = document.getElementById('win-version-line')
      if (winVer) winVer.textContent = `${winRelease.tag_name} Beta · Windows x64`
      const fullLink = document.getElementById('dl-win-full')
      const fullSize = document.getElementById('dl-win-full-size')
      if (fullLink) fullLink.href = safeGitHubUrl(winSetup.browser_download_url)
      if (fullSize) fullSize.textContent = formatBytes(winSetup.size)
      const upLink = document.getElementById('dl-win-update')
      const upSize = document.getElementById('dl-win-update-size')
      if (winUpdate && upLink) {
        upLink.classList.remove('hidden')
        upLink.href = safeGitHubUrl(winUpdate.browser_download_url)
        if (upSize) upSize.textContent = formatBytes(winUpdate.size)
      } else if (upLink) {
        upLink.classList.add('hidden')
      }
    }

    if (linuxRelease) {
      const linuxVer = document.getElementById('linux-version-line')
      if (linuxVer) linuxVer.textContent = `${linuxRelease.tag_name} · Debian / Ubuntu & AppImage`
      const debLink = document.getElementById('dl-linux-deb')
      const debSize = document.getElementById('dl-linux-deb-size')
      const appLink = document.getElementById('dl-linux-appimage')
      const appSize = document.getElementById('dl-linux-appimage-size')
      const cmdEl = document.getElementById('linux-cmd')
      const sumsEl = document.getElementById('dl-linux-sums')
      if (linuxDeb && debLink) {
        debLink.href = safeGitHubUrl(linuxDeb.browser_download_url)
        if (debSize) debSize.textContent = formatBytes(linuxDeb.size)
        if (cmdEl) cmdEl.textContent = `sudo apt install ./${linuxDeb.name}`
      }
      if (linuxAppImage && appLink) {
        appLink.href = safeGitHubUrl(linuxAppImage.browser_download_url)
        if (appSize) appSize.textContent = formatBytes(linuxAppImage.size)
      }
      if (linuxSums && sumsEl) {
        sumsEl.href = safeGitHubUrl(linuxSums.browser_download_url)
      }
    }

    const heroBtn = document.getElementById('hero-download')
    const heroLabel = document.getElementById('hero-download-label')
    const heroSec = document.querySelector('[data-i18n="hero.secondaryCta"]')
    const heroMeta = document.getElementById('hero-file-meta')
    const winCard = document.getElementById('card-windows')
    const linuxCard = document.getElementById('card-linux')
    const winBadge = document.getElementById('badge-win')
    const linuxBadge = document.getElementById('badge-linux')

    if (isLinux && linuxDeb) {
      if (heroBtn) heroBtn.href = safeGitHubUrl(linuxDeb.browser_download_url)
      if (heroLabel) heroLabel.textContent = dict['hero.primaryLinux']
      if (heroSec) heroSec.textContent = dict['hero.secondaryWin']
      if (heroMeta) heroMeta.textContent = `${linuxDeb.name} · ${formatBytes(linuxDeb.size)}`
      linuxCard?.classList.add('featured')
      linuxBadge?.classList.remove('hidden')
      winCard?.classList.remove('featured')
      winBadge?.classList.add('hidden')
    } else if (winSetup) {
      if (heroBtn) heroBtn.href = safeGitHubUrl(winSetup.browser_download_url)
      if (heroLabel) heroLabel.textContent = dict['hero.primaryWin']
      if (heroSec) heroSec.textContent = dict['hero.secondaryCta']
      if (heroMeta) heroMeta.textContent = `${winSetup.name} · ${formatBytes(winSetup.size)}`
      winCard?.classList.add('featured')
      winBadge?.classList.remove('hidden')
      linuxCard?.classList.remove('featured')
      linuxBadge?.classList.add('hidden')
    }
  }

  function applyLanguage(nextLang) {
    lang = nextLang === 'en' ? 'en' : 'fa'
    const dict = I18N[lang]
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr'
    document.title = dict.pageTitle
    const desc = document.querySelector('meta[name="description"]')
    if (desc) desc.setAttribute('content', dict.pageDesc)

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n')
      if (key && typeof dict[key] === 'string') el.textContent = dict[key]
    })

    document.querySelectorAll('.lang-btn').forEach((btn) => {
      const active = btn.getAttribute('data-lang') === lang
      btn.classList.toggle('active', active)
      btn.setAttribute('aria-pressed', String(active))
    })

    updateDemoMode(currentMode)
    applyReleases()

    try {
      localStorage.setItem(STORAGE_KEY, lang)
    } catch {}
  }

  function updateDemoMode(mode) {
    currentMode = MODE_TITLES[mode] ? mode : 'dfn3'
    const waves = document.getElementById('demo-waves')
    const title = document.getElementById('demo-mode-title')
    const desc = document.getElementById('demo-mode-desc')
    if (waves) waves.setAttribute('data-mode', currentMode)
    if (title) title.textContent = MODE_TITLES[currentMode]
    if (desc) desc.textContent = I18N[lang]['demo.' + currentMode]
    document.querySelectorAll('.mode-pill').forEach((pill) => {
      pill.classList.toggle('active', pill.getAttribute('data-mode') === currentMode)
    })
  }

  // Cursor-tracking specular highlight on Liquid Glass surfaces
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.querySelectorAll('.glass-surface').forEach((el) => {
      el.addEventListener('pointermove', (e) => {
        const rect = el.getBoundingClientRect()
        el.style.setProperty('--mx', `${Math.round(e.clientX - rect.left)}px`)
        el.style.setProperty('--my', `${Math.round(e.clientY - rect.top)}px`)
      })
    })
  }

  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyLanguage(btn.getAttribute('data-lang')))
  })

  document.querySelectorAll('.mode-pill').forEach((pill) => {
    pill.addEventListener('click', () => updateDemoMode(pill.getAttribute('data-mode')))
  })

  const copyBtn = document.getElementById('copy-linux-cmd')
  const linuxCmd = document.getElementById('linux-cmd')
  if (copyBtn && linuxCmd) {
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(linuxCmd.textContent || '')
        copyBtn.textContent = I18N[lang]['download.copied']
        setTimeout(() => {
          copyBtn.textContent = I18N[lang]['download.copy']
        }, 1600)
      } catch {}
    })
  }

  applyLanguage(lang)

  function acceptReleases(incoming, persist) {
    const clean = normalizeReleases(incoming)
    if (!clean.length) return
    releases = mergeReleases(releases, clean)
    if (persist) saveCachedReleases(releases)
    applyReleases()
  }

  // Tier 1: Same-origin static feed synced automatically by GitHub Actions (zero rate limits)
  fetch(STATIC_FEED, { cache: 'no-cache' })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data && Array.isArray(data.releases)) acceptReleases(data.releases, false)
    })
    .catch(() => {})

  // Tier 2: Live GitHub Releases API (picks up newly published releases instantly)
  fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } })
    .then((res) => {
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return res.json()
    })
    .then((data) => acceptReleases(data, true))
    .catch(() => {})
})()
