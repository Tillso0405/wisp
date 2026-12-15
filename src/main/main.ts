import { app, BaseWindow, Menu, WebContents, WebContentsView, ipcMain, nativeTheme } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { AdBlock } from './adblock';
import { CHROME_H, Host } from './host';
import { DEFAULTS, SEARCH_PRESETS, Settings, loadSettings, sanitize, saveSettings } from './settings';
import { THEMES, themeCss } from './theme';
import { Sidebar } from './sidebar';
import { TabManager, NEWTAB_URL, SETTINGS_URL } from './tabs';
import type { UiCommand, UiState } from '../shared';

// ---- RAM-sparende Chromium-Flags (müssen vor app.ready gesetzt werden) ----
const sw = app.commandLine.appendSwitch.bind(app.commandLine);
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
const CHROME_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`;
app.userAgentFallback = CHROME_UA;

nativeTheme.themeSource = 'dark';

// Eigener Name & Datenordner (einmalige Übernahme der Einstellungen aus der Vorversion)
const OLD_DIR = path.join(app.getPath('appData'), 'ai-browser');
app.setName('Wisp');
app.setPath('userData', path.join(app.getPath('appData'), 'Wisp'));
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

if (!app.requestSingleInstanceLock()) app.quit();

let win: BaseWindow;
let chrome: WebContentsView;
let tabs: TabManager;
let sidebar: Sidebar;
let adblock: AdBlock;
let settings: Settings;
let memoryMB = 0;
let stateTimer: NodeJS.Timeout | null = null;
let chromeReady = false;

const host: Host = {
  get win() {
    return win;
  },
  get settings() {
    return settings;
  },
  changed: scheduleState,
  layout,
  attachKeys,
};

function layout(): void {
  if (!win) return;
  const { width, height } = win.getContentBounds();
  chrome.setBounds({ x: 0, y: 0, width, height: CHROME_H });
  tabs.layoutActive(width, height, sidebar.width, settings.sidebarSide);
  sidebar.layout(width, height);
}

function buildState(): UiState {
  const a = tabs.active;
  const wc = a?.view?.webContents;
  const alive = wc && !wc.isDestroyed();
  const isNewTab = !a || a.url === NEWTAB_URL;
  return {
    tabs: tabs.info().map((t) => (t.url === NEWTAB_URL ? { ...t, url: '' } : t)),
    activeId: tabs.activeId,
    url: isNewTab ? '' : a!.url,
    canGoBack: !!alive && wc.navigationHistory.canGoBack(),
    canGoForward: !!alive && wc.navigationHistory.canGoForward(),
    loading: !!a?.loading,
    adblock: { enabled: adblock.enabled, ready: adblock.ready, blocked: tabs.blockedActive(), blockedTotal: adblock.total },
    sidebar: { open: sidebar.open, active: sidebar.active, sites: settings.aiSites.map((x) => ({ id: x.id, name: x.name })), loaded: sidebar.loaded() },
    memoryMB,
    showMemory: settings.showMemory,
  };
}

function scheduleState(): void {
  if (stateTimer || !chromeReady) return;
  stateTimer = setTimeout(() => {
    stateTimer = null;
    if (!chrome.webContents.isDestroyed()) chrome.webContents.send('state', buildState());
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
    else if (ctrl && !input.shift && k === 'w') tabs.close(tabs.activeId);
    else if (ctrl && !input.shift && k === 'l') focusUrl();
    else if (!ctrl && k === 'f6') focusUrl();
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

// ---- Einstellungen (eigene Seite als Tab) & Design ----
function openSettingsTab(): void {
  const existing = tabs.tabs.find((t) => t.url === SETTINGS_URL);
  if (existing) tabs.switchTo(existing.id);
  else tabs.open(SETTINGS_URL);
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

function isSettingsSender(e: Electron.IpcMainInvokeEvent): boolean {
  return e.senderFrame?.url === SETTINGS_URL;
}

function setupSettingsIpc(): void {
  const payload = () => ({
    settings,
    themes: Object.fromEntries(Object.entries(THEMES).map(([k, t]) => [k, { label: t.label, accent: t.vars.accent, bg: t.vars.bg }])),
    searchPresets: SEARCH_PRESETS,
    userData: app.getPath('userData'),
  });
  ipcMain.handle('settings:get', (e) => (isSettingsSender(e) ? payload() : null));
  ipcMain.handle('settings:set', (e, patch: Partial<Settings>) => {
    if (!isSettingsSender(e) || !patch || typeof patch !== 'object') return null;
    settings = sanitize(patch as Record<string, unknown>, settings);
    adblock.setEnabled(settings.adblock);
    saveSettings(settings);
    applySettings();
    return payload();
  });
  ipcMain.handle('settings:reset', (e) => {
    if (!isSettingsSender(e)) return null;
    settings = { ...DEFAULTS };
    adblock.setEnabled(settings.adblock);
    saveSettings(settings);
    applySettings();
    return payload();
  });
}

function onCommand(cmd: UiCommand): void {
  const wc = tabs.active?.view?.webContents;
  switch (cmd.type) {
    case 'newTab': tabs.open(); focusUrl(); break;
    case 'closeTab': tabs.close(cmd.id); break;
    case 'switchTab': tabs.switchTo(cmd.id); break;
    case 'navigate': tabs.navigate(cmd.input); tabs.active?.view?.webContents.focus(); break;
    case 'back': wc?.navigationHistory.goBack(); break;
    case 'forward': wc?.navigationHistory.goForward(); break;
    case 'reload': wc?.isLoading() ? wc.stop() : wc?.reload(); break;
    case 'toggleAdblock': toggleAdblock(); break;
    case 'toggleSidebar': sidebar.toggle(); break;
    case 'openAi': sidebar.open && sidebar.active === cmd.which ? sidebar.hide() : sidebar.show(cmd.which); break;
    case 'sleepSidebar': sidebar.sleep(); break;
    case 'settings':
    case 'openSettings': openSettingsTab(); break;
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
}

app.whenReady().then(() => {
  settings = loadSettings();
  Menu.setApplicationMenu(null);

  win = new BaseWindow({ width: 1440, height: 900, minWidth: 720, minHeight: 480, backgroundColor: '#14161a', title: 'Wisp' });
  win.setMenu(null);

  adblock = new AdBlock(settings.adblock);
  adblock.onChange = scheduleState;

  tabs = new TabManager(host, adblock);
  sidebar = new Sidebar(host, tabs, CHROME_UA);

  chrome = new WebContentsView({
    webPreferences: { preload: path.join(__dirname, '..', 'preload', 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  attachKeys(chrome.webContents);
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
  setupSettingsIpc();
  nativeTheme.themeSource = settings.theme === 'light' ? 'light' : 'dark';

  tabs.open();
  win.on('resize', layout);
  win.on('closed', () => app.quit());
  layout();
  win.show();
  focusUrl();
  startBackgroundTimers();

  void adblock.init(); // Filterlisten asynchron laden (Cache in userData)
});

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});
app.on('window-all-closed', () => app.quit());

