import { app, BaseWindow, Menu, WebContents, WebContentsView, ipcMain, nativeTheme, session, shell } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { AdBlock } from './adblock';
import { BASE_CHROME_H, FIND_BAR_H, Host } from './host';
import { Bookmark, Bookmarks, History, HistoryEntry, suggest } from './data';
import { Downloads } from './downloads';
import { attachContextMenu } from './menus';
import { Decisions, Permissions } from './permissions';
import { JsonStore } from './store';
import { UpdateInfo, checkForUpdate } from './updater';
import { DEFAULTS, SEARCH_PRESETS, Settings, loadSettings, sanitize, saveSettings } from './settings';
import { THEMES, themeCss } from './theme';
import { AI_PARTITION, Sidebar } from './sidebar';
import { TabManager, NEWTAB_URL, SETTINGS_URL, LIBRARY_URL, isInternal } from './tabs';
import type { UiCommand, UiState } from '../shared';

// ---- RAM-sparende Chromium-Flags (müssen vor app.ready gesetzt werden) ----
const sw = app.commandLine.appendSwitch.bind(app.commandLine);
if (process.env.WISP_NO_SANDBOX) sw('no-sandbox'); // nur für CI/Tests ohne SUID-Sandbox
sw('js-flags', '--max-old-space-size=512');
sw('disable-background-networking');
sw('disable-sync');
sw('disable-translate');
sw('metrics-recording-only');
sw('disable-default-apps');
sw('no-pings');
sw('disable-component-update');
sw('process-per-site');
sw('enable-gpu-rasterization');
sw('enable-zero-copy');
sw('ignore-gpu-blocklist');
sw('disable-features', 'Translate,MediaRouter,OptimizationHints,InterestFeedContentSuggestions,CalculateNativeWinOcclusion');
sw('enable-features', 'CanvasOopRasterization');

// Aktueller Standard-Chrome-User-Agent (ohne "Electron"-Token) für alle Sessions, v. a. Google-Login & Cloudflare
const OS_UA = process.platform === 'win32' ? 'Windows NT 10.0; Win64; x64' : process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7' : 'X11; Linux x86_64';
const CHROME_UA = `Mozilla/5.0 (${OS_UA}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`;
app.userAgentFallback = CHROME_UA;

nativeTheme.themeSource = 'dark';

// Eigener Name & Datenordner (einmalige Übernahme der Einstellungen aus der Vorversion)
const OLD_DIR = path.join(app.getPath('appData'), 'ai-browser');
app.setName('Wisp');
// WISP_PROFILE: isolierter Datenordner (Tests/Smoke-Runs), schützt das echte Profil
app.setPath('userData', process.env.WISP_PROFILE || path.join(app.getPath('appData'), 'Wisp'));
try {
  const dst = path.join(app.getPath('userData'), 'settings.json');
  const src = path.join(OLD_DIR, 'settings.json');
  if (!fs.existsSync(dst) && fs.existsSync(src)) {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.copyFileSync(src, dst);
  }
} catch {
  /* Migration optional */
}

if (process.env.WISP_DOWNLOADS) app.setPath('downloads', process.env.WISP_DOWNLOADS); // Tests

if (!app.requestSingleInstanceLock()) app.quit();

let win: BaseWindow;
let chrome: WebContentsView;
let tabs: TabManager;
let sidebar: Sidebar;
let adblock: AdBlock;
let settings: Settings;
let history: History;
let bookmarks: Bookmarks;
let downloads: Downloads;
let permissions: Permissions;
let sessionStore: JsonStore<{ tabs: { url: string; title: string }[]; active: number }>;
let stores: JsonStore<unknown>[] = [];
let update: UpdateInfo | null = null;
let memoryMB = 0;
let stateTimer: NodeJS.Timeout | null = null;
let chromeReady = false;
let findOpen = false;
let fullscreen = false;
let overlayH = 0; // temporäre Zusatzhöhe der Oberfläche (Adressvorschläge)

const host: Host = {
  get win() {
    return win;
  },
  get settings() {
    return settings;
  },
  get chromeH() {
    return fullscreen ? 0 : BASE_CHROME_H + (findOpen ? FIND_BAR_H : 0);
  },
  get fullscreen() {
    return fullscreen;
  },
  changed: scheduleState,
  layout,
  attachKeys,
  visited: (url, title) => history.add(url, title),
  setFullscreen,
  toggleBookmark,
  foundInPage: (active, total) => {
    if (!chrome.webContents.isDestroyed()) chrome.webContents.send('find-result', active, total);
  },
};

