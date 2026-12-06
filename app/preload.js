const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('shoppc', {
  info: () => ipcRenderer.invoke('info'),
  setSetting: (k, v) => ipcRenderer.invoke('set-setting', k, v),
  restart: () => ipcRenderer.invoke('restart'),
  openData: () => ipcRenderer.invoke('open-data'),
  openLogs: () => ipcRenderer.invoke('open-logs'),
  copy: (t) => ipcRenderer.invoke('copy', t),
  about: () => ipcRenderer.invoke('about'),
  onRestarted: (cb) => ipcRenderer.on('services-restarted', () => cb()),
  onShortcut: (cb) => ipcRenderer.on('shortcut', (e, cmd) => cb(cmd)),
  onSettings: (cb) => ipcRenderer.on('settings', (e, v) => cb(v)),
  onToast: (cb) => ipcRenderer.on('toast', (e, t) => cb(t))
});
