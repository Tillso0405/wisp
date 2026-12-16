import { app, BaseWindow, Menu, Notification, WebContents, WebContentsView, clipboard, dialog, ipcMain, nativeTheme, safeStorage, screen, session, shell } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { AdBlock } from './adblock';
import { BASE_CHROME_H, BMBAR_H, FIND_BAR_H, Host } from './host';
import { Bookmark, Bookmarks, History, HistoryEntry, suggest } from './data';
import { Downloads } from './downloads';
import { attachContextMenu } from './menus';
import { Decisions, Permissions } from './permissions';
import { JsonStore } from './store';
import { UpdateInfo, applyUpdate, checkForUpdate, downloadUpdate } from './updater';
import { detectProton, findProtonApp, launchApp } from './vpn';
import { isRegisteredWindows, registerWindows, registrableExe, setDefaultLinux, unregisterWindows } from './defaultbrowser';
import { findSources, readBookmarkFile } from './importer';
import { originOf, parseLoginCsv, Passwords, PwEntry } from './passwords';
import { urlsFromArgv } from './url';
import { DEFAULTS, SEARCH_PRESETS, Settings, loadSettings, sanitize, saveSettings } from './settings';
import { THEMES, themeCss } from './theme';
import { AI_PARTITION, Sidebar } from './sidebar';
import { TabManager, NEWTAB_URL, SETTINGS_URL, LIBRARY_URL, WELCOME_URL, isInternal } from './tabs';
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
let passwords: Passwords;
let zoomStore: JsonStore<Record<string, number>>;
let downloads: Downloads;
let permissions: Permissions;
let sessionStore: JsonStore<{ tabs: { url: string; title: string }[]; active: number }>;
let stores: JsonStore<unknown>[] = [];
const stores_extra: JsonStore<unknown>[] = [];
let update: UpdateInfo | null = null;
let updateProgress: number | null = null;
let updateError: string | null = null;
let memoryMB = 0;
let stateTimer: NodeJS.Timeout | null = null;
let chromeReady = false;
let findOpen = false;
let fullscreen = false;
let vpnDetected = false;
let proxyAuth: JsonStore<{ user: string; pass: string }>; // pass: mit safeStorage verschlüsselt (base64)
const proxyTries = new Map<string, number>();
let overlayH = 0; // temporäre Zusatzhöhe der Oberfläche (Adressvorschläge)

