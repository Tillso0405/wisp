import * as path from 'path';
import { pathToFileURL } from 'url';

/** Reine URL-Helfer (ohne Electron-Abhängigkeit, daher testbar). */

export function isLocalHost(host: string): boolean {
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === '[::1]'
  );
}

/** http -> https, außer für lokale Adressen. */
export function upgradeHttps(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol === 'http:' && !isLocalHost(u.hostname)) {
      u.protocol = 'https:';
      return u.href;
    }
  } catch {
    /* keine gültige URL */
  }
  return url;
}

/** Adresszeilen-Eingabe -> URL (oder Suche). `%s` in searchUrl = Suchbegriff. */
export function toUrl(input: string, searchUrl: string, httpsOnly = false): string | null {
  const t = input.trim();
  if (!t) return null;
  let url: string;
  if (/^https?:\/\//i.test(t)) url = t;
  else if (/^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?([/?#].*)?$/i.test(t)) url = 'http://' + t;
  else if (!/\s/.test(t) && /^[^\s/]+\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(t)) url = 'https://' + t;
  else return searchUrl.replace('%s', encodeURIComponent(t));
  return httpsOnly ? upgradeHttps(url) : url;
}

export function isWebUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

/** Ein Kommandozeilen-Argument -> URL. Nur http(s)-Adressen und existierende .html/.htm-Dateien. */
export function urlFromArg(arg: string, fileExists: (p: string) => boolean): string | null {
  if (!arg || arg.startsWith('-')) return null;
  if (isWebUrl(arg)) {
    try {
      return new URL(arg).href;
    } catch {
      return null;
    }
  }
  if (/\.x?html?$/i.test(arg) && fileExists(arg)) return pathToFileURL(path.resolve(arg)).href;
  return null;
}

export function urlsFromArgv(argv: string[], fileExists: (p: string) => boolean): string[] {
  const out: string[] = [];
  for (const a of argv) {
    const u = urlFromArg(a, fileExists);
    if (u && !out.includes(u)) out.push(u);
  }
  return out.slice(0, 10);
}
