import type { BaseWindow, WebContents } from 'electron';
import type { Settings } from './settings';

/** Gemeinsame Schnittstelle zwischen Main-Orchestrator, Tabs und Sidebar. */
export interface Host {
  win: BaseWindow;
  settings: Settings;
  /** Aktuelle Höhe der Browser-Oberfläche (Tabs + Toolbar [+ Suchleiste]) */
  chromeH: number;
  fullscreen: boolean;
  changed(): void; // UI-State neu senden
  layout(): void; // Views neu positionieren
  attachKeys(wc: WebContents): void; // globale Shortcuts an WebContents hängen
  visited(url: string, title: string): void; // Verlauf
  setFullscreen(on: boolean): void; // HTML-Vollbild (z. B. Video)
  toggleBookmark(url: string, title: string): void;
  foundInPage(active: number, total: number): void;
  askAi(kind: 'explain' | 'translate' | 'summarize', text?: string): void;
  aiName(): string;
  newTabTiles(): { title: string; url: string }[];
  zoomFor(url: string): number;
  logins: { forUrl: (url: string) => { id: string; username: string }[]; fill: (wc: import('electron').WebContents, id: string) => void };
}

export const BASE_CHROME_H = 78; // Tab-Leiste (34) + Toolbar (44)
export const FIND_BAR_H = 40;
export const BMBAR_H = 32;
