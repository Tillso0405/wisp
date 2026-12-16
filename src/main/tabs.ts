import { WebContents, WebContentsView, shell } from 'electron';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { AdBlock } from './adblock';
import { Host } from './host';
import { attachContextMenu } from './menus';
import { toUrl, upgradeHttps } from './url';
import type { TabInfo } from '../shared';

const rend = (f: string) => pathToFileURL(path.join(__dirname, '..', 'renderer', f)).href;
export const NEWTAB_URL = rend('newtab.html');
export const SETTINGS_URL = rend('settings.html');
export const LIBRARY_URL = rend('library.html');
export const WELCOME_URL = rend('welcome.html');
export const ERROR_URL = rend('error.html');
/** Interne Seiten, die die Preload-API (Einstellungen, Verlauf, …) bekommen. */
export const INTERNAL_URLS = [SETTINGS_URL, LIBRARY_URL, WELCOME_URL];

export const stripHash = (u: string) => u.split('#')[0].split('?')[0];
export const isInternal = (u: string) => INTERNAL_URLS.includes(stripHash(u));

interface ClosedTab {
  url: string;
  title: string;
}

class Tab {
  view: WebContentsView | null = null;
  title = 'Neuer Tab';
  url = NEWTAB_URL;
  favicon = '';
  loading = false;
  pinned = false;
  lastActive = Date.now();
  constructor(public id: number) {}
  get wc(): WebContents | null {
    return this.view && !this.view.webContents.isDestroyed() ? this.view.webContents : null;
  }
}

export class TabManager {
  tabs: Tab[] = [];
  activeId = -1;
  private nextId = 1;
  private closed: ClosedTab[] = [];

  constructor(private host: Host, private adblock: AdBlock) {}

  get active(): Tab | undefined {
    return this.tabs.find((t) => t.id === this.activeId);
  }

  info(): TabInfo[] {
    return this.tabs.map((t) => ({
      id: t.id,
      title: t.title,
      url: t.url,
      favicon: t.favicon,
      loading: t.loading,
      discarded: !t.view,
      pinned: t.pinned,
    }));
  }

  /** Für Sitzungswiederherstellung. */
  snapshot(): { tabs: { url: string; title: string; pinned?: boolean }[]; active: number } {
    return {
      tabs: this.tabs.map((t) => ({ url: t.url, title: t.title, ...(t.pinned ? { pinned: true } : {}) })),
      active: Math.max(0, this.tabs.findIndex((t) => t.id === this.activeId)),
    };
  }

  /** Tabs wiederherstellen; nur der aktive wird wirklich geladen, der Rest schläft. */
  restore(items: { url: string; title: string; pinned?: boolean }[], active: number): boolean {
    const valid = items.filter((i) => i && typeof i.url === 'string' && /^(https?:|file:)/i.test(i.url)).slice(0, 60);
    if (!valid.length) return false;
    const ids: number[] = [];
    for (const i of valid) {
      const t = new Tab(this.nextId++);
      t.url = i.url;
      t.title = typeof i.title === 'string' ? i.title.slice(0, 200) : i.url;
      t.pinned = i.pinned === true;
      t.lastActive = 0; // gilt als sofort schlafbar
      this.tabs.push(t);
      ids.push(t.id);
    }
    this.switchTo(ids[Math.min(Math.max(0, active), ids.length - 1)]);
    return true;
  }

  blockedActive(): number {
    const wc = this.active?.wc;
    return wc ? this.adblock.count(wc.id) : 0;
  }

  private load(wc: WebContents, url: string): void {
    const target = this.host.settings.httpsOnly ? upgradeHttps(url) : url;
    wc.loadURL(target).catch(() => {});
  }