const host: Host = {
  get win() {
    return win;
  },
  get settings() {
    return settings;
  },
  get chromeH() {
    return fullscreen ? 0 : BASE_CHROME_H + (settings.bookmarksBar ? BMBAR_H : 0) + (findOpen ? FIND_BAR_H : 0);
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
  logins: {
    forUrl: (url) => {
      const o = originOf(url);
      return o && passwords ? passwords.forOrigin(o) : [];
    },
    fill: (wc, id) => {
      const sec = passwords.secret(id);
      if (!sec || originOf(wc.getURL()) === null) return;
      void wc.executeJavaScript(`((u,p)=>{const vis=e=>e.offsetParent!==null;const set=(el,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};const all=[...document.querySelectorAll('input')];const pw=all.find(e=>e.type==='password'&&vis(e));let user=null;if(pw){for(let j=all.indexOf(pw)-1;j>=0;j--){if(vis(all[j])&&/^(text|email|tel)$/.test(all[j].type)){user=all[j];break;}}}if(user&&u)set(user,u);if(pw)set(pw,p);return !!(user||pw);})(${JSON.stringify(sec.username)},${JSON.stringify(sec.password)})`).catch(() => false);
    },
  },
  newTabTiles: () => bookmarks.list('').slice(0, 8).map((b) => ({ title: b.title, url: b.url })),
  zoomFor: (url) => {
    const o = originOf(url);
    return (o && zoomStore?.data[o]) || 0;
  },
  askAi: (kind, text) => void askAi(kind, text),
  aiName: () => (settings.aiSites.find((x) => x.id === settings.lastAi) ?? settings.aiSites[0])?.name ?? 'KI',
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
  if (base === WELCOME_URL) return 'wisp://welcome';
  if (base === LIBRARY_URL) return 'wisp://' + (u.split('#')[1] || 'library');
  return u;
}

/** wisp://settings, wisp://library, wisp://history, wisp://bookmarks, wisp://downloads */
function openWispUrl(input: string): boolean {
  const m = /^wisp:\/\/(settings|welcome|library|bookmarks|history|downloads)\/?$/i.exec(input.trim());
  if (!m) return false;
  const page = m[1].toLowerCase();
  if (page === 'settings') openSettingsTab();
  else if (page === 'welcome') openInternalTab(WELCOME_URL);
  else openLibrary(page === 'library' ? 'bookmarks' : (page as 'bookmarks' | 'history' | 'downloads' | 'logins'));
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
    bookmarksBar: { show: settings.bookmarksBar, items: settings.bookmarksBar ? bookmarks.list('').slice(0, 40).map((b) => ({ title: b.title, url: b.url })) : [] },
    downloads: { active: downloads.active, total: downloads.list.length },
    update: update ? { version: update.version, url: update.url, mode: update.mode, progress: updateProgress, error: updateError } : null,
    vpn: { show: settings.showVpn, detected: vpnDetected, proxy: settings.proxyEnabled, appFound: !!(settings.vpnApp || findProtonApp()) },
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
    else if (ctrl && input.shift && k === 'b') toggleBookmarksBar();
    else if (ctrl && !input.shift && k === 'p') tabs.active?.view?.webContents.print();
    else if (ctrl && input.shift && k === 'c' && settings.aiSites[0]) sidebar.show(settings.aiSites[0].id);
    else if (ctrl && input.shift && k === 'g' && settings.aiSites[1]) sidebar.show(settings.aiSites[1].id);
    else if (ctrl && !input.shift && k === ',') openSettingsTab();
    else if (ctrl && input.shift && k === 's') sidebar.sleep();
    else if (ctrl && input.shift && k === 'y') void askAi('summarize');
    else if (k === 'f12') tabs.active?.view?.webContents.toggleDevTools();
    else if (ctrl && (k === '+' || k === '=')) zoom(wc, 0.5);
    else if (ctrl && k === '-') zoom(wc, -0.5);
    else if (ctrl && k === '0') zoom(wc, 'reset');
    else handled = false;
    if (handled) event.preventDefault();
  });
}

function toggleAdblock(): void {
  adblock.setEnabled(!adblock.enabled);
  settings.adblock = adblock.enabled;
  saveSettings(settings);
}

function toggleBookmarksBar(): void {
  settings.bookmarksBar = !settings.bookmarksBar;
  saveSettings(settings);
  layout();
  scheduleState();
}

