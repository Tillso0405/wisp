import { BaseWindow, Session, dialog } from 'electron';
import { JsonStore } from './store';

export type Decisions = Record<string, Record<string, 'allow' | 'deny'>>; // origin -> permission -> Entscheidung

// Werden still erlaubt (harmlos bzw. für normale Webseiten nötig)
const SILENT_ALLOW = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'keyboardLock']);
// Es wird gefragt; alles andere wird abgelehnt
const ASK: Record<string, string> = {
  media: 'Kamera/Mikrofon verwenden',
  geolocation: 'Ihren Standort abrufen',
  notifications: 'Benachrichtigungen senden',
  'clipboard-read': 'Die Zwischenablage auslesen',
  midi: 'MIDI-Geräte verwenden',
  'display-capture': 'Ihren Bildschirm aufnehmen',
};

export function label(permission: string): string {
  return ASK[permission] ?? permission;
}

export function originOf(url: string): string {
  try {
    const u = new URL(url);
    return u.origin === 'null' ? u.protocol : u.origin;
  } catch {
    return '';
  }
}

export class Permissions {
  private pending = new Map<string, Promise<boolean>>();
  constructor(private store: JsonStore<Decisions>, private getWindow: () => BaseWindow | undefined) {}

  list(): Decisions {
    return this.store.data;
  }

  clear(): void {
    this.store.data = {};
    this.store.save();
  }

  private stored(origin: string, perm: string): 'allow' | 'deny' | undefined {
    return this.store.data[origin]?.[perm];
  }

  private async ask(origin: string, perm: string, detail: string): Promise<boolean> {
    const key = origin + '|' + perm;
    let p = this.pending.get(key);
    if (!p) {
      p = (async () => {
        const win = this.getWindow();
        const opts = {
          type: 'question' as const,
          buttons: ['Erlauben', 'Blockieren'],
          defaultId: 1,
          cancelId: 1,
          title: 'Berechtigung',
          message: `${origin} möchte: ${ASK[perm] ?? perm}${detail}`,
          checkboxLabel: 'Entscheidung für diese Seite merken',
          checkboxChecked: true,
        };
        const r = win ? await dialog.showMessageBox(win as never, opts) : await dialog.showMessageBox(opts);
        const allow = r.response === 0;
        if (r.checkboxChecked) {
          (this.store.data[origin] ??= {})[perm] = allow ? 'allow' : 'deny';
          this.store.save();
        }
        return allow;
      })().finally(() => this.pending.delete(key));
      this.pending.set(key, p);
    }
    return p;
  }

  attach(ses: Session): void {
    ses.setPermissionRequestHandler((wc, permission, callback, details) => {
      if (SILENT_ALLOW.has(permission)) return callback(true);
      if (!(permission in ASK)) return callback(false);
      const origin = originOf(details.requestingUrl || wc.getURL());
      if (!origin || origin === 'file:') return callback(false);
      const s = this.stored(origin, permission);
      if (s) return callback(s === 'allow');
      const media = (details as { mediaTypes?: string[] }).mediaTypes;
      const extra = media?.length ? ` (${media.map((m) => (m === 'video' ? 'Kamera' : 'Mikrofon')).join(', ')})` : '';
      void this.ask(origin, permission, extra).then(callback, () => callback(false));
    });
    ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
      if (SILENT_ALLOW.has(permission)) return true;
      return this.stored(requestingOrigin, permission) === 'allow';
    });
  }
}
