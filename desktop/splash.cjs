const { contextBridge, ipcRenderer: ipc } = require('electron')
contextBridge.exposeInMainWorld('drift', {
  waitForScreen: () => ipc.invoke('intro-ready'),
  expand: () => ipc.invoke('intro-expand'),
  chrome: (action) => ipc.invoke('intro-control', action),
  card: (name) => ipc.invoke('intro-card', name),
  openSupport: () => ipc.invoke('intro-support'),
  recover: (action) => ipc.invoke('intro-recover', action),
  onUpdateStatus: (cb) => {
    const f = (_, s) => cb(s)
    ipc.on('intro-update', f)
    return () => ipc.off('intro-update', f)
  },
  onHealthStatus: (cb) => {
    const f = (_, s) => cb(s)
    ipc.on('intro-health', f)
    return () => ipc.off('intro-health', f)
  },
})
