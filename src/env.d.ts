type TenorItem = {
  id: string
  title: string
  previewUrl: string
  previewSize: number
  // What a click sends: a silent MP4, or a GIF for a transparent sticker.
  mediaUrl: string
  link: string
  width: number
  height: number
}
type TenorResults = {
  items: TenorItem[]
  tags: string[]
}
type TenorMedia = {
  bytes: Uint8Array<ArrayBuffer>
  mime: string
}
type SpotifyItem = {
  id: string
  kind: 'track' | 'episode'
  title: string
  artist: string
  album: string
  cover: string
  duration: number
}
type SpotifyStatus = { state: 'off' | 'connecting' | 'connected'; name: string; problem: string }
// `at` is this PC's clock at the moment of `position`. `private` is a private session in Spotify.
type SpotifyPlayer = {
  track: SpotifyItem | null
  playing: boolean
  position: number
  private: boolean
  at: number
}
type SpotifyAnswer<T = void> = Promise<{ value: T; error?: undefined } | { error: string; code?: string }>
type SpotifyBridge = {
  open(user: number, clientId: string): SpotifyAnswer<SpotifyStatus>
  connect(): SpotifyAnswer<SpotifyStatus>
  /** Opens Spotify's page for a new app and waits for a copied Client ID. Again: without the page. */
  find(again?: boolean): SpotifyAnswer<{ id: string; problem: string }>
  findStop(): SpotifyAnswer
  cancel(): SpotifyAnswer
  disconnect(): SpotifyAnswer
  watch(mode: 'off' | 'presence' | 'live'): SpotifyAnswer
  play(item?: { kind: 'track' | 'episode'; id: string; position: number }): SpotifyAnswer
  pause(): SpotifyAnswer
  seek(position: number): SpotifyAnswer
  next(): SpotifyAnswer
  previous(): SpotifyAnswer
  cover(url: string): SpotifyAnswer<{ bytes: Uint8Array<ArrayBuffer>; mime: string }>
  onStatus(cb: (status: SpotifyStatus) => void): () => void
  onPlayer(cb: (player: SpotifyPlayer | null) => void): () => void
}
type LucidRoute = { via?: string; ms?: number; reachable: boolean }
type VoiceRelay = { host: string; port: number; username: string; credential: string }
type AppSettings = { closeToTray: boolean; openAtLogin: boolean; startHidden: boolean }
type GpuInfo = {
  vendor: string
  model?: string
  driver?: string
  videoEncode?: string
  videoDecode?: string
  compositor?: string
  deviceCount?: number
}
type DesktopNotificationPayload = {
  id: string
  kind: 'call' | 'invite' | 'mention' | 'message' | 'friend'
  title: string
  subtitle?: string
  body?: string
  badge?: string
  avatarText?: string
  avatarColor?: string
  avatarImage?: string
  userId?: number
  channelId?: number
  serverId?: number
  messageId?: number
  persistent?: boolean
  durationMs?: number
  acceptLabel?: string
  declineLabel?: string
  forceDesktop?: boolean
  createdAt?: number
}
type DesktopNotificationAction = {
  id: string
  kind: 'call' | 'invite' | 'mention' | 'message' | 'friend'
  action: 'open' | 'answer' | 'decline' | 'join' | 'accept' | 'dismiss'
  channelId?: number
  serverId?: number
  userId?: number
  messageId?: number
}
type LaunchUpdateStatus = {
  stage: 'idle' | 'checking' | 'downloading' | 'resetting' | 'installing' | 'error'
  version?: string
  percent?: number
  message?: string
}
type LaunchHealthStatus = {
  state: 'ok' | 'slow' | 'recovering'
  stage?: string
  elapsedMs?: number
  message?: string
  action?: string
  suggestResetSession?: boolean
  suggestClearCache?: boolean
}
type LaunchRecoveryAction = 'retry' | 'clear-cache' | 'reset-session' | 'open'
type StartupIncident = {
  id?: string
  kind: string
  stage?: string
  elapsedMs?: number
  reason?: string
  action?: string
  message?: string
  routeReachable?: boolean
  consecutiveFailures?: number
  version?: string
  at?: number
}
type StreamOverlaySyncPayload = {
  items: unknown[]
  now?: number
}
type StreamOverlayAnnotateOptions = {
  enabled: boolean
  displayId?: string
  hostId?: string
  selfName?: string
  tool?: string
  color?: string
  width?: number
  textStyle?: string
  textSize?: string
  fadeSeconds?: number
  canUndo?: boolean
}
type StreamOverlayControlAction =
  | { type: 'close' }
  | { type: 'undo' }
  | { type: 'clear' }
  | { type: 'state'; tool?: string; color?: string; width?: number; textStyle?: string; textSize?: string }
