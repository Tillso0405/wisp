import * as fs from 'fs';
import * as path from 'path';

export interface AiSite {
  id: string;
  name: string;
  url: string;
}

export interface Settings {
  hibernateMinutes: number; // 0 = nie
  searchUrl: string; // %s = Suchbegriff
  homepage: string; // '' = leere Neuer-Tab-Seite
  showMemory: boolean;
  adblock: boolean;
  sidebarWidth: number;
  sidebarSide: 'left' | 'right';
  lastAi: string;
  aiSites: AiSite[];
  theme: string; // Preset-Name
  accent: string; // '' = Preset-Akzent, sonst #rrggbb
  customCss: string; // eigenes CSS für die Browser-Oberfläche
  restoreSession: boolean; // Tabs beim Start wiederherstellen
  httpsOnly: boolean; // http:// automatisch auf https:// hochstufen
  bookmarksBar: boolean; // Lesezeichen-Leiste unter der Adresszeile
  clearOnStart: boolean; // beim Start Verlauf, Cookies und Cache löschen (Datenschutz)
  checkUpdates: boolean; // beim Start nach neuer Version fragen (GitHub)
  proxyEnabled: boolean; // eigener Proxy (HTTP/SOCKS)
  proxyUrl: string; // z. B. socks5://host:1080
  proxyScope: 'all' | 'browsing' | 'ai'; // wofür der Proxy gilt
  showVpn: boolean; // VPN-Knopf in der Leiste
  vpnApp: string; // Pfad der VPN-App (nur per Dateidialog gesetzt)
  welcomeShown: boolean; // Willkommensseite schon gezeigt
}

export const SEARCH_PRESETS: Record<string, string> = {
  DuckDuckGo: 'https://duckduckgo.com/?q=%s',
  Google: 'https://www.google.com/search?q=%s',
  Bing: 'https://www.bing.com/search?q=%s',
  Brave: 'https://search.brave.com/search?q=%s',
  Yahoo: 'https://search.yahoo.com/search?p=%s',
  Ecosia: 'https://www.ecosia.org/search?q=%s',
  Startpage: 'https://www.startpage.com/do/search?q=%s',
  Qwant: 'https://www.qwant.com/?q=%s',
  Kagi: 'https://kagi.com/search?q=%s',
  Perplexity: 'https://www.perplexity.ai/search?q=%s',
  Yandex: 'https://yandex.com/search/?text=%s',
  Baidu: 'https://www.baidu.com/s?wd=%s',
  Naver: 'https://search.naver.com/search.naver?query=%s',
  Mojeek: 'https://www.mojeek.com/search?q=%s',
  'Google (Bilder)': 'https://www.google.com/search?tbm=isch&q=%s',
  YouTube: 'https://www.youtube.com/results?search_query=%s',
  Wikipedia: 'https://de.wikipedia.org/w/index.php?search=%s',
};

