import { contextBridge, ipcRenderer } from 'electron';
import type { UiCommand, UiState } from '../shared';

contextBridge.exposeInMainWorld('api', {
  send: (cmd: UiCommand) => ipcRenderer.send('cmd', cmd),
  ready: () => ipcRenderer.send('chrome-ready'),
  onState: (cb: (s: UiState) => void) => ipcRenderer.on('state', (_e, s: UiState) => cb(s)),
  suggest: (q: string) => ipcRenderer.invoke('suggest', q),
  onFindResult: (cb: (active: number, total: number) => void) => ipcRenderer.on('find-result', (_e, a: number, t: number) => cb(a, t)),
  onFindOpen: (cb: () => void) => ipcRenderer.on('find-open', () => cb()),
  onTheme: (cb: (css: string) => void) => ipcRenderer.on('theme', (_e, css: string) => cb(css)),
  onFocusUrl: (cb: () => void) => ipcRenderer.on('focus-url', () => cb()),
});
