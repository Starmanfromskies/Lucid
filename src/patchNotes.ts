export type PatchChangeKind = 'new' | 'improved' | 'fixed'

export type PatchChange = {
  kind: PatchChangeKind
  text: string
}

export type PatchNote = {
  version: string
  date: string
  title: string
  changes: readonly PatchChange[]
}

export const PATCH_NOTES: readonly PatchNote[] = [
  {
    version: '1.0.64',
    date: '2027-01-02',
    title: 'Forgot Your Password?',
    changes: [
      {
        kind: 'new',
        text: 'Forgot password? on the sign-in page opens lucidapp.ir, where you set a new one with a code from your email.',
      },
      {
        kind: 'improved',
        text: 'Share your screen has a new look with larger pictures, and the quality details are under Fine tune.',
      },
      {
        kind: 'fixed',
        text: 'The texts of the sign-in page can no longer be selected by accident.',
      },
    ],
  },
  {
    version: '1.0.63',
    date: '2027-01-02',
    title: 'Sign Up on the Website',
    changes: [
      {
        kind: 'new',
        text: 'New accounts are made on lucidapp.ir. Sign up opens the page in your browser, and after that the website can open Lucid and sign you in.',
      },
      {
        kind: 'new',
        text: 'A new sign-in page with a moving wave.',
      },
      {
        kind: 'improved',
        text: 'The title bar and the call show only what you need. The notes about the connection route are gone.',
      },
    ],
  },
  {
    version: '1.0.62',
    date: '2027-01-01',
    title: 'A New Look',
    changes: [
      {
        kind: 'new',
        text: 'A new look for Lucid: the server panel, Settings, Edit profile, Server settings, profile cards, encryption windows and every small window were redesigned.',
      },
      {
        kind: 'new',
        text: 'Friends is one page now. Whoever wrote to you comes first, requests are answered in place, and a conversation opens beside the list.',
      },
      {
        kind: 'new',
        text: 'Servers can have their own picture and a short bio. Owners and admins set them in Server settings.',
      },
      {
        kind: 'new',
        text: 'Point at a message to see how many people have seen it.',
      },
      {
        kind: 'new',
        text: 'All banners, frames, effects and name styles are open to everyone. VIP is gone from the app.',
      },
      {
        kind: 'improved',
        text: 'Right-click menus for people, rooms and messages share one clear design, with the most used actions on top.',
      },
      {
        kind: 'improved',
        text: 'The server bar moves with the mouse wheel when you are in many servers, and the plus always stays in reach.',
      },
      {
        kind: 'improved',
        text: 'The button that hides the server panel is a small dot that opens when the pointer comes near.',
      },
      {
        kind: 'fixed',
        text: 'Search messages puts the cursor into the search field, so you can type right away.',
      },
    ],
  },
  {
    version: '1.0.61',
    date: '2027-01-01',
    title: 'End-to-End Encryption',
    changes: [
      {
        kind: 'new',
        text: 'Messages and files are end-to-end encrypted. They are locked on your PC and open only on the PCs of the people in the conversation. Nobody else can read them, not even Lucid.',
      },
      {
        kind: 'new',
        text: 'Calls, cameras and screen shares are end-to-end encrypted too. Every call has new keys, and they change when somebody leaves.',
      },
      {
        kind: 'new',
        text: 'Sign in on a new PC and your chats are there. If you ever forget your password, your recovery key brings them back. Save it in Settings → Privacy & safety, because Lucid cannot restore it for you.',
      },
      {
        kind: 'new',
        text: 'The lock above a chat shows who is in it. Compare the safety number with a friend to be sure that nobody is in between. Lucid warns you when the key of a person you compared changes.',
      },
      {
        kind: 'improved',
        text: 'Everybody needs this version to join calls and to read new messages. Messages from before stay as they were.',
      },
    ],
  },
  {
    version: '1.0.60',
    date: '2027-01-01',
    title: 'Help When Lucid Opens Slowly',
    changes: [
      {
        kind: 'new',
        text: 'If Lucid needs more than ten seconds to open, a Support button appears. It shows our support account on Telegram, @lucid_support, and opens the chat with one click.',
      },
      {
        kind: 'fixed',
        text: 'While Lucid opens, you can click the programs right next to its small window again. An invisible area around it no longer catches those clicks.',
      },
    ],
  },
  {
    version: '1.0.59',
    date: '2027-01-01',
    title: 'Safer Calls, Links and Updates',
    changes: [
      {
        kind: 'fixed',
        text: 'Nobody can slow down your PC anymore by filling a stream with huge drawings or by sending too many sounds. Drawings also always carry the real name of the person who made them, and nobody can change the drawing of someone else.',
      },
      {
        kind: 'improved',
        text: 'A link that pretends to lead to another site now shows the address that really opens.',
      },
      {
        kind: 'improved',
        text: 'If one of our servers breaks off or sends a damaged file, the update continues from the next one on its own.',
      },
      {
        kind: 'improved',
        text: 'Signing out also removes the profile pictures kept on this PC, and the built-in browser engine has the newest security fixes.',
      },
    ],
  },
  {
    version: '1.0.58',
    date: '2027-01-01',
    title: 'A Simpler About Page',
    changes: [
      {
        kind: 'improved',
        text: 'The Lucid Diagnostic card no longer takes up space in Settings. Lucid still reports problems with calls and startup on its own, so we can fix them.',
      },
    ],
  },
  {
    version: '1.0.57',
    date: '2026-12-29',
    title: 'Lighter Portal Frames',
    changes: [
      {
        kind: 'fixed',
        text: 'Animated frames from the Lucid Portal kept the processor and the graphics card busy all the time, most of all in a chat where several people wear one. They look the same and now take about a third of that.',
      },
      {
        kind: 'improved',
        text: 'These frames now rest while you work in another program, as all other decorations do. In the background they take almost nothing.',
      },
    ],
  },
  {
    version: '1.0.56',
    date: '2026-12-29',
    title: 'Notices After an Update',
    changes: [
      {
        kind: 'fixed',
        text: 'After an update or an automatic start, Lucid could believe you were looking at it while you worked in another program. New messages in the open channel then came without a sound or a notification.',
      },
      {
        kind: 'improved',
        text: 'Frames, names and badges now rest in that case too, so Lucid takes less of your processor in the background.',
      },
    ],
  },
  {
    version: '1.0.55',
    date: '2026-12-29',
    title: 'Lighter on Your PC',
    changes: [
      {
        kind: 'improved',
        text: 'Frames, animated names, badges and scenes use far less of the processor, most of all on fast monitors. They look the same.',
      },
      {
        kind: 'fixed',
        text: 'GIFs stop playing when they are scrolled away, and when Lucid is minimized or in the tray. Before, every GIF you had scrolled past kept running.',
      },
      {
        kind: 'improved',
        text: 'Drawings on a shared screen take less power on fast monitors.',
      },
    ],
  },
  {
    version: '1.0.54',
    date: '2026-12-28',
    title: 'Profile Cards in Voice',
    changes: [
      {
        kind: 'new',
        text: 'Everyone in a voice room has a profile card with their own banner, frame and name style, and a line that says what they are doing.',
      },
      {
        kind: 'new',
        text: 'Voice and chat keep their own places. An empty place suggests rooms and conversations to open.',
      },
      {
        kind: 'improved',
        text: 'The member list opens beside the chat instead of covering it when the window is wide enough.',
      },
      {
        kind: 'improved',
        text: 'The microphone and headphone buttons are in the bottom bar only. The soundboard button is gone from the voice room.',
      },
      {
        kind: 'fixed',
        text: 'GIFs and pictures stay inside their bubble in a narrow chat.',
      },
    ],
  },
  {
    version: '1.0.53',
    date: '2026-12-28',
    title: 'Easier Spotify Setup',
    changes: [
      {
        kind: 'improved',
        text: 'Setting up Spotify starts with one button. Lucid opens the right page, notices the copied Client ID and goes on to the sign-in.',
      },
      {
        kind: 'improved',
        text: 'Lucid comes back to the front by itself after you agree on Spotify’s page.',
      },
      {
        kind: 'improved',
        text: 'Songs, buttons and the add-on show the Spotify icon.',
      },
    ],
  },
  {
    version: '1.0.52',
    date: '2026-12-28',
    title: 'Server Add-ons: Music Bot and Spotify',
    changes: [
      {
        kind: 'new',
        text: 'Server settings have an Add-ons section. Owners and admins with access install add-ons for their own server there.',
      },
      {
        kind: 'new',
        text: 'The Music bot plays songs that members upload, at the same moment for everyone in a voice room, with a queue and a volume of your own.',
      },
      {
        kind: 'new',
        text: 'Connect Spotify and listen together in a voice room. Each person hears the song on their own Spotify Premium.',
      },
      {
        kind: 'new',
        text: 'The song you play in Spotify appears live in your profile and in member lists. You can turn this off.',
      },
    ],
  },
  {
    version: '1.0.50',
    date: '2026-12-24',
    title: 'Subscriptions and Activation Codes',
    changes: [
      {
        kind: 'new',
        text: 'Settings, My account has a Subscription card. Enter an activation code there and see until when your role is active.',
      },
      {
        kind: 'improved',
        text: 'If your stream goes above what your role allows, Lucid now tells you the limit instead of just stopping.',
      },
    ],
  },
  {
    version: '1.0.49',
    date: '2026-12-24',
    title: 'Photos Open in the Chat, a New Look and Built-in GIFs',
    changes: [
      {
        kind: 'new',
        text: 'Photos and GIFs show right in the conversation, with no download step. Click one to fill the window, then zoom, drag, step to the next one, go full screen or save it.',
      },
      {
        kind: 'new',
        text: 'The chat has message bubbles with your own messages on the right, day markers that stay in view, quotes that jump to the original message, highlighted mentions and large emoji. A photo you attach shows a preview before you send it.',
      },
      {
        kind: 'improved',
        text: 'Tenor GIFs are built into Lucid and no longer open a web page in the background. One click sends a GIF, more of them load as you scroll, and Recent keeps the ones you used.',
      },
      {
        kind: 'improved',
        text: 'Photos and GIFs you have seen are saved on this device. They open at once the next time, also after a restart, and older ones in a conversation are prepared before you scroll to them. Signing out removes the saved photos.',
      },
      {
        kind: 'fixed',
        text: 'A photo that finishes loading no longer moves the messages you are reading or leaves you above the newest one.',
      },
    ],
  },
  {
    version: '1.0.48',
    date: '2026-12-23',
    title: 'Lucid Opens Even When Your Linux Keyring Is Locked',
    changes: [
      {
        kind: 'fixed',
        text: 'On Linux desktops that sign in automatically, Lucid no longer freezes at startup until the system keyring is unlocked. The windows and the tray keep working, a new screen tells you the keyring is locked, and your account opens by itself once you enter the keyring password.',
      },
      {
        kind: 'new',
        text: 'You can sign in with your password while the keyring is locked. Lucid saves the new sign-in as soon as the keyring opens.',
      },
      {
        kind: 'fixed',
        text: 'Opening Lucid again after its window crashed reloads the window instead of showing an empty one.',
      },
    ],
  },
  {
    version: '1.0.47',
    date: '2026-12-23',
    title: 'Twenty New Themes Across the Whole App',
    changes: [
      {
        kind: 'new',
        text: 'Replaced the old color themes with 20 new ones, from Neon Alley and Deep Reef to Copper Sky and Lotus Pond. Each has its own accent, background and second light, with a matching palette for profile cards. A saved theme moves to its closest new one, and profile colors you already chose stay as they are.',
      },
      {
        kind: 'fixed',
        text: 'Themes now color the whole app. Calls, stream controls, chat, menus, dialogs, settings, the profile editor and the sign-in screen no longer keep gray panels or lime highlights under another theme.',
      },
      {
        kind: 'fixed',
        text: 'The GIF, sticker and emoji panels stay inside the chat at every window size, so their tabs and close button are always within reach.',
      },
      {
        kind: 'improved',
        text: 'Narrow chats beside a call keep a one-line message box, and the screen share and profile windows fit at the largest interface size. Very bright custom backgrounds are darkened until text is readable.',
      },
      {
        kind: 'improved',
        text: 'Entrance sounds play only when someone enters a voice room. Coming online, joining a server and returning to a call after a short connection drop stay silent.',
      },
      {
        kind: 'improved',
        text: 'The Status Line, the bottom dock and the messages above the conversation now move between every call state with the same soft, steady transition.',
      },
      {
        kind: 'fixed',
        text: 'A stream you were watching comes back by itself after a call reconnects, soundboard clips played in quick succession are no longer dropped, and muting entrance sounds also mutes the ones heard through the call.',
      },
      {
        kind: 'fixed',
        text: 'Scheduled announcements appear and end on time while Lucid is open, loading more Tenor GIFs adds to the list, and video GIFs are named as GIFs in notifications.',
      },
    ],
  },
  {
    version: '1.0.46',
    date: '2026-12-19',
    title: 'Native Tenor GIFs, Borderless Top-Screen Annotate Dock, Borderless Pop-Out & Context Menu Polish',
    changes: [
      {
        kind: 'new',
        text: 'Replaced the embedded Tenor webpage view with a fully native Lucid GIF search grid, category tags, quick-save star buttons and isolated media caching — no browser window or external Tenor UI opens.',
      },
      {
        kind: 'new',
        text: 'Added a borderless floating Lucid annotation dock at the top of the streamer’s Windows screen so hosts can draw directly over their main display (with Draw / Interact click-through toggle) while hiding the self-stream mirror tile.',
      },
      {
        kind: 'improved',
        text: 'Made the pop-out stream window borderless with Lucid’s own draggable title bar and window controls, fixed normal pen and shapes to draw cleanly without neon glow (defaulting to Pen), and replaced width dots with a smooth 0–100 slider with no numeric clutter.',
      },
      {
        kind: 'fixed',
        text: 'Fixed chat right-click context menus to stay cleanly left-aligned (LTR) with proper icon spacing, and added full silent MP4/WebM GIF support (including Telegram saved GIFs) in both My GIFs and inline chat playback.',
      },
    ],
  },
  {
    version: '1.0.45',
    date: '2026-12-19',
    title: 'Lucid Portal Live Content, Multi-Core Failover & Desktop Notifications',
    changes: [
      {
        kind: 'new',
        text: 'Added Lucid Portal live sync (GET /portal/manifest, /portal/asset, and live WebSocket pushes) so launch phrases, weighted/sequential ordering, avatar frames, animated banner scenes, animated display name styles, banner effects, color themes, camera backgrounds, expressions, announcements, patch notes, and recognized games reach clients instantly with a NEW badge and zero app binary update.',
      },
      {
        kind: 'new',
        text: 'Added multi-core failover routing and preferred update/traffic origin selection across desktop and Lucid Web, prioritizing the designated high-capacity update origin with automatic fallback through bridge nodes and secondary cores.',
      },
      {
        kind: 'improved',
        text: 'Switched all notifications to appear directly on the desktop even while Lucid is open and focused, removed duplicate in-app notification cards, and cleaned up the notification card design by removing the left accent bar.',
      },
      {
        kind: 'new',
        text: 'Added persistent per-server and per-user traffic accounting (surviving restarts and reboots), Windows Hello (PIN) sign-in, encrypted SSH credential storage, automatic Core upgrade notifications, and server/core renaming in Lucid Admin.',
      },
    ],
  },
  {
    version: '1.0.44',
    date: '2026-12-19',
    title: 'Launcher Hang Fix, Self-Healing Watchdog & Crash Diagnostics',
    changes: [
      {
        kind: 'fixed',
        text: 'Fixed the small launcher getting stuck indefinitely when Lucid opened with the chat pane closed (chatOpen=false), after a React ErrorBoundary crash, or when relay certificate verification hit a missing X509Certificate import.',
      },
      {
        kind: 'new',
        text: 'Added a smart 20-second startup watchdog and self-healing recovery mechanism that detects stalled loading or stalled update downloads, automatically retries routes or clears corrupted cache depending on the stuck stage, surfaces manual recovery controls (Open app, Clear cache, Sign out), and guarantees the main window always opens.',
      },
      {
        kind: 'new',
        text: 'Extended Lucid Diagnostic to persist and automatically report startup stalls, abandoned launches, renderer/GPU process crashes, unresponsive UI freezes, failed loads, and uncaught render errors — even outside voice calls.',
      },
    ],
  },
  {
    version: '1.0.43',
    date: '2026-12-19',
    title: 'Universal AMD/NVIDIA/Intel GPU Encoding & Lucid Diagnostic',
    changes: [
      {
        kind: 'new',
        text: 'Added universal hardware video encoding support across AMD, NVIDIA, and Intel GPUs on Windows (MediaFoundation + AcceleratedVideoEncoder) and Linux (VA-API + NVIDIA VA-API bridge), with parallel MediaCapabilities probing (HW H.264 → HW VP9 → HW AV1 on >=1080p → VP9 SW fallback) and live GPU detection (window.drift.gpuInfo()).',
      },
      {
        kind: 'new',
        text: 'Upgraded and renamed diagnostics to Lucid Diagnostic, expanding automated detection across outbound/inbound streams, GPU drivers, encoder latency, keyframe bursts, adaptation thrashing, recovery traps, viewer jitter/downlink loss, and high RTT/jitter — with clear 3-way root-cause attribution (App, Network / ISP, Hardware) in both Settings and Lucid Admin.',
      },
      {
        kind: 'new',
        text: 'Added a restricted read-only SSH diagnostic reader (ops/diag-fetch.cjs) and persisted multi-GPU diagnostic policies for future maintenance.',
      },
    ],
  },
  {
    version: '1.0.42',
    date: '2026-12-19',
    title: 'iPhone Screen Sharing & Background Call Continuity',
    changes: [
      {
        kind: 'fixed',
        text: 'Brought back the Share screen button in Lucid Web on iPhone and iPad, which opens the iOS broadcast sheet.',
      },
      {
        kind: 'fixed',
        text: 'Calls in the installed iPhone web app now mark themselves as calls with the WebKit Audio Session API, so voice keeps running when you switch apps.',
      },
      {
        kind: 'improved',
        text: 'When you return to Lucid Web, a microphone or camera that iOS stopped restarts automatically. A call that dropped in the background rejoins and resumes the streams you were watching.',
      },
    ],
  },
  {
    version: '1.0.41',
    date: '2026-12-19',
    title: 'Hardware GPU Screen-Share Encoding & High-Bitrate Stability',
    changes: [
      {
        kind: 'fixed',
        text: 'Enabled Windows MediaFoundation H.264 CBP hardware encoding (PlatformH264CbpEncoding) and automatic codec capability probing (VP9 fallback on >=1080p when H.264 falls back to software OpenH264) so GPUs such as AMD RX 6700 XT stream smoothly without CPU throttling.',
      },
      {
        kind: 'fixed',
        text: 'Fixed high-bitrate screen shares (1080p60 / 1440p60 up to 24+ Mbps) crashing to 0–1 FPS / 800 kbps / 540p by adding startup warmup, post-scale encoder-reset cascade protection, a 1.5 Mbps first-step soft floor, cap-aware recovery thresholds, and proactive upward bitrate probing.',
      },
      {
        kind: 'improved',
        text: 'Reduced false-positive low-bandwidth diagnostic warnings on idle desktops and raised zero-loss video queue yield threshold in Smart Voice Upload.',
      },
    ],
  },
  {
    version: '1.0.40',
    date: '2026-12-19',
    title: 'Redesigned Mobile Web Experience & Background Stream Continuity',
    changes: [
      {
        kind: 'fixed',
        text: 'Fixed Lucid Web dropping voice/video calls and screen-share streams when backgrounding the app or locking the phone (disconnectOnPageLeave: false, direct native audio playback on iOS/mobile web without suspended Web Audio mixing, foreground AudioContext/video resume, automatic WebSocket & LiveKit reconnect, MediaSession lock-screen controls, Screen Wake Lock, and Picture-in-Picture / iOS fullscreen video support).',
      },
      {
        kind: 'new',
        text: "Redesigned every section of the mobile web & iPhone PWA interface while preserving Lucid Windows's signature dark glass theme and floating dock — including single-pane Call/Chat focus with a Stage/Chat switcher, slide-over channel and member drawers, a compact 2-tier floating dock, touch long-press context menus, bottom-sheet expression/settings/server drawers, and a single-column Profile editor with live Preview toggle.",
      },
      {
        kind: 'improved',
        text: 'Removed Windows-only titlebar buttons (-, □, ×) from web mode, prevented 100dvh / keyboard viewport overrides, defaulted mobile web noise suppression to System mode, and clamped popovers within mobile viewports.',
      },
    ],
  },
  {
    version: '1.0.39',
    date: '2026-12-19',
    title: 'Lucid Web App on lucidapp.ir/app & Subpath PWA Support',
    changes: [
      {
        kind: 'new',
        text: "Added full subpath PWA support (manifest.id: './', scoped service worker routing, and subpath-safe Soundboard asset URLs) so Lucid Web installs and runs cleanly at https://lucidapp.ir/app/ alongside the main website with zero DNS changes.",
      },
      {
        kind: 'new',
        text: 'Added ops/deploy-lucid-web.sh to provision the lucid-web gateway service, automatic 10-minute GitHub release sync (lucid-web-sync.timer), SHA-256 verification with rollback, and automatic Nginx/Caddy reverse-proxy integration with isolated security headers.',
      },
      {
        kind: 'improved',
        text: 'Added Web App & iPhone (PWA) launch buttons, mobile-aware Hero CTAs, and Home Screen installation instructions to lucidapp.ir.',
      },
    ],
  },
  {
    version: '1.0.38',
    date: '2026-12-19',
    title: 'Installable iPhone & Mobile Web App (PWA)',
    changes: [
      {
        kind: 'new',
        text: 'Made Lucid Web a full installable Progressive Web App (PWA) for iPhone, iPad, Android and desktop browsers with a web manifest, dedicated opaque Apple Touch icon (180×180), maskable icons and a live-safe service worker.',
      },
      {
        kind: 'new',
        text: 'Added iPhone & mobile responsive layouts with Dynamic Island/notch/home-indicator safe areas, 100dvh viewport sizing, slide-over channel drawers, touch-friendly docks and zero iOS input auto-zoom.',
      },
      {
        kind: 'new',
        text: 'Added a built-in Install Lucid guide in Settings → About (and a dismissible mobile banner) with step-by-step Safari Share → Add to Home Screen instructions on iPhone and one-click install on supported browsers.',
      },
    ],
  },
  {
    version: '1.0.37',
    date: '2026-12-19',
    title: 'Screen-Share BWE & Encoder Stability, Refined Audience Tools & Diagnostics Polish',
    changes: [
      {
        kind: 'fixed',
        text: 'Fixed screen shares collapsing to 320×180 / 10 FPS and falling back to OpenH264 on high-RTT links: eliminated scale 1.5↔2.0 keyframe oscillation, prevented stepDown and voice-yield from raising video bitrate, stopped stacking scaleResolutionDownBy on top of WebRTC internal scaling, added RTT-aware start bitrates, and stopped mistaking 9–11 FPS static desktop capture for encoder lag.',
      },
      {
        kind: 'fixed',
        text: 'Recalibrated Smart Voice Upload for steady high-RTT links (500–700 ms with 0% loss), prevented zero-loss video BWE dips from dropping voice to 12 kbps, released video yield quickly once congestion clears, and cleared stale trigger labels on recovery.',
      },
      {
        kind: 'improved',
        text: 'Made the Audience Tools button cleanly icon-only (with its red circular highlight) and scoped Audience Tools to expanded views (Full screen or separate window), showing a one-click Full screen / Open window prompt on compact inline tiles.',
      },
      {
        kind: 'fixed',
        text: 'Fixed bottom call-bar button overlap while sharing, fixed Host Audience Tools popover clipping via a viewport-clamped portal with scroll safety, fixed Watch stream overlapping the LIVE tile tag, and raised server diagnostic payload limits (paired with Lucid Admin 1.0.6).',
      },
    ],
  },
  {
    version: '1.0.36',
    date: '2026-12-19',
    title: 'Audience Tools, Fullscreen Stream Dock & Seamless Launch Updater',
    changes: [
      {
        kind: 'new',
        text: 'Added Audience Tools for live screen shares: draw point-by-point in real time with classic and animated brushes (Neon, Sparkle, Plasma, Rainbow, Highlighter, Chalk, Pen), place Arrows, Rectangles, Circles, Lines and styled Text callouts, erase or undo, and automatically fade markings after 3 seconds by default.',
      },
      {
        kind: 'new',
        text: 'Added live author name tags beside every stroke, shape and text callout, plus live mid-stream Host controls (toggle Audience Tools, brushes, shapes, text, textures, auto-fade timer or Clear All without stopping the stream) and a capture-excluded click-through desktop overlay so hosts see drawings right on their screen.',
      },
      {
        kind: 'improved',
        text: 'Redesigned stream controls in the Lucid theme palette with a red-highlighted Audience Tools button and a top-center auto-hiding fullscreen dock with an initial top-edge cursor hint so nothing obstructs fullscreen streams.',
      },
      {
        kind: 'improved',
        text: 'Replaced legacy Windows update and setup dialogs with Lucid’s dark launch card: Lucid now checks, downloads with live percentage, animates a reset to 0%, installs silently with Lucid’s taskbar icon and relaunches automatically.',
      },
    ],
  },
  {
    version: '1.0.35',
    date: '2026-12-19',
    title: 'Diagnostics Engine, Streaming Stability & Smart Voice Upload Tuning',
    changes: [
      {
        kind: 'new',
        text: 'Added a built-in Diagnostics & Analysis Engine in Settings → About and Lucid Admin that monitors call transport (UDP/TCP), Smart Voice Upload, and outbound/inbound screen-share encoder telemetry, flags root causes automatically and uploads compact reports to the server.',
      },
      {
        kind: 'fixed',
        text: 'Fixed Smart Voice Upload being overly sensitive on normal 200–350 ms long-distance links: stopped penalizing constant baseline RTT, filtered single-packet Opus DTX loss spikes, smoothed the RTT baseline percentile, and decoupled LiveKit video-driven Poor quality from throttling healthy voice or choking active screen shares.',
      },
      {
        kind: 'fixed',
        text: 'Fixed 1080p 60 FPS screen shares stalling on startup or freezing for friends by starting at a congestion-safe bitrate (avoiding 14.4 Mbps Frame-0 keyframe bursts and SFU pauses) and ramping smoothly up to your selected ceiling as real uplink headroom is confirmed.',
      },
      {
        kind: 'improved',
        text: 'Unified screen-share bitrate/priority adaptation and voice-first yield on a single RTCRtpSender controller so voice protection never fights stream scaling or drops video below usable bitrates.',
      },
    ],
  },
  {
    version: '1.0.34',
    date: '2026-12-19',
    title: 'Lucid on the Web',
    changes: [
      {
        kind: 'new',
        text: 'Lucid now has a web version that runs the same chats, voice rooms, streams and settings in Chrome, Edge or Firefox. From this release, every Lucid update ships for Windows, Linux and the web together.',
      },
      {
        kind: 'new',
        text: 'The web version keeps you signed in, streams large attachments with progress, uses the browser picker for screen sharing and shows system notifications while its tab is in the background.',
      },
      {
        kind: 'improved',
        text: 'A pinned web gateway checks the exact Lucid and media server certificates, like the desktop app, so the browser never connects to an unverified host.',
      },
      {
        kind: 'improved',
        text: 'Settings → About shows when a newer web release is available and reloads into it with one click.',
      },
    ],
  },
  {
    version: '1.0.33',
    date: '2026-12-18',
    title: 'Custom Bottom-Right Notifications for Calls, Invites & Mentions',
    changes: [
      {
        kind: 'new',
        text: 'Added custom Lucid bottom-right notification cards — both inside Lucid and as a frameless desktop pop-up overlay when Lucid is minimized or in the background.',
      },
      {
        kind: 'new',
        text: 'Incoming call notifications feature an animated call ring and one-click Answer and Decline buttons directly on the card (even from the desktop overlay without interrupting active apps).',
      },
      {
        kind: 'new',
        text: 'Voice invitations now appear as dedicated bottom-right cards with Join voice and Decline actions, and friend requests include Accept and Decline controls.',
      },
      {
        kind: 'new',
        text: 'Added distinct @mention, reply, direct message and new channel message notifications with message previews, click-to-jump navigation, pause-on-hover timers, new audio chimes and customizable controls in Settings → Notifications.',
      },
    ],
  },
  {
    version: '1.0.32',
    date: '2026-12-18',
    title: 'Screen Sharing Reliability & Anti-1-FPS Protection',
    changes: [
      {
        kind: 'fixed',
        text: 'Fixed streams stalling or failing to load when friends click Watch stream by disabling LiveKit dynacast pause/resume and VP8 backup-codec overhead on single-layer hardware H.264 screen shares, and eliminating the stream-subscription race and redundant re-subscribe requests.',
      },
      {
        kind: 'fixed',
        text: 'Fixed 1080p 60 FPS streams collapsing to 1 FPS under upload limits: Sharp HD (Detail) and Smooth (Motion) now detect frame collapse, 0 FPS stalls, packet loss and PLI storms, switch dynamically to balanced scaling with bandwidth-aware bitrate capping, and restore full 1080p quality once the link recovers.',
      },
      {
        kind: 'improved',
        text: 'Moved adaptive screen-share protection to run continuously while streaming (even when Lucid is minimized, behind a fullscreen game, viewing chat or popped out), and enforced capture resolution and frame-rate ceilings on 1440p/4K displays.',
      },
      {
        kind: 'improved',
        text: 'Coordinated Smart Voice Upload video yield with balanced resolution scaling, added automatic playback recovery on stream resume, and added a paused-by-network indicator in stage and pop-out views.',
      },
    ],
  },
  {
    version: '1.0.31',
    date: '2026-12-18',
    title: 'Smart Voice Upload & In-App Patch Notes',
    changes: [
      {
        kind: 'new',
        text: 'Smart voice upload (enabled by default in Voice & video) monitors uplink packet loss, jitter, latency and bandwidth in real time and automatically lowers microphone bitrate down to 12 kbps when your connection weakens.',
      },
      {
        kind: 'new',
        text: 'Added delay-gradient bufferbloat detection, adaptive Opus packet framing (ptime), DTX + RED/FEC protection, anti-flap recovery damping, and voice-first QoS that yields competing camera and screen-share bandwidth during congestion.',
      },
      {
        kind: 'new',
        text: 'Added a live Smart Voice Upload indicator in voice rooms and real-time connection diagnostics in Voice & video settings.',
      },
      {
        kind: 'new',
        text: 'Added an in-app Patch notes section in Settings → About covering the latest Lucid updates.',
      },
    ],
  },
  {
    version: '1.0.30',
    date: '2026-12-15',
    title: 'CPU, GPU & RAM Optimizations',
    changes: [
      {
        kind: 'improved',
        text: 'Paused offscreen and inactive animations for role badges, chat cosmetics and the Status Line, and replaced per-frame SVG blur filters with pre-softened gradients to cut GPU usage.',
      },
      {
        kind: 'improved',
        text: 'Cached RNNoise and GTCRN WebAssembly binaries in memory and trimmed redundant background polling for game detection and network stats.',
      },
      {
        kind: 'improved',
        text: 'Automatically cleared cached screen-capture thumbnails on hide, navigation or idle timeout to reduce RAM usage.',
      },
    ],
  },
  {
    version: '1.0.29',
    date: '2026-12-15',
    title: 'Joinable Streams, Pop-Out Window & Sound Mixer',
    changes: [
      {
        kind: 'new',
        text: 'Joinable screen shares with opt-in stream watching, per-stream audio mute and independent stream volume sliders.',
      },
      {
        kind: 'new',
        text: 'Pop-out stream window so you can watch a live stream in its own resizable window.',
      },
      {
        kind: 'new',
        text: 'App & feature sound mixer in Voice & video with independent volume and mute controls for Master, Entrance sounds, Soundboard clips, Call cues and Notifications.',
      },
      {
        kind: 'new',
        text: 'Right-click context menus across chat messages, the message composer and channels.',
      },
      {
        kind: 'improved',
        text: 'Signed Linux in-app updater verification and release publishing workflow.',
      },
    ],
  },
  {
    version: '1.0.28',
    date: '2026-12-15',
    title: 'Animated Role Badges & Feature Controls',
    changes: [
      {
        kind: 'new',
        text: '20 animated role badge styles across Founder, Co-Founder, Pro, Plus and Beta-Tester roles with reduced-motion support.',
      },
      {
        kind: 'new',
        text: 'Centralized role permissions and live feature availability states across desktop and server.',
      },
    ],
  },
  {
    version: '1.0.27',
    date: '2026-12-15',
    title: 'Lucid Dock Layout, Status Line & Size Scales',
    changes: [
      {
        kind: 'new',
        text: 'Redesigned Lucid dock layout with server tabs, a floating rooms panel, side-by-side chat and voice stage, and a bottom status dock.',
      },
      {
        kind: 'new',
        text: 'Added the neon Lucid Status Line around the dock for idle, joining, connected, interrupted and error voice states.',
      },
      {
        kind: 'new',
        text: 'Added 1–10 chat text and interface size scales with live preview in Appearance and bundled Rubik for crisp Persian text.',
      },
    ],
  },
  {
    version: '1.0.26',
    date: '2026-12-15',
    title: '87 Studio Opus Sound Samples',
    changes: [
      {
        kind: 'improved',
        text: 'Replaced synthetic tones with 87 curated real studio Opus samples across 10 genres for the soundboard and entrance sounds.',
      },
    ],
  },
  {
    version: '1.0.25',
    date: '2026-12-15',
    title: 'Mic Threshold Equalizer, Entrance Sounds & Open Beta',
    changes: [
      {
        kind: 'new',
        text: 'Added an adjustable microphone threshold noise gate with a live multi-band equalizer in Voice & video settings.',
      },
      {
        kind: 'new',
        text: 'Added global and per-server entrance sounds and opened Beta registration without invite codes.',
      },
      {
        kind: 'improved',
        text: 'Reduced renderer CPU usage during active chats and voice sessions.',
      },
    ],
  },
  {
    version: '1.0.24',
    date: '2026-12-15',
    title: 'Background Voice & Network Stability on Windows',
    changes: [
      {
        kind: 'fixed',
        text: 'Kept voice calls, WebRTC keepalives and chat sockets alive when Lucid is minimized, in the tray or behind fullscreen games on Windows 11.',
      },
      {
        kind: 'improved',
        text: 'Added an OS power-save blocker during active calls while keeping hidden window animations paused.',
      },
    ],
  },
  {
    version: '1.0.23',
    date: '2026-12-15',
    title: 'Echo Cancellation Fix & Reliability Hardening',
    changes: [
      {
        kind: 'fixed',
        text: 'Enabled ChromeWideEchoCancellation and automatic microphone re-acquisition when echo cancellation drops across device switches.',
      },
      {
        kind: 'improved',
        text: 'Hardened client, server, DeepFilterNet worker and updater error recovery.',
      },
    ],
  },
  {
    version: '1.0.22',
    date: '2026-12-14',
    title: 'Seamless Connection Failover & Signed Linux Updates',
    changes: [
      {
        kind: 'improved',
        text: 'Preserved live chat and LiveKit sessions across connection changes with immediate dial failover.',
      },
      {
        kind: 'new',
        text: 'Added signed in-app updates for Linux x64 AppImage and Debian packages.',
      },
    ],
  },
]
