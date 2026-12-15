import { app, session } from 'electron';
import { ElectronBlocker } from '@ghostery/adblocker-electron';
import * as fs from 'fs/promises';
import * as path from 'path';

/** Adblocker auf Netzwerkebene (defaultSession). Filter: EasyList, EasyPrivacy, uBlock (Ghostery-Prebuilt). */
export class AdBlock {
  private blocker: ElectronBlocker | null = null;
  ready = false;
  enabled: boolean;
  private perTab = new Map<number, number>();
  total = 0;
  onChange: () => void = () => {};

  constructor(enabled: boolean) {
    this.enabled = enabled;
  }

  async init(): Promise<void> {
    try {
      this.blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
        path: path.join(app.getPath('userData'), 'adblock-engine.bin'),
        read: fs.readFile,
        write: fs.writeFile,
      });
      this.blocker.on('request-blocked', (req) => {
        this.perTab.set(req.tabId, (this.perTab.get(req.tabId) ?? 0) + 1);
        this.total++;
        this.onChange();
      });
      this.ready = true;
      if (this.enabled) this.blocker.enableBlockingInSession(session.defaultSession);
    } catch (e) {
      console.error('Adblock-Init fehlgeschlagen:', e);
    }
    this.onChange();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (this.blocker) {
      if (on) this.blocker.enableBlockingInSession(session.defaultSession);
      else this.blocker.disableBlockingInSession(session.defaultSession);
    }
    this.onChange();
  }

  count(webContentsId: number): number {
    return this.perTab.get(webContentsId) ?? 0;
  }

  reset(webContentsId: number): void {
    this.perTab.delete(webContentsId);
  }
}
