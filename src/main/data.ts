import { JsonStore } from './store';
import { isWebUrl } from './url';

export interface HistoryEntry {
  url: string;
  title: string;
  time: number;
  visits: number;
}
export interface Bookmark {
  url: string;
  title: string;
  added: number;
}
export interface Suggestion {
  url: string;
  title: string;
  kind: 'bookmark' | 'history';
}

const MAX_HISTORY = 5000;

export class History {
  constructor(private store: JsonStore<HistoryEntry[]>) {}

  add(url: string, title: string): void {
    if (!isWebUrl(url)) return;
    const items = this.store.data;
    const e = items.find((x) => x.url === url);
    if (e) {
      e.time = Date.now();
      e.visits++;
      if (title) e.title = title;
    } else {
      items.push({ url, title: title || url, time: Date.now(), visits: 1 });
      if (items.length > MAX_HISTORY) {
        items.sort((a, b) => b.time - a.time);
        items.length = MAX_HISTORY;
      }
    }
    this.store.save();
  }

  setTitle(url: string, title: string): void {
    const e = this.store.data.find((x) => x.url === url);
    if (e && title) {
      e.title = title;
      this.store.save();
    }
  }

  list(query = '', limit = 500): HistoryEntry[] {
    const q = query.trim().toLowerCase();
    return this.store.data
      .filter((e) => !q || e.url.toLowerCase().includes(q) || e.title.toLowerCase().includes(q))
      .sort((a, b) => b.time - a.time)
      .slice(0, limit);
  }

  remove(url: string): void {
    this.store.data = this.store.data.filter((e) => e.url !== url);
    this.store.save();
  }

  clear(): void {
    this.store.data = [];
    this.store.save();
  }
}

export class Bookmarks {
  constructor(private store: JsonStore<Bookmark[]>) {}

  has(url: string): boolean {
    return this.store.data.some((b) => b.url === url);
  }

  toggle(url: string, title: string): boolean {
    if (!isWebUrl(url)) return false;
    if (this.has(url)) {
      this.remove(url);
      return false;
    }
    this.store.data.push({ url, title: title || url, added: Date.now() });
    this.store.save();
    return true;
  }

  /** Importierte Lesezeichen hinzufügen, doppelte und Nicht-Web-Adressen überspringen. */
  addMany(items: { title: string; url: string }[]): { added: number; skipped: number } {
    let added = 0;
    const have = new Set(this.store.data.map((b) => b.url));
    for (const it of items) {
      if (!isWebUrl(it.url) || have.has(it.url)) continue;
      have.add(it.url);
      this.store.data.push({ url: it.url, title: it.title || it.url, added: Date.now() - added });
      added++;
    }
    if (added) this.store.save();
    return { added, skipped: items.length - added };
  }

  remove(url: string): void {
    this.store.data = this.store.data.filter((b) => b.url !== url);
    this.store.save();
  }

  list(query = ''): Bookmark[] {
    const q = query.trim().toLowerCase();
    return this.store.data
      .filter((b) => !q || b.url.toLowerCase().includes(q) || b.title.toLowerCase().includes(q))
      .sort((a, b) => b.added - a.added);
  }
}

/** Adressleisten-Vorschläge aus Lesezeichen und Verlauf. */
export function suggest(bookmarks: Bookmarks, history: History, query: string, limit = 6): Suggestion[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const out: Suggestion[] = [];
  const seen = new Set<string>();
  const push = (url: string, title: string, kind: Suggestion['kind']) => {
    if (!seen.has(url) && out.length < limit) {
      seen.add(url);
      out.push({ url, title, kind });
    }
  };
  for (const b of bookmarks.list(q)) push(b.url, b.title, 'bookmark');
  const hist = history.list(q, 200).sort((a, b) => b.visits - a.visits || b.time - a.time);
  for (const h of hist) push(h.url, h.title, 'history');
  return out;
}