function zoom(wc: WebContents, delta: number | 'reset'): void {
  const target = wc === chrome.webContents ? (tabs.active?.view?.webContents ?? wc) : wc;
  const level = delta === 'reset' ? 0 : Math.max(-3, Math.min(5, target.getZoomLevel() + delta));
  target.setZoomLevel(level);
  const o = originOf(target.getURL());
  if (o) {
    if (level === 0) delete zoomStore.data[o];
    else zoomStore.data[o] = level;
    zoomStore.save();
  }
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
function openLibrary(page: 'bookmarks' | 'history' | 'downloads' | 'logins' = 'bookmarks'): void {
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

// ---- KI-Aktionen: Text oder Seite an die Seitenleiste schicken (nie automatisch absenden) ----
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const notify = (body: string) => {
  if (Notification.isSupported()) new Notification({ title: 'Wisp', body }).show();
};

/** Setzt den Text in das Eingabefeld der KI-Seite. Der Nutzer prüft ihn und drückt selbst Enter. */
async function sendToAi(text: string): Promise<boolean> {
  const site = settings.aiSites.find((x) => x.id === settings.lastAi) ?? settings.aiSites[0];
  if (!site) {
    notify('Keine KI-Seite eingerichtet (Einstellungen).');
    return false;
  }
  sidebar.show(site.id);
  const wc = sidebar.contents(site.id);
  const find = `(() => { const el = document.querySelector('textarea, [contenteditable="true"], [role="textbox"]'); if (!el) return false; el.focus(); return true; })()`;
  const end = Date.now() + 25_000;
  while (wc && !wc.isDestroyed() && Date.now() < end) {
    if (!wc.isLoading() && (await wc.executeJavaScript(find).catch(() => false))) {
      wc.focus();
      await wc.insertText(text);
      return true;
    }
    await sleep(500);
  }
  clipboard.writeText(text); // Notlösung: Nutzer fügt selbst ein
  notify(`Eingabefeld nicht gefunden. Der Text liegt in der Zwischenablage: Strg+V in ${site.name}.`);
  return false;
}

async function askAi(kind: 'explain' | 'translate' | 'summarize', selection?: string): Promise<void> {
  if (kind === 'summarize') {
    const wc = tabs.active?.wc;
    if (!wc || !/^https?:/i.test(wc.getURL())) return notify('Zusammenfassen geht nur auf normalen Webseiten.');
    const page = (await wc.executeJavaScript(`({ title: document.title, url: location.href, text: (document.body?.innerText || '').slice(0, 25000), cut: (document.body?.innerText || '').length > 25000 })`).catch(() => null)) as { title: string; url: string; text: string; cut: boolean } | null;
    if (!page || !page.text.trim()) return notify('Auf dieser Seite gibt es keinen Text.');
    await sendToAi(`Fasse diese Webseite kurz zusammen.\n\nTitel: ${page.title}\nAdresse: ${page.url}\n\n${page.text}${page.cut ? '\n\n[Text wurde gekürzt]' : ''}`);
    return;
  }
  const sel = String(selection ?? '').trim().slice(0, 8000);
  if (!sel) return;
  await sendToAi(kind === 'explain' ? `Erkläre mir bitte kurz:\n\n"${sel}"` : `Übersetze bitte ins Deutsche (ist der Text schon Deutsch, dann ins Englische):\n\n"${sel}"`);
}

/** Verlauf, Cookies, Cache und Webspeicher der normalen Tabs löschen (nicht die KI-Seitenleiste). */
async function clearBrowsingData(): Promise<void> {
  history.clear();
  const ses = session.defaultSession;
  await ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'cachestorage', 'serviceworkers', 'filesystem'] });
  await ses.clearCache();
}

// ---- Einmalige Abfrage: Favoriten aus anderen Browsern übernehmen? ----
async function askImportOnce(): Promise<void> {
  if (process.env.WISP_IMPORT_ROOT) return; // Testmodus: kein Dialog
  const flag = path.join(app.getPath('userData'), 'import-asked');
  if (fs.existsSync(flag)) return;
  const src = findSources();
  if (!src.length || !win) return;
  fs.writeFileSync(flag, '1');
  const r = await dialog.showMessageBox(win as never, {
    type: 'question',
    message: 'Favoriten aus deinen anderen Browsern übernehmen?',
    detail: `Gefunden: ${src.map((x) => x.label).join(', ')}.\n\nWisp liest dafür nur die Favoriten-Dateien. Passwörter und Cookies werden nicht angefasst. Logins kannst du später in der Bibliothek importieren (Passwort-Export als CSV).`,
    buttons: ['Favoriten importieren', 'Nein, danke'], defaultId: 0, cancelId: 1,
  });
  if (r.response !== 0) return;
  let added = 0;
  for (const s of src) {
    try { added += bookmarks.addMany(readBookmarkFile(s.file)).added; } catch { /* Quelle übersprungen */ }
  }
  scheduleState();
  notify(`${added} Favoriten importiert.`);
}

