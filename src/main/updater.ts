import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export type UpdateMode = 'msi' | 'portable' | 'appimage' | 'manual';

export interface UpdateAsset {
  name: string;
  url: string;
  size: number;
  sha256: string | null;
}

export interface UpdateInfo {
  version: string;
  url: string; // Release-Seite
  mode: UpdateMode;
  asset: UpdateAsset | null;
}

const REPO = 'Tillso0405/wisp';

/** Reine Logik (testbar) ------------------------------------------------ */

export function isNewer(latest: string, current: string): boolean {
  const n = (v: string) => v.replace(/^v/, '').split('-')[0].split('.').map((x) => parseInt(x, 10) || 0);
  const a = n(latest);
  const b = n(current);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}

/** Wie wurde diese Installation ausgeliefert? Davon hängt ab, wie ein Update eingespielt wird. */
export function detectMode(platform: string, env: Record<string, string | undefined>, packaged: boolean): UpdateMode {
  if (!packaged) return 'manual';
  if (platform === 'win32') return env.PORTABLE_EXECUTABLE_FILE ? 'portable' : 'msi';
  if (platform === 'linux') return env.APPIMAGE ? 'appimage' : 'manual'; // .deb: Paketverwaltung/Release-Seite
  return 'manual';
}

export function parseDigest(d: unknown): string | null {
  const m = typeof d === 'string' ? /^sha256:([0-9a-f]{64})$/i.exec(d) : null;
  return m ? m[1].toLowerCase() : null;
}

/** Nur Dateien aus den Releases dieses Repos werden geladen. */
export function trustedUrl(u: string): boolean {
  return u.startsWith(`https://github.com/${REPO}/releases/download/`);
}

export function pickAsset(mode: UpdateMode, assets: { name?: string; browser_download_url?: string; size?: number; digest?: string }[]): UpdateAsset | null {
  const re = mode === 'msi' ? /\.msi$/i : mode === 'portable' ? /portable\.exe$/i : mode === 'appimage' ? /\.AppImage$/i : null;
  if (!re) return null;
  const a = assets.find((x) => typeof x.name === 'string' && re.test(x.name) && /^[\w.\-]+$/.test(x.name));
  if (!a || !a.browser_download_url || !trustedUrl(a.browser_download_url) || !a.size || a.size < 1) return null;
  return { name: a.name!, url: a.browser_download_url, size: a.size, sha256: parseDigest(a.digest) };
}

/** Impure Teile ----------------------------------------------------------- */

const electron = () => require('electron') as typeof import('electron');

/** Fragt die neueste GitHub-Release ab. `null` = nichts Neues oder nicht erreichbar. */
export async function checkForUpdate(): Promise<{ info: UpdateInfo | null; error: string | null }> {
  const { app, net } = electron();
  try {
    const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Wisp-update-check' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { info: null, error: `GitHub antwortete mit ${res.status}` };
    const j = (await res.json()) as { tag_name?: string; html_url?: string; assets?: never[] };
    if (!j.tag_name || !j.html_url || !j.html_url.startsWith(`https://github.com/${REPO}/`)) return { info: null, error: 'Unerwartete Antwort' };
    if (!isNewer(j.tag_name, app.getVersion())) return { info: null, error: null };
    const mode = detectMode(process.platform, process.env, app.isPackaged);
    return { info: { version: j.tag_name.replace(/^v/, ''), url: j.html_url, mode, asset: pickAsset(mode, j.assets ?? []) }, error: null };
  } catch (e) {
    return { info: null, error: e instanceof Error ? e.message : 'Netzwerkfehler' };
  }
}

/** Lädt das Update, prüft Größe und SHA-256. Gibt den Dateipfad zurück oder wirft. */
export async function downloadUpdate(asset: UpdateAsset, onProgress: (fraction: number) => void): Promise<string> {
  const { app, net } = electron();
  if (!asset.sha256) throw new Error('Keine Prüfsumme verfügbar');
  const dir = path.join(app.getPath('temp'), 'wisp-update');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, asset.name);
  const res = await net.fetch(asset.url);
  if (!res.ok || !res.body) throw new Error(`Download fehlgeschlagen (${res.status})`);
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(file);
  let got = 0;
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      got += chunk.length;
      if (got > asset.size) throw new Error('Datei größer als erwartet');
      hash.update(chunk);
      if (!out.write(chunk)) await new Promise<void>((r) => out.once('drain', () => r()));
      onProgress(got / asset.size);
    }
    await new Promise<void>((r, j) => out.end((e?: Error | null) => (e ? j(e) : r())));
    if (got !== asset.size) throw new Error('Datei unvollständig');
    if (hash.digest('hex') !== asset.sha256) throw new Error('Prüfsumme stimmt nicht überein');
  } catch (e) {
    out.destroy();
    fs.rmSync(file, { force: true });
    throw e;
  }
  return file;
}

/** Spielt das geprüfte Update ein. Gibt zurück, ob die App danach beendet werden soll. */
export function applyUpdate(info: UpdateInfo, file: string): { quit: boolean; message: string } {
  const { shell, app } = electron();
  const { spawn } = require('child_process') as typeof import('child_process');
  if (info.mode === 'msi') {
    const c = spawn('msiexec.exe', ['/i', file], { detached: true, stdio: 'ignore' });
    c.on('error', () => {});
    c.unref();
    return { quit: true, message: 'Installer gestartet' };
  }
  if (info.mode === 'appimage') {
    const target = process.env.APPIMAGE!;
    const next = target + '.new';
    fs.copyFileSync(file, next);
    fs.chmodSync(next, 0o755);
    fs.renameSync(next, target); // laufende Datei wird ersetzt, der Prozess behält seine alte Version
    const c = spawn(target, [], { detached: true, stdio: 'ignore' });
    c.on('error', () => {});
    c.unref();
    fs.rmSync(file, { force: true });
    return { quit: true, message: 'AppImage ersetzt, Wisp startet neu' };
  }
  // portable: neue Datei in den Downloads-Ordner legen, der Nutzer startet sie selbst
  const dest = path.join(app.getPath('downloads'), path.basename(file));
  fs.copyFileSync(file, dest);
  fs.rmSync(file, { force: true });
  shell.showItemInFolder(dest);
  return { quit: false, message: 'Neue portable Version liegt im Downloads-Ordner' };
}
