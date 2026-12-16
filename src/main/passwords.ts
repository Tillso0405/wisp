import * as crypto from 'crypto';
import { JsonStore } from './store';

export interface PwEntry {
  id: string;
  origin: string;
  username: string;
  pw: string; // verschlüsselt (safeStorage), nie im Klartext gespeichert
  added: number;
}
export interface PwCrypto {
  enc(s: string): string;
  dec(s: string): string;
}
export interface ParsedLogin {
  origin: string;
  username: string;
  password: string;
}

const MAX_ROWS = 20000;

/** Einfacher CSV-Parser mit Anführungszeichen, "" als Escape, Zeilenumbrüche in Feldern. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let f = '';
  let q = false;
  const t = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') {
        if (t[i + 1] === '"') { f += '"'; i++; } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(f); f = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
      if (rows.length > MAX_ROWS) break;
    } else f += c;
  }
  row.push(f);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

/** Exportdatei von Chrome, Edge, Brave (name,url,username,password,note) oder Firefox (url,username,password,...). */
export function parseLoginCsv(text: string): ParsedLogin[] {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const iUrl = col('url', 'origin', 'login_uri', 'website');
  const iUser = col('username', 'login', 'login_username', 'user');
  const iPw = col('password', 'login_password');
  if (iUrl < 0 || iPw < 0) return [];
  const out: ParsedLogin[] = [];
  for (const r of rows.slice(1)) {
    const password = r[iPw] ?? '';
    if (!password || password.length > 1024) continue;
    let origin: string;
    try {
      const u = new URL(r[iUrl] ?? '');
      if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
      origin = u.origin;
    } catch {
      continue;
    }
    out.push({ origin, username: (iUser >= 0 ? r[iUser] ?? '' : '').slice(0, 300), password });
  }
  return out;
}

export function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null;
  } catch {
    return null;
  }
}

export class Passwords {
  constructor(private store: JsonStore<PwEntry[]>, private c: PwCrypto) {}

  /** Neue Logins speichern. Gleiche Seite + gleicher Benutzer: Passwort aktualisieren. */
  addMany(items: ParsedLogin[]): { added: number; updated: number } {
    let added = 0;
    let updated = 0;
    for (const it of items) {
      const e = this.store.data.find((x) => x.origin === it.origin && x.username === it.username);
      if (e) {
        if (this.c.dec(e.pw) !== it.password) { e.pw = this.c.enc(it.password); updated++; }
      } else {
        this.store.data.push({ id: crypto.randomUUID(), origin: it.origin, username: it.username, pw: this.c.enc(it.password), added: Date.now() });
        added++;
      }
    }
    if (added || updated) this.store.save();
    return { added, updated };
  }

  /** Liste ohne Passwörter, die Oberfläche bekommt nie ein Passwort. */
  list(q = ''): { id: string; origin: string; username: string; added: number }[] {
    const s = q.toLowerCase();
    return this.store.data
      .filter((e) => !s || e.origin.toLowerCase().includes(s) || e.username.toLowerCase().includes(s))
      .map(({ id, origin, username, added }) => ({ id, origin, username, added }))
      .sort((a, b) => a.origin.localeCompare(b.origin));
  }

  forOrigin(origin: string): { id: string; username: string }[] {
    return this.store.data.filter((e) => e.origin === origin).map((e) => ({ id: e.id, username: e.username }));
  }

  secret(id: string): { username: string; password: string } | null {
    const e = this.store.data.find((x) => x.id === id);
    return e ? { username: e.username, password: this.c.dec(e.pw) } : null;
  }

  remove(id: string): void {
    this.store.data = this.store.data.filter((e) => e.id !== id);
    this.store.save();
  }

  clear(): void {
    this.store.data = [];
    this.store.save();
  }
}