// ---- Proxy ----
async function applyProxy(): Promise<void> {
  const on = settings.proxyEnabled && !!settings.proxyUrl;
  const cfg = on ? { mode: 'fixed_servers' as const, proxyRules: settings.proxyUrl, proxyBypassRules: '<local>' } : { mode: 'system' as const };
  const direct = { mode: 'system' as const };
  const tabsProxied = on && (settings.proxyScope === 'all' || settings.proxyScope === 'browsing');
  const aiProxied = on && (settings.proxyScope === 'all' || settings.proxyScope === 'ai');
  await session.defaultSession.setProxy(tabsProxied ? cfg : direct);
  await session.fromPartition(AI_PARTITION).setProxy(aiProxied ? cfg : direct);
  proxyTries.clear();
}

/** Proxy-Anmeldung: Zugangsdaten stammen aus dem verschlüsselten Speicher, höchstens 3 Versuche je Proxy. */
function setupProxyLogin(): void {
  app.on('login', (event, _wc, _req, authInfo, callback) => {
    if (!authInfo.isProxy) return;
    event.preventDefault();
    const key = `${authInfo.host}:${authInfo.port}`;
    const n = (proxyTries.get(key) ?? 0) + 1;
    proxyTries.set(key, n);
    const { user, pass } = proxyAuth.data;
    if (!user || !pass || n > 3 || !safeStorage.isEncryptionAvailable()) return callback();
    try {
      callback(user, safeStorage.decryptString(Buffer.from(pass, 'base64')));
    } catch {
      callback();
    }
  });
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
    void applyProxy();
    applySettings();
    return payload();
  }));
  ipcMain.handle('settings:reset', guard(() => {
    settings = { ...DEFAULTS };
    adblock.setEnabled(settings.adblock);
    saveSettings(settings);
    void applyProxy();
    applySettings();
    return payload();
  }));
  ipcMain.handle('ui:open-settings', guard(() => { openSettingsTab(); return true; }));
  ipcMain.handle('welcome:done', guard(() => {
    const t = tabs.tabs.find((x) => x.url.split('#')[0] === WELCOME_URL);
    if (t) tabs.close(t.id);
    focusUrl();
    void askImportOnce();
    return true;
  }));
  ipcMain.handle('update:check', guard(async () => {
    const { info, error } = await checkForUpdate();
    if (info) { update = info; updateError = null; scheduleState(); }
    return { current: app.getVersion(), latest: info?.version ?? null, error };
  }));
  ipcMain.handle('data:clear', guard(async () => {
    const r = await dialog.showMessageBox(win as never, { type: 'warning', message: 'Verlauf, Cookies und Cache löschen?', detail: 'Du wirst auf den meisten Webseiten abgemeldet. Lesezeichen, gespeicherte Logins und Einstellungen bleiben. Die KI-Seitenleiste bleibt angemeldet.', buttons: ['Löschen', 'Abbrechen'], defaultId: 1, cancelId: 1 });
    if (r.response !== 0) return false;
    await clearBrowsingData();
    return true;
  }));
  ipcMain.handle('pw:list', guard((q: string) => passwords.list(String(q ?? ''))));
  ipcMain.handle('pw:remove', guard((id: string) => { passwords.remove(String(id)); return true; }));
  ipcMain.handle('pw:clear', guard(async () => {
    const r = await dialog.showMessageBox(win as never, { type: 'warning', message: 'Alle gespeicherten Logins löschen?', buttons: ['Löschen', 'Abbrechen'], defaultId: 1, cancelId: 1 });
    if (r.response === 0) passwords.clear();
    return r.response === 0;
  }));
  ipcMain.handle('pw:import', guard(async () => {
    if (!safeStorage.isEncryptionAvailable()) return { error: 'Auf diesem System gibt es keinen sicheren Speicher (Schlüsselbund). Import abgebrochen.' };
    const r = await dialog.showOpenDialog(win as never, { title: 'Passwort-Export (CSV) wählen', properties: ['openFile'], filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    const file = r.filePaths[0];
    const ok = await dialog.showMessageBox(win as never, {
      type: 'question',
      message: 'Logins aus dieser Datei importieren?',
      detail: `${file}\n\nDie Datei enthält Passwörter im Klartext. Wisp speichert sie verschlüsselt. Lösche die CSV-Datei danach selbst (und leere den Papierkorb).`,
      buttons: ['Importieren', 'Abbrechen'], defaultId: 0, cancelId: 1,
    });
    if (ok.response !== 0) return { canceled: true };
    try {
      if (fs.statSync(file).size > 20 * 1024 * 1024) return { error: 'Datei zu groß' };
      const parsed = parseLoginCsv(fs.readFileSync(file, 'utf8'));
      if (!parsed.length) return { error: 'Keine Logins gefunden. Ist das ein Passwort-Export (Chrome, Edge, Brave, Firefox)?' };
      return passwords.addMany(parsed);
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Fehler beim Lesen' };
    }
  }));
  ipcMain.handle('import:sources', guard(() => findSources().map((x) => ({ id: x.id, label: x.label }))));
  ipcMain.handle('import:run', guard((id: string) => {
    const src = findSources().find((x) => x.id === String(id));
    if (!src) return { error: 'Quelle nicht gefunden' };
    try {
      return bookmarks.addMany(readBookmarkFile(src.file));
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Fehler beim Lesen' };
    }
  }));
  ipcMain.handle('import:file', guard(async () => {
    const r = await dialog.showOpenDialog(win as never, { title: 'Lesezeichen importieren', properties: ['openFile'], filters: [{ name: 'Lesezeichen (HTML oder Bookmarks-Datei)', extensions: ['html', 'htm', 'json', '*'] }] });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    try {
      return bookmarks.addMany(readBookmarkFile(r.filePaths[0]));
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Fehler beim Lesen' };
    }
  }));
  ipcMain.handle('default:status', guard(async () => ({
    platform: process.platform,
    canRegister: process.platform === 'win32' ? !!registrableExe(app.isPackaged) : process.platform === 'linux',
    registered: process.platform === 'win32' ? await isRegisteredWindows() : false,
    portable: !!process.env.PORTABLE_EXECUTABLE_FILE,
    appImage: !!process.env.APPIMAGE,
  })));
  ipcMain.handle('default:set', guard(async () => {
    if (process.platform === 'win32') {
      const exe = registrableExe(app.isPackaged);
      if (!exe) return { ok: false, message: 'Nur in der installierten oder portablen Version möglich.' };
      try {
        await registerWindows(exe);
      } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : 'Fehler' };
      }
      void shell.openExternal('ms-settings:defaultapps');
      return { ok: true, message: 'Wisp ist eingetragen. Wähle jetzt in den Windows-Einstellungen (Standard-Apps) Wisp als Webbrowser. Windows lässt Programme das nicht selbst festlegen.' };
    }
    if (process.platform === 'linux') return setDefaultLinux();
    return { ok: false, message: 'Auf diesem System noch nicht unterstützt.' };
  }));
  ipcMain.handle('default:remove', guard(async () => {
    if (process.platform === 'win32') await unregisterWindows();
    return true;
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
  ipcMain.handle('proxy:auth-state', guard(() => ({ user: proxyAuth.data.user, hasPass: !!proxyAuth.data.pass, canEncrypt: safeStorage.isEncryptionAvailable() })));
  ipcMain.handle('proxy:auth-set', guard((user: string, pass: string) => {
    user = String(user ?? '').slice(0, 200);
    pass = String(pass ?? '').slice(0, 500);
    if (pass && !safeStorage.isEncryptionAvailable()) return { ok: false, error: 'Auf diesem System ist keine sichere Verschlüsselung verfügbar, das Passwort wird nicht gespeichert.' };
    proxyAuth.data = { user, pass: pass ? safeStorage.encryptString(pass).toString('base64') : '' };
    proxyAuth.flush();
    proxyTries.clear();
    return { ok: true };
  }));
  ipcMain.handle('vpn:info', guard(() => ({ configured: settings.vpnApp, found: findProtonApp(), detected: vpnDetected })));
  ipcMain.handle('vpn:choose', guard(async () => {
    const r = await dialog.showOpenDialog(win as never, { title: 'VPN-Programm wählen', properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Programme', extensions: ['exe'] }] : [] });
    if (r.canceled || !r.filePaths[0]) return null;
    settings.vpnApp = r.filePaths[0];
    saveSettings(settings);
    scheduleState();
    return settings.vpnApp;
  }));
  ipcMain.handle('vpn:clear', guard(() => { settings.vpnApp = ''; saveSettings(settings); scheduleState(); return true; }));
  ipcMain.handle('suggest', (e, q: string) => (e.sender === chrome.webContents ? suggest(bookmarks, history, String(q ?? '')) : []));
}

function showTabMenu(id: number): void {
  const t = tabs.tabs.find((x) => x.id === id);
  if (!t) return;
  Menu.buildFromTemplate([
    { label: 'Neuer Tab', click: () => { tabs.open(); focusUrl(); } },
    { type: 'separator' },
    { label: 'Neu laden', click: () => { tabs.switchTo(id); tabs.active?.view?.webContents.reload(); } },
    { label: t.pinned ? 'Tab lösen' : 'Tab anheften', click: () => tabs.togglePin(id) },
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

/** Update herunterladen, prüfen und einspielen (nach Rückfrage). */
async function startUpdate(): Promise<void> {
  if (!update || updateProgress !== null) return;
  const info = update;
  if (info.mode === 'manual' || !info.asset?.sha256) {
    void shell.openExternal(info.url);
    return;
  }
  const how = { msi: 'Der Installer wird gestartet und Wisp dabei geschlossen.', appimage: 'Die AppImage wird ersetzt und Wisp startet neu.', portable: 'Die neue Datei wird in deinem Downloads-Ordner abgelegt.' }[info.mode];
  const r = await dialog.showMessageBox(win as never, {
    type: 'question',
    buttons: ['Installieren', 'Release-Seite öffnen', 'Abbrechen'],
    defaultId: 0,
    cancelId: 2,
    message: `Wisp ${info.version} installieren?`,
    detail: `${how}\n\nDie Datei kommt von GitHub (${info.asset.name}) und wird über ihre SHA-256-Summe auf Beschädigung geprüft. Sie ist nicht digital signiert.`,
  });
  if (r.response === 1) return void shell.openExternal(info.url);
  if (r.response !== 0) return;
  updateError = null;
  updateProgress = 0;
  scheduleState();
  try {
    const file = await downloadUpdate(info.asset, (f) => {
      updateProgress = f;
      scheduleState();
    });
    const res = applyUpdate(info, file);
    updateProgress = null;
    scheduleState();
    if (res.quit) setTimeout(() => app.quit(), 800);
    else void dialog.showMessageBox(win as never, { type: 'info', message: res.message });
  } catch (e) {
    updateProgress = null;
    updateError = e instanceof Error ? e.message : 'Fehler';
    scheduleState();
    void dialog.showMessageBox(win as never, { type: 'error', message: 'Update fehlgeschlagen', detail: `${updateError}\n\nDu kannst die Datei auch manuell von der Release-Seite laden.` });
  }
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
    case 'toggleBookmarksBar': toggleBookmarksBar(); break;
    case 'pinTab': tabs.togglePin(cmd.id); break;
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
    case 'askAi': void askAi(cmd.kind); break;
    case 'vpn': {
      const file = settings.vpnApp || findProtonApp();
      if (!(file && launchApp(file))) void shell.openExternal('https://protonvpn.com/download');
      break;
    }
    case 'openUpdate': void startUpdate(); break;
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
  // VPN-Erkennung: Proton-Netzwerkadapter vorhanden?
  setInterval(() => {
    const d = detectProton();
    if (d !== vpnDetected) {
      vpnDetected = d;
      scheduleState();
    }
  }, 4000);
  vpnDetected = detectProton();
  // Auto-Discard inaktiver Tabs & Auto-Sleep der Seitenleiste
  setInterval(() => {
    tabs.discardIdle(settings.hibernateMinutes);
    sidebar.sleepIfIdle(settings.hibernateMinutes);
  }, 15_000);
  // Update-Hinweis (nur Information, es wird nichts automatisch installiert)
  const check = async () => {
    if (!settings.checkUpdates || updateProgress !== null) return;
    const { info } = await checkForUpdate();
    if (info && info.version !== update?.version) {
      update = info;
      updateError = null;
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

app.whenReady().then(async () => {
  settings = loadSettings();
  Menu.setApplicationMenu(null);

  const dir = app.getPath('userData');
  const hStore = new JsonStore<HistoryEntry[]>(path.join(dir, 'history.json'), []);
  const bStore = new JsonStore<Bookmark[]>(path.join(dir, 'bookmarks.json'), []);
  const pStore = new JsonStore<Decisions>(path.join(dir, 'permissions.json'), {});
  sessionStore = new JsonStore(path.join(dir, 'session.json'), { tabs: [], active: 0 });
  proxyAuth = new JsonStore(path.join(dir, 'proxy-auth.json'), { user: '', pass: '' });
  stores_extra.push(proxyAuth as JsonStore<unknown>);
  stores = [hStore, bStore, pStore, ...stores_extra] as JsonStore<unknown>[];
  history = new History(hStore);
  bookmarks = new Bookmarks(bStore);
  zoomStore = new JsonStore<Record<string, number>>(path.join(dir, 'zoom.json'), {});
  stores.push(zoomStore as JsonStore<unknown>);
  const pwStore = new JsonStore<PwEntry[]>(path.join(dir, 'logins.json'), []);
  stores.push(pwStore as JsonStore<unknown>);
  passwords = new Passwords(pwStore, {
    enc: (v) => safeStorage.encryptString(v).toString('base64'),
    dec: (v) => safeStorage.decryptString(Buffer.from(v, 'base64')),
  });
  permissions = new Permissions(pStore, () => win);
  downloads = new Downloads();
  downloads.onChange = scheduleState;

  for (const ses of [session.defaultSession, session.fromPartition(AI_PARTITION)]) {
    permissions.attach(ses);
    downloads.attach(ses);
  }

  if (settings.clearOnStart) await clearBrowsingData();
  setupProxyLogin();
  void applyProxy();

  const winStore = new JsonStore<{ x?: number; y?: number; width: number; height: number; maximized?: boolean }>(path.join(dir, 'window.json'), { width: 1440, height: 900 });
  const ws = winStore.data;
  const visible = ws.x !== undefined && ws.y !== undefined && screen.getAllDisplays().some((d) => {
    const b = d.workArea;
    return ws.x! + 100 > b.x && ws.x! < b.x + b.width - 100 && ws.y! >= b.y - 10 && ws.y! < b.y + b.height - 100;
  });
  win = new BaseWindow({
    width: Math.max(720, ws.width || 1440), height: Math.max(480, ws.height || 900), ...(visible ? { x: ws.x, y: ws.y } : {}),
    minWidth: 720, minHeight: 480, backgroundColor: '#14161a', title: 'Wisp',
  });
  win.setMenu(null);
  if (ws.maximized) win.maximize();
  const saveWin = () => {
    if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
    const maximized = win.isMaximized();
    const b = maximized ? winStore.data : win.getBounds(); // maximiert: letzte normale Größe behalten
    winStore.data = { x: b.x, y: b.y, width: b.width, height: b.height, maximized };
    winStore.save();
  };
  stores.push(winStore as JsonStore<unknown>);
  win.on('resize', saveWin);
  win.on('move', saveWin);
  win.on('maximize', saveWin);
  win.on('unmaximize', saveWin);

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
  if (!settings.welcomeShown) {
    openInternalTab(WELCOME_URL); // erster Start: Willkommensseite
    settings.welcomeShown = true;
    saveSettings(settings);
  }
  for (const u of urlsFromArgv(process.argv.slice(1), fs.existsSync)) tabs.open(u); // Links aus anderen Programmen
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
app.on('second-instance', (_e, argv) => {
  if (win) {
    for (const u of urlsFromArgv(argv.slice(1), fs.existsSync)) tabs.open(u);
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});
app.on('window-all-closed', () => app.quit());
