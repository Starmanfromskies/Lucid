const { contextBridge, ipcRenderer: ipc, webFrame } = require('electron')
ipc.on('window-motion', (_, hidden, inactive) => {
  document.documentElement?.toggleAttribute('data-art-paused', hidden)
  document.documentElement?.toggleAttribute('data-inactive', inactive)
})
const invoke =
  (name) =>
  (...args) =>
    ipc.invoke(name, ...args)
contextBridge.exposeInMainWorld('drift', {
  platform: process.platform,
  signalReady: process.argv.includes('--lucid-main') ? () => ipc.send('launch-ready') : undefined,
  launchStage: (stage) => ipc.send('launch-stage', stage),
  startupIncidents: invoke('startup-incidents'),
  reportIncident: (incident) => ipc.send('report-incident', incident),
  recoverLaunch: invoke('launch-recover'),
  onIncident: (cb) => {
    const listener = (_, incident) => cb(incident)
    ipc.on('diag-incident', listener)
    return () => ipc.off('diag-incident', listener)
  },
  onLaunchRetry: (cb) => {
    const listener = () => cb()
    ipc.on('launch-retry', listener)
    return () => ipc.off('launch-retry', listener)
  },
  ...Object.fromEntries(
    [
      'init',
      'savedSession',
      'signInCode',
      'gpuInfo',
      'probeNodes',
      'route',
      'mediaUrl',
      'session',
      'copy',
      'paste',
      'sources',
      'select',
      'open',
      'save',
      'check',
      'upgrade',
      'appSettings',
      'setAppSettings',
    ].map((name) => [name, invoke(name)]),
  ),
  chrome: (action) => ipc.send('chrome', action),
  popoutChrome: (action) => ipc.send('popout-chrome', action),
  // Interface scale from Settings > Appearance, between 0.8 and 1.4.
  zoom: (factor) => webFrame.setZoomFactor(Math.min(Math.max(Number(factor) || 1, 0.5), 2)),
  tenorSearch: (query) => ipc.invoke('tenor:search', query),
  tenorMedia: (url) => ipc.invoke('tenor:media', url),
  spotify: {
    ...Object.fromEntries(
      [
        'open',
        'connect',
        'find',
        'findStop',
        'cancel',
        'disconnect',
        'watch',
        'play',
        'pause',
        'seek',
        'next',
        'previous',
        'cover',
      ].map((name) => [name, invoke('spotify:' + name)]),
    ),
    onStatus: (cb) => {
      const listener = (_, status) => cb(status)
      ipc.on('spotify:status', listener)
      return () => ipc.off('spotify:status', listener)
    },
    onPlayer: (cb) => {
      const listener = (_, player) => cb(player)
      ipc.on('spotify:player', listener)
      return () => ipc.off('spotify:player', listener)
    },
  },
  download: invoke('download'),
  encryptionKey: {
    load: invoke('encryption-key:load'),
    save: invoke('encryption-key:save'),
    derive: invoke('encryption-key:derive'),
    export: invoke('encryption-key:export'),
  },
  icon: invoke('icon'),
  transferProgress: (cb) => {
    const listener = (_, id, n) => cb(id, n)
    ipc.on('transfer-progress', listener)
    return () => ipc.off('transfer-progress', listener)
  },
  onSignInLink: (cb) => {
    const listener = () => cb()
    ipc.on('sign-in-link', listener)
    return () => ipc.off('sign-in-link', listener)
  },
  chooseGame: invoke('chooseGame'),
  trackGames: (custom) => ipc.send('game-watch', custom),
  onRoute: (cb) => {
    const listener = (_, value) => cb(value)
    ipc.on('route-change', listener)
    return () => ipc.off('route-change', listener)
  },
  onGame: (cb) => {
    const handler = (_, name) => cb(name)
    ipc.on('game-title', handler)
    return () => ipc.off('game-title', handler)
  },
  trayState: (state) => ipc.send('tray-state', state),
  onTrayAction: (cb) => {
    const listener = (_, action) => cb(action)
    ipc.on('tray-action', listener)
    return () => ipc.off('tray-action', listener)
  },
  notify: (payload, body) => ipc.send('notify', payload, body),
  dismissNotification: (id) => ipc.send('notify-dismiss', id),
  onNotificationAction: (cb) => {
    const listener = (_, event) => cb(event)
    ipc.on('notify-action', listener)
    return () => ipc.off('notify-action', listener)
  },
  progress: (cb) => {
    const f = (_, n) => cb(n)
    ipc.on('progress', f)
    return () => ipc.off('progress', f)
  },
  streamOverlay: {
    start: (opts) => ipc.send('stream-overlay:start', opts),
    setAnnotate: (opts) => ipc.send('stream-overlay:annotate', opts),
    sync: (payload) => ipc.send('stream-overlay:sync', payload),
    stop: () => ipc.send('stream-overlay:stop'),
    onPacket: (cb) => {
      const listener = (_, packet) => cb(packet)
      ipc.on('stream-overlay:packet', listener)
      return () => ipc.off('stream-overlay:packet', listener)
    },
    onControl: (cb) => {
      const listener = (_, action) => cb(action)
      ipc.on('stream-overlay:control', listener)
      return () => ipc.off('stream-overlay:control', listener)
    },
  },
})
