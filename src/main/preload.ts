import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Api } from '../shared/ipc';

const api: Api = {
  engineInfo: () => ipcRenderer.invoke('engine:info'),
  listDevices: () => ipcRenderer.invoke('engine:devices'),
  selectDevice: (sel) => ipcRenderer.invoke('engine:select', sel),
  benchmark: (d, t) => ipcRenderer.invoke('engine:bench', d, t),
  pickModel: () => ipcRenderer.invoke('model:pick'),
  loadModel: (path) => ipcRenderer.invoke('model:load', path),
  configure: (cfg) => ipcRenderer.invoke('engine:configure', cfg),
  pathFor: (file) => webUtils.getPathForFile(file),
  process: (block) => ipcRenderer.invoke('audio:process', block),
  onToggle: (cb) => { ipcRenderer.on('hotkey:toggle', () => cb()); },
};
contextBridge.exposeInMainWorld('vc', api);
