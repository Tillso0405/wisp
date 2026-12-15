import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('wisp', {
  get: () => ipcRenderer.invoke('settings:get'),
  set: (patch: unknown) => ipcRenderer.invoke('settings:set', patch),
  reset: () => ipcRenderer.invoke('settings:reset'),
});