function layout(): void {
  if (!win) return;
  const { width, height } = win.getContentBounds();
  chrome.setVisible(!fullscreen);
  chrome.setBounds({ x: 0, y: 0, width, height: host.chromeH + overlayH });
  if (overlayH > 0) win.contentView.addChildView(chrome); // nach oben holen, damit Vorschläge über der Seite liegen
  tabs.layoutActive(width, height, sidebar.width, settings.sidebarSide);
  sidebar.layout(width, height);
}

function setFullscreen(on: boolean): void {
  if (fullscreen === on) return;
  fullscreen = on;
  win.setFullScreen(on);
  layout();
}

function toggleBookmark(url: string, title: string): void {
  bookmarks.toggle(url, title);
  scheduleState();
}

function friendlyUrl(u: string): string {
  const base = u.split('#')[0];
  if (base === SETTINGS_URL) return 'wisp://settings';
  if (base === LIBRARY_URL) return 'wisp://' + (u.split('#')[1] || 'library');
  return u;
}

/** wisp://settings, wisp://library, wisp://history, wisp://bookmarks, wisp://downloads */
function openWispUrl(input: string): boolean {
  const m = /^wisp:\/\/(settings|library|bookmarks|history|downloads)\/?$/i.exec(input.trim());
  if (!m) return false;
  const page = m[1].toLowerCase();
  if (page === 'settings') openSettingsTab();
  else openLibrary(page === 'library' ? 'bookmarks' : (page as 'bookmarks' | 'history' | 'downloads'));
  return true;
}

function buildState(): UiState {
  const a = tabs.active;
  const wc = a?.view?.webContents;
  const alive = wc && !wc.isDestroyed();
  const isNewTab = !a || a.url === NEWTAB_URL;
  return {
    tabs: tabs.info().map((t) => (t.url === NEWTAB_URL ? { ...t, url: '' } : t)),
    activeId: tabs.activeId,
    url: isNewTab ? '' : friendlyUrl(a!.url),
    canGoBack: !!alive && wc.navigationHistory.canGoBack(),
    canGoForward: !!alive && wc.navigationHistory.canGoForward(),
    loading: !!a?.loading,
    adblock: { enabled: adblock.enabled, ready: adblock.ready, blocked: tabs.blockedActive(), blockedTotal: adblock.total },
    sidebar: { open: sidebar.open, active: sidebar.active, sites: settings.aiSites.map((x) => ({ id: x.id, name: x.name })), loaded: sidebar.loaded() },
    memoryMB,
    showMemory: settings.showMemory,
    bookmarked: !!a && bookmarks.has(a.url),
    findOpen,
    downloads: { active: downloads.active, total: downloads.list.length },
    update,
  };
}

function scheduleState(): void {
  if (stateTimer || !chromeReady) return;
  stateTimer = setTimeout(() => {
    stateTimer = null;
    if (!chrome.webContents.isDestroyed()) chrome.webContents.send('state', buildState());
    sessionStore.data = tabs.snapshot();
    sessionStore.save(1500);
  }, 60);
}

// ---- Tastenkürzel (an alle WebContents gehängt, damit sie überall greifen) ----
function attachKeys(wc: WebContents): void {
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta;
    const k = input.key.toLowerCase();
    let handled = true;
    if (ctrl && !input.shift && !input.alt && k === 't') tabs.open();
    else if (ctrl && input.shift && k === 't') tabs.reopenClosed();
    else if (ctrl && !input.shift && k === 'w') tabs.close(tabs.activeId);
    else if (ctrl && !input.shift && k === 'l') focusUrl();
    else if (!ctrl && k === 'f6') focusUrl();
    else if (ctrl && !input.shift && k === 'f') openFind();
    else if (ctrl && !input.shift && k === 'd') {
      const a = tabs.active;
      if (a) toggleBookmark(a.url, a.title);
    } else if (ctrl && !input.shift && k === 'h') openLibrary('history');
    else if (ctrl && !input.shift && k === 'j') openLibrary('downloads');
    else if (ctrl && input.shift && k === 'o') openLibrary('bookmarks');
    else if (k === 'f11') win.setFullScreen(!win.isFullScreen());
    else if (ctrl && !input.shift && k === 'r') tabs.active?.view?.webContents.reload();
    else if ((ctrl && input.shift && k === 'r') || (ctrl && k === 'f5')) tabs.active?.view?.webContents.reloadIgnoringCache();
    else if (!ctrl && !input.alt && k === 'f5') tabs.active?.view?.webContents.reload();
    else if (ctrl && k === 'tab') tabs.cycle(input.shift ? -1 : 1);
    else if (ctrl && k === 'pagedown') tabs.cycle(1);
    else if (ctrl && k === 'pageup') tabs.cycle(-1);
    else if (ctrl && !input.shift && /^[1-9]$/.test(k)) tabs.switchIndex(Number(k));
    else if (input.alt && k === 'arrowleft') tabs.active?.view?.webContents.navigationHistory.goBack();
    else if (input.alt && k === 'arrowright') tabs.active?.view?.webContents.navigationHistory.goForward();
    else if (ctrl && !input.shift && k === 'b') sidebar.toggle();
    else if (ctrl && input.shift && k === 'a') toggleAdblock();
    else if (ctrl && input.shift && k === 'c' && settings.aiSites[0]) sidebar.show(settings.aiSites[0].id);
    else if (ctrl && input.shift && k === 'g' && settings.aiSites[1]) sidebar.show(settings.aiSites[1].id);
    else if (ctrl && !input.shift && k === ',') openSettingsTab();
    else if (ctrl && input.shift && k === 's') sidebar.sleep();
    else if (k === 'f12') tabs.active?.view?.webContents.toggleDevTools();
    else if (ctrl && (k === '+' || k === '=')) zoom(wc, 0.5);
    else if (ctrl && k === '-') zoom(wc, -0.5);
    else if (ctrl && k === '0') wc.setZoomLevel(0);
    else handled = false;
    if (handled) event.preventDefault();
  });
}

