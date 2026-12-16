export interface TabInfo {
  id: number;
  title: string;
  url: string;
  favicon: string;
  loading: boolean;
  discarded: boolean;
  pinned: boolean;
}

export interface UiState {
  tabs: TabInfo[];
  activeId: number;
  url: string;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
  adblock: { enabled: boolean; ready: boolean; blocked: number; blockedTotal: number };
  sidebar: { open: boolean; active: string; sites: { id: string; name: string }[]; loaded: Record<string, boolean> };
  memoryMB: number;
  showMemory: boolean;
  bookmarked: boolean;
  findOpen: boolean;
  bookmarksBar: { show: boolean; items: { title: string; url: string }[] };
  downloads: { active: number; total: number };
  update: { version: string; url: string; mode: 'msi' | 'portable' | 'appimage' | 'manual'; progress: number | null; error: string | null } | null;
  vpn: { show: boolean; detected: boolean; proxy: boolean; appFound: boolean };
}

export type UiCommand =
  | { type: 'newTab' }
  | { type: 'closeTab'; id: number }
  | { type: 'switchTab'; id: number }
  | { type: 'navigate'; input: string }
  | { type: 'back' }
  | { type: 'forward' }
  | { type: 'reload' }
  | { type: 'toggleAdblock' }
  | { type: 'toggleSidebar' }
  | { type: 'openAi'; which: string }
  | { type: 'sleepSidebar' }
  | { type: 'settings' }
  | { type: 'openSettings' }
  | { type: 'openLibrary'; page?: 'bookmarks' | 'history' | 'downloads' }
  | { type: 'bookmark' }
  | { type: 'tabMenu'; id: number }
  | { type: 'find'; text: string; forward: boolean; next: boolean }
  | { type: 'findOpen' }
  | { type: 'findClose' }
  | { type: 'overlay'; height: number }
  | { type: 'openUpdate' }
  | { type: 'vpn' }
  | { type: 'toggleBookmarksBar' }
  | { type: 'pinTab'; id: number }
  | { type: 'askAi'; kind: 'explain' | 'translate' | 'summarize' };