export const DEFAULTS: Settings = {
  hibernateMinutes: 5,
  searchUrl: SEARCH_PRESETS.DuckDuckGo,
  homepage: '',
  showMemory: true,
  adblock: true,
  sidebarWidth: 440,
  sidebarSide: 'right',
  lastAi: 'claude',
  aiSites: [
    { id: 'claude', name: 'Claude', url: 'https://claude.ai' },
    { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com' },
  ],
  theme: 'dark',
  accent: '',
  customCss: '',
  restoreSession: true,
  httpsOnly: false,
  bookmarksBar: false,
  clearOnStart: false,
  checkUpdates: true,
  proxyEnabled: false,
  proxyUrl: '',
  proxyScope: 'all',
  showVpn: true,
  vpnApp: '',
  welcomeShown: false,
};

// Electron erst bei Bedarf laden, damit die reine Logik ohne Electron testbar bleibt
const file = () => path.join(require('electron').app.getPath('userData') as string, 'settings.json');
/** Gültige Proxy-Adresse: http://, https://, socks4:// oder socks5:// mit Host und optionalem Port. */
export function isProxyUrl(u: string): boolean {
  try {
    const x = new URL(u);
    return (
      ['http:', 'https:', 'socks4:', 'socks5:'].includes(x.protocol) &&
      !!x.hostname && !x.username && !x.password && x.pathname.replace(/\/$/, '') === '' && !x.search && !x.hash
    );
  } catch {
    return false;
  }
}
const isHttp = (u: string) => /^https?:\/\/[^\s]+$/i.test(u);

/** Prüft und begrenzt beliebige Eingaben (aus Datei oder Einstellungsseite). */
export function sanitize(input: Partial<Settings> & Record<string, unknown>, base: Settings): Settings {
  const s: Settings = { ...base };
  const num = (v: unknown, min: number, max: number, d: number) =>
    typeof v === 'number' && isFinite(v) ? Math.min(max, Math.max(min, v)) : d;
  if ('hibernateMinutes' in input) s.hibernateMinutes = num(input.hibernateMinutes, 0, 1440, s.hibernateMinutes);
  if ('sidebarWidth' in input) s.sidebarWidth = num(input.sidebarWidth, 280, 900, s.sidebarWidth);
  if (typeof input.searchUrl === 'string' && /^https?:\/\/.*%s/i.test(input.searchUrl.trim())) s.searchUrl = input.searchUrl.trim();
  if (typeof input.homepage === 'string') s.homepage = isHttp(input.homepage.trim()) ? input.homepage.trim() : '';
  if (typeof input.showMemory === 'boolean') s.showMemory = input.showMemory;
  if (typeof input.adblock === 'boolean') s.adblock = input.adblock;
  if (input.sidebarSide === 'left' || input.sidebarSide === 'right') s.sidebarSide = input.sidebarSide;
  if (typeof input.theme === 'string') s.theme = input.theme.slice(0, 32);
  if (typeof input.accent === 'string') s.accent = /^#[0-9a-f]{6}$/i.test(input.accent) ? input.accent : '';
  if (typeof input.customCss === 'string') s.customCss = input.customCss.slice(0, 20000);
  if (typeof input.restoreSession === 'boolean') s.restoreSession = input.restoreSession;
  if (typeof input.httpsOnly === 'boolean') s.httpsOnly = input.httpsOnly;
  if (typeof input.bookmarksBar === 'boolean') s.bookmarksBar = input.bookmarksBar;
  if (typeof input.clearOnStart === 'boolean') s.clearOnStart = input.clearOnStart;
  if (typeof input.checkUpdates === 'boolean') s.checkUpdates = input.checkUpdates;
  if (typeof input.welcomeShown === 'boolean') s.welcomeShown = input.welcomeShown;
  if (typeof input.showVpn === 'boolean') s.showVpn = input.showVpn;
  if (input.proxyScope === 'all' || input.proxyScope === 'browsing' || input.proxyScope === 'ai') s.proxyScope = input.proxyScope;
  if (typeof input.proxyUrl === 'string') s.proxyUrl = isProxyUrl(input.proxyUrl.trim()) ? input.proxyUrl.trim() : '';
  if (typeof input.proxyEnabled === 'boolean') s.proxyEnabled = input.proxyEnabled;
  if (!s.proxyUrl) s.proxyEnabled = false; // ohne gültige Adresse kein Proxy
  if (typeof input.lastAi === 'string') s.lastAi = input.lastAi;
  if (Array.isArray(input.aiSites)) {
    const seen = new Set<string>();
    const sites: AiSite[] = [];
    for (const x of input.aiSites.slice(0, 6)) {
      if (!x || typeof x !== 'object') continue;
      const { id, name, url } = x as unknown as Record<string, unknown>;
      if (typeof id !== 'string' || typeof name !== 'string' || typeof url !== 'string') continue;
      const cleanId = id.replace(/[^\w-]/g, '').slice(0, 24);
      if (!cleanId || seen.has(cleanId) || !isHttp(url.trim()) || !name.trim()) continue;
      seen.add(cleanId);
      sites.push({ id: cleanId, name: name.trim().slice(0, 20), url: url.trim() });
    }
    s.aiSites = sites;
  }
  if (!s.aiSites.some((a) => a.id === s.lastAi)) s.lastAi = s.aiSites[0]?.id ?? '';
  return s;
}

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (raw.searchEngine === 'google' && !raw.searchUrl) raw.searchUrl = SEARCH_PRESETS.Google; // Migration
    const loaded = sanitize(raw, { ...DEFAULTS });
    if (typeof raw.vpnApp === 'string') loaded.vpnApp = raw.vpnApp; // nur über den Dateidialog änderbar
    return loaded;
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings): void {
  try {
    fs.writeFileSync(file(), JSON.stringify(s, null, 2));
  } catch {
    /* ignore */
  }
}