function toggleAdblock(): void {
  adblock.setEnabled(!adblock.enabled);
  settings.adblock = adblock.enabled;
  saveSettings(settings);
}

function zoom(wc: WebContents, delta: number): void {
  const target = wc === chrome.webContents ? (tabs.active?.view?.webContents ?? wc) : wc;
  target.setZoomLevel(Math.max(-3, Math.min(5, target.getZoomLevel() + delta)));
}

function focusUrl(): void {
  chrome.webContents.focus();
  chrome.webContents.send('focus-url');
}

// ---- Suche auf der Seite ----
function openFind(): void {
  findOpen = true;
  layout();
  scheduleState();
  chrome.webContents.focus();
  chrome.webContents.send('find-open');
}

function closeFind(): void {
  if (!findOpen) return;
  findOpen = false;
  tabs.stopFind();
  layout();
  scheduleState();
  tabs.active?.view?.webContents.focus();
}

// ---- Interne Seiten: Einstellungen & Bibliothek ----
function openInternalTab(url: string): void {
  const base = url.split('#')[0];
  const existing = tabs.tabs.find((t) => t.url.split('#')[0] === base);
  if (existing) tabs.switchTo(existing.id);
  else tabs.open(url);
}
function openSettingsTab(): void {
  openInternalTab(SETTINGS_URL);
}
function openLibrary(page: 'bookmarks' | 'history' | 'downloads' = 'bookmarks'): void {
  openInternalTab(`${LIBRARY_URL}#${page}`);
  const t = tabs.active;
  if (t && t.url.split('#')[0] === LIBRARY_URL) t.view?.webContents.executeJavaScript(`location.hash=${JSON.stringify('#' + page)}`).catch(() => {});
}

function applyTheme(): void {
  const wc = chrome.webContents;
  if (!wc.isDestroyed() && chromeReady) wc.send('theme', themeCss(settings.theme, settings.accent, settings.customCss));
}

function applySettings(): void {
  nativeTheme.themeSource = settings.theme === 'light' ? 'light' : 'dark';
  win.setBackgroundColor((THEMES[settings.theme] ?? THEMES.dark).vars.bg);
  applyTheme();
  sidebar.syncSites();
  layout();
  scheduleState();
}

/** Nur interne Seiten (file://…/settings.html, library.html) dürfen die Daten-APIs benutzen. */
const fromInternal = (e: Electron.IpcMainInvokeEvent) => !!e.senderFrame && isInternal(e.senderFrame.url);

