import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Api } from '../shared/ipc';

const on = <T>(channel: string, cb: (v: T) => void) => { ipcRenderer.on(channel, (_e, v: T) => cb(v)); };

const api: Api = {
  engineInfo: () => ipcRenderer.invoke('engine:info'),
  listDevices: () => ipcRenderer.invoke('engine:devices'),
  selectDevice: (sel) => ipcRenderer.invoke('engine:select', sel),
  benchmark: (d, t) => ipcRenderer.invoke('engine:bench', d, t),
  pickModel: () => ipcRenderer.invoke('model:pick'),
  loadVoice: (path) => ipcRenderer.invoke('voice:load', path),
  unloadVoice: () => ipcRenderer.invoke('voice:unload'),
  configure: (cfg) => ipcRenderer.invoke('engine:configure', cfg),
  reset: () => ipcRenderer.invoke('engine:reset'),
  modelsStatus: () => ipcRenderer.invoke('models:status'),
  downloadModels: () => ipcRenderer.invoke('models:download'),
  cancelDownload: () => ipcRenderer.invoke('models:cancel'),
  pathFor: (file) => webUtils.getPathForFile(file),
  pushAudio: (block) => ipcRenderer.send('audio:push', block),
  onAudio: (cb) => on('audio:out', cb),
  onStats: (cb) => on('engine:stats', cb),
  onNotice: (cb) => on('engine:notice', cb),
  onModelProgress: (cb) => on('models:progress', cb),
  onToggle: (cb) => on('hotkey:toggle', () => cb()),
};
contextBridge.exposeInMainWorld('vc', api);
