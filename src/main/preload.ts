import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Api } from '../shared/ipc';

const on = <T>(channel: string, cb: (v: T) => void) => { ipcRenderer.on(channel, (_e, v: T) => cb(v)); };

const api: Api = {
  engineInfo: () => ipcRenderer.invoke('engine:info'),
  listDevices: () => ipcRenderer.invoke('engine:devices'),
  selectDevice: (sel) => ipcRenderer.invoke('engine:select', sel),
  benchmark: (d, t) => ipcRenderer.invoke('engine:bench', d, t),
  loadVoice: (req) => ipcRenderer.invoke('voice:load', req),
  unloadVoice: () => ipcRenderer.invoke('voice:unload'),
  configure: (cfg) => ipcRenderer.invoke('engine:configure', cfg),
  reset: () => ipcRenderer.invoke('engine:reset'),
  modelsStatus: () => ipcRenderer.invoke('models:status'),
  downloadModels: (ids) => ipcRenderer.invoke('models:download', ids),
  cancelDownload: () => ipcRenderer.invoke('models:cancel'),
  voicesList: () => ipcRenderer.invoke('voices:list'),
  voicesPick: () => ipcRenderer.invoke('voices:pick'),
  voicesImport: (paths) => ipcRenderer.invoke('voices:import', paths),
  voicesUpdate: (id, patch) => ipcRenderer.invoke('voices:update', id, patch),
  voicesRemove: (id) => ipcRenderer.invoke('voices:remove', id),
  voicesAttachIndex: (id) => ipcRenderer.invoke('voices:attachIndex', id),
  openLink: (id) => ipcRenderer.invoke('app:open', id),
  pathFor: (file) => webUtils.getPathForFile(file),
  pushAudio: (block) => ipcRenderer.send('audio:push', block),
  onAudio: (cb) => on('audio:out', cb),
  onStats: (cb) => on('engine:stats', cb),
  onNotice: (cb) => on('engine:notice', cb),
  onModelProgress: (cb) => on('models:progress', cb),
  onToggle: (cb) => on('hotkey:toggle', () => cb()),
};
contextBridge.exposeInMainWorld('vc', api);
