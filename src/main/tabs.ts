import { WebContents, WebContentsView, shell } from 'electron';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { AdBlock } from './adblock';
import { CHROME_H, Host } from './host';
import type { TabInfo } from '../shared';

export const NEWTAB_URL = pathToFileURL(path.join(__dirname, '..', 'renderer', 'newtab.html')).href;
export const SETTINGS_URL = pathToFileURL(path.join(__dirname, '..', 'renderer', 'settings.html')).href;

class Tab {
  view: WebContentsView | null = null;
  title = 'Neuer Tab';
  url = NEWTAB_URL;
  favicon = '';
  loading = false;
  lastActive = Date.now();
  constructor(public id: number) {}
  get wc(): WebContents | null {
    return this.view && !this.view.webContents.isDestroyed() ? this.view.webContents : null;
  }
}

export function toUrl(input: string, searchUrl: string): string | null {
  const t = input.trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) return t;
  if (/^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?([/?#].*)?$/i.test(t)) return 'http://' + t;
  if (!/\s/.test(t) && /^[^\s/]+\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(t)) return 'https://' + t;
  return searchUrl.replace('%s', encodeURIComponent(t));
}

export class TabManager {
  tabs: Tab[] = [];
  activeId = -1;
  private nextId = 1;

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
    }));
  }

  /** Aktuelle Anzahl blockierter Requests der aktiven Seite. */
  blockedActive(): number {
    const wc = this.active?.wc;
    return wc ? this.adblock.count(wc.id) : 0;
  }

  private createView(tab: Tab): WebContentsView {
    const isSettings = tab.url === SETTINGS_URL;
    const view = new WebContentsView({
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        ...(isSettings ? { preload: path.join(__dirname, '..', 'preload', 'settings-preload.js') } : {}),
      },
    });
    const wc = view.webContents;
    tab.view = view;
    this.host.attachKeys(wc);
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) this.open(url);
      return { action: 'deny' };
    });
    wc.on('page-title-updated', (_e, title) => {
      tab.title = title || tab.title;
      this.host.changed();
    });
    wc.on('page-favicon-updated', (_e, favs) => {
      tab.favicon = favs[0] ?? '';
      this.host.changed();
    });
    wc.on('did-start-navigation', (d) => {
      if (d.isMainFrame && !d.isSameDocument) this.adblock.reset(wc.id);
    });
    const urlUpdate = (_e: unknown, url: string) => {
      tab.url = url;
      this.host.changed();
    };
    wc.on('did-navigate', urlUpdate);
    wc.on('did-navigate-in-page', (_e, url, isMain) => {
      if (isMain) urlUpdate(null, url);
    });
    wc.on('did-start-loading', () => {
      tab.loading = true;
      this.host.changed();
    });
    wc.on('did-stop-loading', () => {
      tab.loading = false;
      this.host.changed();
    });
    return view;
  }

  open(url?: string, activate = true): Tab {
    const tab = new Tab(this.nextId++);
    this.tabs.push(tab);
    const target = url ?? (this.host.settings.homepage || undefined);
    if (target) {
      tab.url = target;
      tab.title = target === SETTINGS_URL ? 'Einstellungen' : target;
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
      if (prev.view) this.host.win.contentView.removeChildView(prev.view);
    }
    this.activeId = id;
    tab.lastActive = Date.now();
    if (!tab.view) {
      const view = this.createView(tab); // aufwecken: frisch laden
      void view.webContents.loadURL(tab.url);
    }
    this.host.win.contentView.addChildView(tab.view!);
    this.host.layout();
    this.host.changed();
  }

  close(id: number): void {
    const idx = this.tabs.findIndex((t) => t.id === id);
    if (idx < 0) return;
    const tab = this.tabs[idx];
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
  discard(tab: Tab): void {
    if (tab.id === this.activeId || !tab.view) return;
    this.destroyView(tab);
    this.host.changed();
  }

  discardIdle(minutes: number, force = false): void {
    const limit = minutes * 60_000;
    for (const t of this.tabs) {
      if (t.id === this.activeId || !t.view) continue;
      if (force || (limit > 0 && Date.now() - t.lastActive > limit && !t.wc?.isCurrentlyAudible())) {
        this.discard(t);
      }
    }
  }

  navigate(input: string): void {
    const url = toUrl(input, this.host.settings.searchUrl);
    if (!url) return;
    const tab = this.active ?? this.open();
    tab.url = url;
    tab.view?.webContents.loadURL(url).catch(() => {});
    this.host.changed();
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
    this.active?.view?.setBounds({
      x: side === 'left' ? reserved : 0,
      y: CHROME_H,
      width: Math.max(0, w - reserved),
      height: Math.max(0, h - CHROME_H),
    });
  }

  openExternal(url: string): void {
    void shell.openExternal(url);
  }
}
