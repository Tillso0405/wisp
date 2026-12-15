import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { isWebUrl } from './url';

export interface ImportItem {
  title: string;
  url: string;
}
export interface ImportSource {
  id: string;
  label: string;
  file: string;
}

const MAX_ITEMS = 20000;
const MAX_FILE = 20 * 1024 * 1024;

/** Reine Parser (testbar) ------------------------------------------------ */

const clean = (items: ImportItem[]): ImportItem[] =>
  items
    .filter((i) => typeof i.url === 'string' && i.url.length <= 2048 && isWebUrl(i.url))
    .slice(0, MAX_ITEMS)
    .map((i) => ({ url: i.url, title: String(i.title ?? '').slice(0, 300) }));

/** Chrome, Edge, Brave, Vivaldi, Chromium: Datei "Bookmarks" (JSON). */
export function parseChromium(json: unknown): ImportItem[] {
  const out: ImportItem[] = [];
  const walk = (n: unknown): void => {
    if (!n || typeof n !== 'object' || out.length >= MAX_ITEMS) return;
    const o = n as { type?: string; url?: string; name?: string; children?: unknown[] };
    if (o.type === 'url' && typeof o.url === 'string') out.push({ title: o.name ?? '', url: o.url });
    if (Array.isArray(o.children)) o.children.forEach(walk);
  };
  const roots = (json as { roots?: Record<string, unknown> })?.roots;
  if (roots && typeof roots === 'object') Object.values(roots).forEach(walk);
  return clean(out);
}

const ENT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#x27;': "'" };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|#x27);/g, (m) => ENT[m] ?? m);

/** Firefox und fast alle anderen Browser: "bookmarks.html" (Netscape-Format). */
export function parseNetscape(html: string): ImportItem[] {
  const out: ImportItem[] = [];
  const re = /<A\s[^>]*?HREF="([^"]*)"[^>]*>([\s\S]*?)<\/A>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && out.length < MAX_ITEMS) out.push({ url: decode(m[1]), title: decode(m[2].replace(/<[^>]*>/g, '')).trim() });
  return clean(out);
}

/** Quellen finden ---------------------------------------------------------- */

interface Root {
  name: string;
  dir: string;
}

function defaultRoots(): Root[] {
  const home = os.homedir();
  if (process.env.WISP_IMPORT_ROOT) return [{ name: 'Test', dir: process.env.WISP_IMPORT_ROOT }]; // Tests: keine echten Daten lesen
  if (process.platform === 'win32') {
    const l = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');
    return [
      { name: 'Chrome', dir: path.join(l, 'Google', 'Chrome', 'User Data') },
      { name: 'Edge', dir: path.join(l, 'Microsoft', 'Edge', 'User Data') },
      { name: 'Brave', dir: path.join(l, 'BraveSoftware', 'Brave-Browser', 'User Data') },
      { name: 'Vivaldi', dir: path.join(l, 'Vivaldi', 'User Data') },
    ];
  }
  const c = path.join(home, '.config');
  return [
    { name: 'Chrome', dir: path.join(c, 'google-chrome') },
    { name: 'Chromium', dir: path.join(c, 'chromium') },
    { name: 'Edge', dir: path.join(c, 'microsoft-edge') },
    { name: 'Brave', dir: path.join(c, 'BraveSoftware', 'Brave-Browser') },
    { name: 'Vivaldi', dir: path.join(c, 'vivaldi') },
  ];
}

export function findSources(roots: Root[] = defaultRoots()): ImportSource[] {
  const out: ImportSource[] = [];
  for (const r of roots) {
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(r.dir);
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e !== 'Default' && !/^Profile \d+$/.test(e)) continue;
      const file = path.join(r.dir, e, 'Bookmarks');
      if (fs.existsSync(file)) out.push({ id: `${r.name}|${e}`, label: `${r.name} (${e})`, file });
    }
  }
  return out;
}

/** Datei lesen (mit Größenlimit) und je nach Endung/Inhalt parsen. */
export function readBookmarkFile(file: string): ImportItem[] {
  if (fs.statSync(file).size > MAX_FILE) throw new Error('Datei zu groß');
  const text = fs.readFileSync(file, 'utf8');
  if (/\.html?$/i.test(file) || /^\s*<!DOCTYPE NETSCAPE/i.test(text)) return parseNetscape(text);
  return parseChromium(JSON.parse(text));
}