  private createView(tab: Tab): WebContentsView {
    const view = new WebContentsView({
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        ...(isInternal(tab.url) ? { preload: path.join(__dirname, '..', 'preload', 'internal-preload.js') } : {}),
      },
    });
    const wc = view.webContents;
    tab.view = view;
    this.host.attachKeys(wc);
    attachContextMenu(wc, {
      win: () => this.host.win,
      openTab: (u) => this.open(u),
      searchUrl: () => this.host.settings.searchUrl,
      bookmark: (u, t) => this.host.toggleBookmark(u, t),
      ai: { name: () => this.host.aiName(), ask: (k, t) => this.host.askAi(k, t) },
      logins: this.host.logins,
    });
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) this.open(url);
      return { action: 'deny' };
    });
    wc.on('page-title-updated', (_e, title) => {
      tab.title = title || tab.title;
      if (/^https?:/i.test(tab.url)) this.host.visited(tab.url, tab.title);
      this.host.changed();
    });
    wc.on('page-favicon-updated', (_e, favs) => {
      tab.favicon = favs[0] ?? '';
      this.host.changed();
    });
    wc.on('did-start-navigation', (d) => {
      if (d.isMainFrame && !d.isSameDocument) this.adblock.reset(wc.id);
    });
    const urlUpdate = (url: string) => {
      if (url.startsWith(ERROR_URL)) return; // Fehlerseite: Original-URL im Tab behalten
      tab.url = url;
      if (/^https?:/i.test(url)) this.host.visited(url, tab.title);
      this.host.changed();
    };
    // Neue-Tab-Seite: Kacheln vom Hauptprozess einsetzen (die Seite selbst hat keine API)
    wc.on('did-finish-load', () => {
      if (wc.getURL().split('#')[0] !== NEWTAB_URL) return;
      void wc.executeJavaScript(`window.renderTiles && window.renderTiles(${JSON.stringify(this.host.newTabTiles())})`).catch(() => undefined);
    });
    wc.on('did-navigate', (_e, url) => {
      urlUpdate(url);
      const z = this.host.zoomFor(url);
      if (wc.getZoomLevel() !== z) wc.setZoomLevel(z);
    });
    wc.on('did-navigate-in-page', (_e, url, isMain) => {
      if (isMain) urlUpdate(url);
    });
    // HTTPS-only: Navigationen und Weiterleitungen auf http:// hochstufen (ohne webRequest, das gehört dem Adblocker)
    const upgrade = (details: { url: string; preventDefault(): void }) => {
      if (!this.host.settings.httpsOnly) return;
      const up = upgradeHttps(details.url);
      if (up !== details.url) {
        details.preventDefault();
        wc.loadURL(up).catch(() => {});
      }
    };
    wc.on('will-navigate', upgrade);
    wc.on('will-redirect', upgrade);
    wc.on('did-start-loading', () => {
      tab.loading = true;
      this.host.changed();
    });
    wc.on('did-stop-loading', () => {
      tab.loading = false;
      this.host.changed();
    });
    wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
      if (!isMain || code === -3 || /^file:/i.test(url)) return; // -3 = abgebrochen
      const q = new URLSearchParams({ type: 'load', code: String(code), desc, url: tab.url.startsWith('http') ? tab.url : url });
      wc.loadURL(`${ERROR_URL}?${q}`).catch(() => {});
    });
    wc.on('render-process-gone', (_e, details) => {
      if (details.reason === 'clean-exit' || wc.isDestroyed()) return;
      const q = new URLSearchParams({ type: 'crash', code: details.reason, desc: '', url: tab.url });
      wc.loadURL(`${ERROR_URL}?${q}`).catch(() => {});
    });
    wc.on('enter-html-full-screen', () => this.host.setFullscreen(true));
    wc.on('leave-html-full-screen', () => this.host.setFullscreen(false));
    wc.on('found-in-page', (_e, r) => {
      if (tab.id === this.activeId && r.finalUpdate) this.host.foundInPage(r.activeMatchOrdinal, r.matches);
    });
    return view;
  }

  open(url?: string, activate = true): Tab {
    const tab = new Tab(this.nextId++);
    this.tabs.push(tab);
    const target = url ?? (this.host.settings.homepage || undefined);
    if (target) {
      tab.url = target;
      tab.title = isInternal(target) ? (target.startsWith(LIBRARY_URL) ? 'Bibliothek' : target.startsWith(WELCOME_URL) ? 'Willkommen' : 'Einstellungen') : target;
    }
    if (activate) this.switchTo(tab.id);
    else this.host.changed();
    return tab;
  }

  switchTo(id: number): void {
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab) return;
    const prev = this.active;
    if (prev && prev !== tab) {
      prev.lastActive = Date.now();
      prev.wc?.stopFindInPage('clearSelection');
      if (prev.view) this.host.win.contentView.removeChildView(prev.view);
    }
    this.activeId = id;
    tab.lastActive = Date.now();
    if (!tab.view) {
      const view = this.createView(tab); // aufwecken: frisch laden
      this.load(view.webContents, tab.url);
    }
    this.host.win.contentView.addChildView(tab.view!);
    this.host.layout();
    this.host.changed();
  }

  close(id: number): void {
    const idx = this.tabs.findIndex((t) => t.id === id);
    if (idx < 0) return;
    const tab = this.tabs[idx];
    if (/^https?:/i.test(tab.url)) {
      this.closed.push({ url: tab.url, title: tab.title });
      if (this.closed.length > 20) this.closed.shift();
    }
    const wasActive = tab.id === this.activeId;
    this.destroyView(tab);
    this.tabs.splice(idx, 1);
    if (this.tabs.length === 0) {
      this.open();
    } else if (wasActive) {
      this.switchTo(this.tabs[Math.min(idx, this.tabs.length - 1)].id);
    } else {
      this.host.changed();
    }
  }

  reopenClosed(): void {
    const c = this.closed.pop();
    if (c) this.open(c.url);
  }

  closeOthers(id: number): void {
    for (const t of [...this.tabs]) if (t.id !== id && !t.pinned) this.close(t.id);
    this.switchTo(id);
  }

  closeRight(id: number): void {
    const i = this.tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    for (const t of this.tabs.slice(i + 1)) if (!t.pinned) this.close(t.id);
  }

  /** Tab anheften/lösen. Angeheftete Tabs stehen immer links. */
  togglePin(id: number): void {
    const t = this.tabs.find((x) => x.id === id);
    if (!t) return;
    t.pinned = !t.pinned;
    this.tabs = [...this.tabs.filter((x) => x.pinned), ...this.tabs.filter((x) => !x.pinned)];
    this.host.changed();
  }

  duplicate(id: number): void {
    const t = this.tabs.find((x) => x.id === id);
    if (t) this.open(t.url);
  }

  private destroyView(tab: Tab): void {
    if (!tab.view) return;
    const view = tab.view;
    tab.view = null;
    tab.loading = false;
    try {
      this.host.win.contentView.removeChildView(view);
    } catch {
      /* war nicht angehängt */
    }
    if (!view.webContents.isDestroyed()) {
      this.adblock.reset(view.webContents.id);
      view.webContents.close();
    }
  }

  /** Tab-Hibernation: WebContents komplett freigeben, Titel/Favicon/URL bleiben. */
  discard(tab: Tab | undefined): void {
    if (!tab || tab.id === this.activeId || !tab.view) return;
    this.destroyView(tab);
    this.host.changed();
  }

  discardById(id: number): void {
    this.discard(this.tabs.find((t) => t.id === id));
  }

  discardIdle(minutes: number, force = false): void {
    const limit = minutes * 60_000;
    for (const t of this.tabs) {
      if (t.id === this.activeId || !t.view) continue;
      if (force || (limit > 0 && Date.now() - t.lastActive > limit && !t.wc?.isCurrentlyAudible())) this.discard(t);
    }
  }

  navigate(input: string): void {
    const url = toUrl(input, this.host.settings.searchUrl, this.host.settings.httpsOnly);
    if (!url) return;
    const tab = this.active ?? this.open();
    tab.url = url;
    if (tab.view) this.load(tab.view.webContents, url);
    this.host.changed();
  }

  find(text: string, forward: boolean, next: boolean): void {
    const wc = this.active?.wc;
    if (!wc) return;
    if (!text) wc.stopFindInPage('clearSelection');
    else wc.findInPage(text, { forward, findNext: next });
  }

  stopFind(): void {
    this.active?.wc?.stopFindInPage('clearSelection');
  }

  cycle(dir: 1 | -1): void {
    if (this.tabs.length < 2) return;
    const i = this.tabs.findIndex((t) => t.id === this.activeId);
    this.switchTo(this.tabs[(i + dir + this.tabs.length) % this.tabs.length].id);
  }

  switchIndex(n: number): void {
    const t = n === 9 ? this.tabs[this.tabs.length - 1] : this.tabs[n - 1];
    if (t) this.switchTo(t.id);
  }

  /** Seitenleiste reserviert `reserved` px links oder rechts. */
  layoutActive(w: number, h: number, reserved: number, side: 'left' | 'right'): void {
    const top = this.host.fullscreen ? 0 : this.host.chromeH;
    const res = this.host.fullscreen ? 0 : reserved;
    this.active?.view?.setBounds({
      x: side === 'left' ? res : 0,
      y: top,
      width: Math.max(0, w - res),
      height: Math.max(0, h - top),
    });
  }

  openExternal(url: string): void {
    void shell.openExternal(url);
  }
}
