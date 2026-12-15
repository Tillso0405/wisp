import { contextBridge, ipcRenderer } from 'electron';

// Nur für interne Seiten (Einstellungen, Bibliothek). Der Main-Prozess prüft zusätzlich die Absender-URL.
const inv = (ch: string, ...a: unknown[]) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('wisp', {
  get: () => inv('settings:get'),
  set: (patch: unknown) => inv('settings:set', patch),
  reset: () => inv('settings:reset'),
  proxyAuthState: () => inv('proxy:auth-state'),
  proxyAuthSet: (user: string, pass: string) => inv('proxy:auth-set', user, pass),
  vpnInfo: () => inv('vpn:info'),
  vpnChoose: () => inv('vpn:choose'),
  vpnClear: () => inv('vpn:clear'),
  openSettings: () => inv('ui:open-settings'),
  checkUpdate: () => inv('update:check'),
  importSources: () => inv('import:sources'),
  importRun: (id: string) => inv('import:run', id),
  importFile: () => inv('import:file'),
  defaultStatus: () => inv('default:status'),
  defaultSet: () => inv('default:set'),
  defaultRemove: () => inv('default:remove'),
  welcomeDone: () => inv('welcome:done'),
  clearPermissions: () => inv('perms:clear'),
  perms: () => inv('perms:list'),
  history: (q: string) => inv('lib:history', q),
  removeHistory: (url: string) => inv('lib:history-remove', url),
  clearHistory: () => inv('lib:history-clear'),
  bookmarks: (q: string) => inv('lib:bookmarks', q),
  removeBookmark: (url: string) => inv('lib:bookmark-remove', url),
  downloads: () => inv('lib:downloads'),
  cancelDownload: (id: number) => inv('lib:download-cancel', id),
  openDownload: (id: number) => inv('lib:download-open', id),
  showDownload: (id: number) => inv('lib:download-show', id),
  clearDownloads: () => inv('lib:downloads-clear'),
});
