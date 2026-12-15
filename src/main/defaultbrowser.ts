import { execFile } from 'child_process';
import * as fs from 'fs';

/** Registrierung als wählbarer Browser (nur für den aktuellen Benutzer, keine Adminrechte). */

const NAME = 'Wisp';
// Tests setzen WISP_REG_ROOT, damit nie die echte Registry des Benutzers angefasst wird
export const regRoot = () => process.env.WISP_REG_ROOT || 'HKCU\\Software';

function reg(args: string[]): Promise<boolean> {
  return new Promise((resolve) => execFile('reg', args, { windowsHide: true }, (err) => resolve(!err)));
}

async function add(key: string, name: string | null, value: string, extra: string[] = []): Promise<void> {
  const args = ['add', key, ...(name === null ? ['/ve'] : ['/v', name]), '/d', value, ...extra, '/f'];
  if (!(await reg(args))) throw new Error(`Registry-Schreiben fehlgeschlagen: ${key}`);
}

export async function registerWindows(exe: string, root = regRoot()): Promise<void> {
  const cmd = `"${exe}" "%1"`;
  const url = `${root}\\Classes\\WispURL`;
  const html = `${root}\\Classes\\WispHTML`;
  const cap = `${root}\\Clients\\StartMenuInternet\\${NAME}`;
  await add(url, null, 'Wisp URL');
  await add(url, 'URL Protocol', '');
  await add(`${url}\\DefaultIcon`, null, `${exe},0`);
  await add(`${url}\\shell\\open\\command`, null, cmd);
  await add(html, null, 'Wisp HTML Document');
  await add(`${html}\\DefaultIcon`, null, `${exe},0`);
  await add(`${html}\\shell\\open\\command`, null, cmd);
  await add(cap, null, NAME);
  await add(`${cap}\\DefaultIcon`, null, `${exe},0`);
  await add(`${cap}\\shell\\open\\command`, null, `"${exe}"`);
  await add(`${cap}\\Capabilities`, 'ApplicationName', NAME);
  await add(`${cap}\\Capabilities`, 'ApplicationDescription', 'Wisp, ein leichter und anpassbarer Browser');
  await add(`${cap}\\Capabilities`, 'ApplicationIcon', `${exe},0`);
  await add(`${cap}\\Capabilities\\URLAssociations`, 'http', 'WispURL');
  await add(`${cap}\\Capabilities\\URLAssociations`, 'https', 'WispURL');
  for (const ext of ['.htm', '.html', '.xhtml']) await add(`${cap}\\Capabilities\\FileAssociations`, ext, 'WispHTML');
  await add(`${cap}\\Capabilities\\Startmenu`, 'StartMenuInternet', NAME);
  await add(`${root}\\RegisteredApplications`, NAME, 'Software\\Clients\\StartMenuInternet\\Wisp\\Capabilities');
}

export async function unregisterWindows(root = regRoot()): Promise<void> {
  await reg(['delete', `${root}\\Classes\\WispURL`, '/f']);
  await reg(['delete', `${root}\\Classes\\WispHTML`, '/f']);
  await reg(['delete', `${root}\\Clients\\StartMenuInternet\\${NAME}`, '/f']);
  await reg(['delete', `${root}\\RegisteredApplications`, '/v', NAME, '/f']);
}

export function isRegisteredWindows(root = regRoot()): Promise<boolean> {
  return reg(['query', `${root}\\RegisteredApplications`, '/v', NAME]);
}

/** Pfad, der in die Registry geschrieben wird. Portable: die echte .exe, nicht der Temp-Ordner. */
export function registrableExe(packaged: boolean): string | null {
  if (!packaged) return null; // Entwicklung: electron.exe wäre falsch
  return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
}

/** Linux: Standardbrowser per xdg-settings setzen (nur .deb-Installation hat eine Desktop-Datei). */
export async function setDefaultLinux(): Promise<{ ok: boolean; message: string }> {
  if (process.env.APPIMAGE) return { ok: false, message: 'Die AppImage legt keine Desktop-Datei an. Installiere die .deb, dann klappt es.' };
  const dir = '/usr/share/applications/';
  const name = ['wisp.desktop', 'Wisp.desktop'].find((n) => fs.existsSync(dir + n));
  if (!name) return { ok: false, message: 'Keine Desktop-Datei gefunden. Installiere Wisp über die .deb.' };
  const ok = await new Promise<boolean>((resolve) => execFile('xdg-settings', ['set', 'default-web-browser', name], (e) => resolve(!e)));
  return ok ? { ok: true, message: 'Wisp ist jetzt Standardbrowser.' } : { ok: false, message: 'xdg-settings hat nicht geklappt. Stelle es in den Systemeinstellungen ein.' };
}