function setupInternalIpc(): void {
  const payload = () => ({
    settings,
    themes: Object.fromEntries(Object.entries(THEMES).map(([k, t]) => [k, { label: t.label, accent: t.vars.accent, bg: t.vars.bg }])),
    searchPresets: SEARCH_PRESETS,
    userData: app.getPath('userData'),
    version: app.getVersion(),
  });
  const guard = <A extends unknown[], R>(fn: (...a: A) => R) => (e: Electron.IpcMainInvokeEvent, ...a: A) => (fromInternal(e) ? fn(...a) : null);

  ipcMain.handle('settings:get', guard(payload));
  ipcMain.handle('settings:set', guard((patch: Partial<Settings>) => {
    if (!patch || typeof patch !== 'object') return null;
    settings = sanitize(patch as Record<string, unknown>, settings);
    adblock.setEnabled(settings.adblock);
    saveSettings(settings);
    applySettings();
    return payload();
  }));
  ipcMain.handle('settings:reset', guard(() => {
    settings = { ...DEFAULTS };
    adblock.setEnabled(settings.adblock);
    saveSettings(settings);
    applySettings();
    return payload();
  }));
  ipcMain.handle('perms:list', guard(() => permissions.list()));
  ipcMain.handle('perms:clear', guard(() => { permissions.clear(); return true; }));
  ipcMain.handle('lib:history', guard((q: string) => history.list(String(q ?? ''), 500)));
  ipcMain.handle('lib:history-remove', guard((url: string) => { history.remove(String(url)); return true; }));
  ipcMain.handle('lib:history-clear', guard(() => { history.clear(); return true; }));
  ipcMain.handle('lib:bookmarks', guard((q: string) => bookmarks.list(String(q ?? ''))));
  ipcMain.handle('lib:bookmark-remove', guard((url: string) => { bookmarks.remove(String(url)); scheduleState(); return true; }));
  ipcMain.handle('lib:downloads', guard(() => downloads.list));
  ipcMain.handle('lib:download-cancel', guard((id: number) => { downloads.cancel(Number(id)); return true; }));
  ipcMain.handle('lib:download-open', guard((id: number) => { downloads.open(Number(id)); return true; }));
  ipcMain.handle('lib:download-show', guard((id: number) => { downloads.show(Number(id)); return true; }));
  ipcMain.handle('lib:downloads-clear', guard(() => { downloads.clearFinished(); return true; }));
  ipcMain.handle('suggest', (e, q: string) => (e.sender === chrome.webContents ? suggest(bookmarks, history, String(q ?? '')) : []));
}

function showTabMenu(id: number): void {
  const t = tabs.tabs.find((x) => x.id === id);
  if (!t) return;
  Menu.buildFromTemplate([
    { label: 'Neuer Tab', click: () => { tabs.open(); focusUrl(); } },
    { type: 'separator' },
    { label: 'Neu laden', click: () => { tabs.switchTo(id); tabs.active?.view?.webContents.reload(); } },
    { label: 'Duplizieren', click: () => tabs.duplicate(id) },
    { label: 'Tab schlafen legen', enabled: id !== tabs.activeId && !!t.view, click: () => tabs.discardById(id) },
    { type: 'separator' },
    { label: 'Schließen', click: () => tabs.close(id) },
    { label: 'Andere Tabs schließen', enabled: tabs.tabs.length > 1, click: () => tabs.closeOthers(id) },
    { label: 'Tabs rechts schließen', enabled: tabs.tabs[tabs.tabs.length - 1]?.id !== id, click: () => tabs.closeRight(id) },
    { type: 'separator' },
    { label: 'Geschlossenen Tab wiederherstellen', accelerator: 'Ctrl+Shift+T', click: () => tabs.reopenClosed() },
  ]).popup({ window: win });
}

function onCommand(cmd: UiCommand): void {
  const wc = tabs.active?.view?.webContents;
  switch (cmd.type) {
    case 'newTab': tabs.open(); focusUrl(); break;
    case 'closeTab': tabs.close(cmd.id); break;
    case 'switchTab': tabs.switchTo(cmd.id); break;
    case 'navigate': overlayH = 0; layout(); if (openWispUrl(String(cmd.input))) break; tabs.navigate(cmd.input); tabs.active?.view?.webContents.focus(); break;
    case 'back': wc?.navigationHistory.goBack(); break;
    case 'forward': wc?.navigationHistory.goForward(); break;
    case 'reload': wc?.isLoading() ? wc.stop() : wc?.reload(); break;
    case 'toggleAdblock': toggleAdblock(); break;
    case 'toggleSidebar': sidebar.toggle(); break;
    case 'openAi': sidebar.open && sidebar.active === cmd.which ? sidebar.hide() : sidebar.show(cmd.which); break;
    case 'sleepSidebar': sidebar.sleep(); break;
    case 'settings':
    case 'openSettings': openSettingsTab(); break;
    case 'openLibrary': openLibrary(cmd.page ?? 'bookmarks'); break;
    case 'bookmark': { const a = tabs.active; if (a) toggleBookmark(a.url, a.title); break; }
    case 'tabMenu': showTabMenu(cmd.id); break;
    case 'find': tabs.find(String(cmd.text ?? '').slice(0, 500), !!cmd.forward, !!cmd.next); break;
    case 'findOpen': openFind(); break;
    case 'findClose': closeFind(); break;
    case 'overlay': {
      const h = Math.max(0, Math.min(400, Math.round(Number(cmd.height) || 0)));
      if (h !== overlayH) { overlayH = h; layout(); }
      break;
    }
    case 'openUpdate': if (update) void shell.openExternal(update.url); break;
  }
}

