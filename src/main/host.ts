import type { BaseWindow, WebContents } from 'electron';
import type { Settings } from './settings';

/** Gemeinsame Schnittstelle zwischen Main-Orchestrator, Tabs und Sidebar. */
export interface Host {
  win: BaseWindow;
  settings: Settings;
  changed(): void; // UI-State neu senden
  layout(): void; // Views neu positionieren
  attachKeys(wc: WebContents): void; // globale Shortcuts an WebContents hängen
}

export const CHROME_H = 78; // Tab-Leiste (34) + Toolbar (44)
