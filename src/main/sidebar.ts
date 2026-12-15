import { WebContentsView, session } from 'electron';
import { Host } from './host';
import { attachContextMenu } from './menus';
import type { AiSite } from './settings';
import type { TabManager } from './tabs';

export const AI_PARTITION = 'persist:ai-sidebar';
// Bekannte Login-Anbieter: Popups dorthin bleiben in der Seitenleisten-Session
const AUTH_HOSTS = /(^|\.)(google\.com|gstatic\.com|googleusercontent\.com|microsoftonline\.com|live\.com|microsoft\.com|apple\.com|github\.com|anthropic\.com|openai\.com|auth0\.com|okta\.com)$/i;

const baseDomain = (h: string) => h.split('.').slice(-2).join('.');

export class Sidebar {
  open = false;
  active: string;
  private views = new Map<string, WebContentsView>();
  private viewUrl = new Map<string, string>();
  hiddenSince = 0;

  constructor(private host: Host, private tabs: TabManager, private ua: string) {
    this.active = host.settings.lastAi;
    session.fromPartition(AI_PARTITION).setUserAgent(ua);
  }

  private get sites(): AiSite[] {
    return this.host.settings.aiSites;
  }

  get width(): number {
    return this.open ? this.host.settings.sidebarWidth : 0;
  }

  /** WebContents einer geladenen KI-Seite (null, wenn noch nicht erzeugt). */
  contents(id: string): import('electron').WebContents | null {
    const v = this.views.get(id);
    return v && !v.webContents.isDestroyed() ? v.webContents : null;
  }

  loaded(): Record<string, boolean> {
    return Object.fromEntries(this.sites.map((s) => [s.id, this.views.has(s.id)]));
  }

  private detach(v: WebContentsView): void {
    try {
      this.host.win.contentView.removeChildView(v);
    } catch {
      /* nicht angehängt */
    }
  }

  private destroy(id: string): void {
    const v = this.views.get(id);
    if (!v) return;
    this.detach(v);
    if (!v.webContents.isDestroyed()) v.webContents.close();
    this.views.delete(id);
    this.viewUrl.delete(id);
  }

  /** Nach Änderung der Seitenliste: nicht mehr vorhandene/geänderte Seiten entladen. */
  syncSites(): void {
    for (const id of [...this.views.keys()]) {
      const site = this.sites.find((s) => s.id === id);
      if (!site || site.url !== this.viewUrl.get(id)) this.destroy(id);
    }
    if (!this.sites.some((s) => s.id === this.active)) {
      const wasOpen = this.open;
      if (wasOpen) this.hide();
      this.active = this.sites[0]?.id ?? '';
    }
    this.host.layout();
    this.host.changed();
  }

  /** Lazy: View wird erst beim ersten Anklicken erzeugt und geladen. */
  private ensure(site: AiSite): WebContentsView {
    let view = this.views.get(site.id);
    if (view && !view.webContents.isDestroyed()) return view;
    view = new WebContentsView({
      webPreferences: { partition: AI_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    const wc = view.webContents;
    wc.setUserAgent(this.ua);
    this.host.attachKeys(wc);
    attachContextMenu(wc, { win: () => this.host.win, openTab: (u) => this.tabs.open(u), searchUrl: () => this.host.settings.searchUrl });
    const siteBase = baseDomain(new URL(site.url).hostname);
    wc.setWindowOpenHandler(({ url }) => {
      try {
        const u = new URL(url);
        if (/^https?:$/.test(u.protocol)) {
          if (AUTH_HOSTS.test(u.hostname) || baseDomain(u.hostname) === siteBase) {
            return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, width: 520, height: 720 } };
          }
          this.tabs.open(u.href);
        }
      } catch {
        /* ungültige URL */
      }
      return { action: 'deny' };
    });
    this.views.set(site.id, view);
    this.viewUrl.set(site.id, site.url);
    void wc.loadURL(site.url);
    return view;
  }

  show(which: string = this.active): void {
    const site = this.sites.find((s) => s.id === which) ?? this.sites[0];
    if (!site) return;
    for (const [id, v] of this.views) if (id !== site.id) this.detach(v);
    this.active = site.id;
    this.host.settings.lastAi = site.id;
    this.open = true;
    this.hiddenSince = 0;
    const view = this.ensure(site);
    this.host.win.contentView.addChildView(view);
    this.host.layout();
    view.webContents.focus();
    this.host.changed();
  }

  hide(): void {
    const v = this.views.get(this.active);
    if (v) this.detach(v);
    this.open = false;
    this.hiddenSince = Date.now();
    this.host.layout();
    this.host.changed();
  }

  toggle(): void {
    if (this.open) this.hide();
    else this.show();
  }

  /** Alle KI-Views komplett aus dem RAM werfen. Login bleibt in der Partition erhalten. */
  sleep(): void {
    if (this.open) this.hide();
    for (const id of [...this.views.keys()]) this.destroy(id);
    this.hiddenSince = 0;
    this.host.changed();
  }

  sleepIfIdle(minutes: number): void {
    if (minutes > 0 && !this.open && this.hiddenSince && this.views.size > 0) {
      if (Date.now() - this.hiddenSince > minutes * 60_000) this.sleep();
    }
  }

  layout(w: number, h: number): void {
    const width = this.host.settings.sidebarWidth;
    const x = this.host.settings.sidebarSide === 'left' ? 0 : Math.max(0, w - width);
    const top = this.host.chromeH;
    const view = this.views.get(this.active);
    view?.setVisible(!this.host.fullscreen);
    view?.setBounds(this.open ? { x, y: top, width, height: Math.max(0, h - top) } : { x: 0, y: 0, width: 0, height: 0 });
  }
}