function startBackgroundTimers(): void {
  // RAM-Anzeige: Summe aller App-Prozesse (Working Set)
  setInterval(() => {
    if (!settings.showMemory) return;
    const kb = app.getAppMetrics().reduce((s, p) => s + (p.memory?.workingSetSize ?? 0), 0);
    const mb = Math.round(kb / 1024);
    if (mb !== memoryMB) {
      memoryMB = mb;
      scheduleState();
    }
  }, 3000);
  // Auto-Discard inaktiver Tabs & Auto-Sleep der Seitenleiste
  setInterval(() => {
    tabs.discardIdle(settings.hibernateMinutes);
    sidebar.sleepIfIdle(settings.hibernateMinutes);
  }, 15_000);
  // Update-Hinweis (nur Information, es wird nichts automatisch installiert)
  const check = async () => {
    if (!settings.checkUpdates) return;
    const u = await checkForUpdate();
    if (u && u.version !== update?.version) {
      update = u;
      scheduleState();
    }
  };
  setTimeout(check, 8000).unref();
  setInterval(check, 6 * 3600_000).unref();
}

function flushAll(): void {
  sessionStore.data = tabs.snapshot();
  for (const s of [sessionStore as JsonStore<unknown>, ...stores]) s.flush();
}

app.whenReady().then(() => {
  settings = loadSettings();
  Menu.setApplicationMenu(null);

  const dir = app.getPath('userData');
  const hStore = new JsonStore<HistoryEntry[]>(path.join(dir, 'history.json'), []);
  const bStore = new JsonStore<Bookmark[]>(path.join(dir, 'bookmarks.json'), []);
  const pStore = new JsonStore<Decisions>(path.join(dir, 'permissions.json'), {});
  sessionStore = new JsonStore(path.join(dir, 'session.json'), { tabs: [], active: 0 });
  stores = [hStore, bStore, pStore] as JsonStore<unknown>[];
  history = new History(hStore);
  bookmarks = new Bookmarks(bStore);
  permissions = new Permissions(pStore, () => win);
  downloads = new Downloads();
  downloads.onChange = scheduleState;

  for (const ses of [session.defaultSession, session.fromPartition(AI_PARTITION)]) {
    permissions.attach(ses);
    downloads.attach(ses);
  }

  win = new BaseWindow({ width: 1440, height: 900, minWidth: 720, minHeight: 480, backgroundColor: '#14161a', title: 'Wisp' });
  win.setMenu(null);

  adblock = new AdBlock(settings.adblock);
  adblock.onChange = scheduleState;

  tabs = new TabManager(host, adblock);
  sidebar = new Sidebar(host, tabs, CHROME_UA);

  chrome = new WebContentsView({
    webPreferences: { preload: path.join(__dirname, '..', 'preload', 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  chrome.setBackgroundColor('#00000000'); // transparent: Vorschlagsliste überlagert die Seite
  attachKeys(chrome.webContents);
  attachContextMenu(chrome.webContents, { win: () => win, openTab: (u) => tabs.open(u), searchUrl: () => settings.searchUrl });
  win.contentView.addChildView(chrome);
  chrome.webContents.on('did-finish-load', () => {
    chromeReady = true;
    applyTheme();
    scheduleState();
  });
  void chrome.webContents.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  ipcMain.on('cmd', (e, cmd: UiCommand) => {
    if (e.sender === chrome.webContents) onCommand(cmd);
  });
  ipcMain.on('chrome-ready', () => scheduleState());
  setupInternalIpc();
  nativeTheme.themeSource = settings.theme === 'light' ? 'light' : 'dark';

  const prev = sessionStore.data;
  if (!(settings.restoreSession && tabs.restore(prev.tabs ?? [], prev.active ?? 0))) tabs.open();
  win.on('resize', layout);
  win.on('close', flushAll);
  win.on('closed', () => app.quit());
  layout();
  win.show();
  focusUrl();
  startBackgroundTimers();

  void adblock.init(); // Filterlisten asynchron laden (Cache in userData)
});

app.on('before-quit', () => {
  if (sessionStore) flushAll();
});
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});
app.on('window-all-closed', () => app.quit());