interface ImportMetaEnv {
  // package.json version, defined in vite.config.mjs.
  readonly LUCID_VERSION: string
}
interface Window {
  drift: {
    platform?: string
    signalReady?(): void
    launchStage?(stage: string): void
    waitForScreen?(): Promise<void>
    expand?(): Promise<void>
    recover?(action: LaunchRecoveryAction): Promise<void>
    onUpdateStatus?(cb: (status: LaunchUpdateStatus) => void): () => void
    onHealthStatus?(cb: (status: LaunchHealthStatus) => void): () => void
    startupIncidents?(): Promise<StartupIncident[]>
    reportIncident?(incident: StartupIncident): void
    onIncident?(cb: (incident: StartupIncident) => void): () => void
    onLaunchRetry?(cb: () => void): () => void
    recoverLaunch?(action: Exclude<LaunchRecoveryAction, 'open'>): Promise<void>
    zoom?(factor: number): void
    spotify?: SpotifyBridge
    tenorSearch?(query: string): Promise<TenorResults>
    tenorMedia?(url: string): Promise<TenorMedia>
    sources(): Promise<{ id: string; name: string; thumbnail: string; displayId?: string }[]>
    select(id: string, audio: boolean): Promise<void>
    save(name: string, base64: string): Promise<boolean>
    download(id: number, name: string, token: string, key?: string): Promise<void>
    // The secret of an account, encrypted for this user of the PC. `load` with `wait` outlasts a locked
    // keyring. `save` answers false when this PC cannot keep it.
    encryptionKey?: {
      load(userId: number, wait?: boolean): Promise<{ secret: string; locked: boolean }>
      save(userId: number, secret: string): Promise<boolean>
      export(secret: string, username: string): Promise<boolean>
      /** Slow on purpose. `proof` is for the server, `wrap` never leaves this PC. */
      derive(username: string, password: string): Promise<{ proof: string; wrap: string }>
    }
    transferProgress(cb: (id: number, percent: number) => void): () => void
    open(url: string): Promise<void>
    mediaUrl?(host: string): Promise<string>
    route?(retry?: boolean): Promise<LucidRoute>
    onRoute?(cb: (value: LucidRoute) => void): () => void
    probeNodes?(): Promise<Record<string, number>>
    // `locked` means the desktop keyring still holds the saved session. savedSession() waits for it.
    init(): Promise<{ version: string; token: string; invite: string; locked?: boolean }>
    savedSession?(): Promise<string>
    // The code of a sign-in link from the website, once, or ''. onSignInLink tells that a new one came.
    signInCode?(): Promise<string>
    onSignInLink?(cb: () => void): () => void
    gpuInfo?(): Promise<GpuInfo | null>
    session(token: string): Promise<void>
    copy(text: string): Promise<void>
    paste?(): Promise<string>
    check(): Promise<{ version: string; size: number } | null>
    icon(
      png: string,
      icons: { frames: string[]; muted: string; idle: string; menu: Record<string, string> },
    ): Promise<void>
    upgrade(): Promise<void>
    progress(cb: (percent: number) => void): () => void
    chrome(action: string): void
    popoutChrome?(action: string): void
    chooseGame(): Promise<string | null>
    trackGames(custom: Record<string, string> | null): void
    onGame(cb: (name: string | null) => void): () => void
    trayState(state: {
      online?: boolean
      connected?: boolean
      manualMute?: boolean
      serverName?: string
      signedIn: boolean
      inCall: boolean
      speaking: boolean
      muted: boolean
      deafened: boolean
      sharing: boolean
      channelName: string
    }): void
    onTrayAction(
      cb: (action: 'mute' | 'deafen' | 'leave' | 'stop-share' | 'show-call' | 'settings') => void,
    ): () => void
    notify(payload: string | DesktopNotificationPayload, body?: string): void
    dismissNotification?(id?: string): void
    onNotificationAction?(cb: (event: DesktopNotificationAction) => void): () => void
    appSettings(): Promise<AppSettings>
    setAppSettings(changes: Partial<AppSettings>): Promise<AppSettings>
    streamOverlay?: {
      start(opts: { displayId?: string; enabled: boolean }): void
      setAnnotate?(opts: StreamOverlayAnnotateOptions): void
      sync(payload: StreamOverlaySyncPayload): void
      stop(): void
      onPacket?(cb: (packet: unknown) => void): () => void
      onControl?(cb: (action: StreamOverlayControlAction) => void): () => void
    }
  }
}
