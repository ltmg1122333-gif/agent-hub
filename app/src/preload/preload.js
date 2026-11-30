'use strict'
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('hub', {
  init: () => ipcRenderer.invoke('hub:init'),
  saveConfig: (cfg) => ipcRenderer.invoke('hub:saveConfig', cfg),
  testProvider: (p) => ipcRenderer.invoke('hub:testProvider', p),

  send: (payload) => ipcRenderer.invoke('hub:send', payload),
  interrupt: (payload) => ipcRenderer.invoke('hub:interrupt', payload),
  resolve: (payload) => ipcRenderer.invoke('hub:resolve', payload),
  answer: (payload) => ipcRenderer.invoke('hub:answer', payload),
  confirm: (payload) => ipcRenderer.invoke('hub:confirm', payload),
  toggleComputer: (on) => ipcRenderer.invoke('hub:toggleComputer', on),
  stop: (payload) => ipcRenderer.invoke('hub:stop', payload),
  reset: () => ipcRenderer.invoke('hub:reset'),
  switchWs: (payload) => ipcRenderer.invoke('hub:switchWs', payload),
  createWs: (payload) => ipcRenderer.invoke('hub:createWs', payload),
  removeWs: (payload) => ipcRenderer.invoke('hub:removeWs', payload),

  snapshot: (payload) => ipcRenderer.invoke('hub:snapshot', payload),
  snapList: () => ipcRenderer.invoke('hub:snapList'),
  snapCommit: (payload) => ipcRenderer.invoke('hub:snapCommit', payload),
  snapRestore: (payload) => ipcRenderer.invoke('hub:snapRestore', payload),
  restore: (payload) => ipcRenderer.invoke('hub:restore', payload),

  theme: (t) => ipcRenderer.invoke('hub:theme', t),
  readImage: (payload) => ipcRenderer.invoke('hub:readImage', payload),
  pickFolder: () => ipcRenderer.invoke('hub:pickFolder'),
  openFolder: (p) => ipcRenderer.invoke('hub:openFolder', p),

  onEvent: (cb) => {
    const handler = (_e, data) => cb(data)
    ipcRenderer.on('hub:event', handler)
    return () => ipcRenderer.removeListener('hub:event', handler)
  }
})