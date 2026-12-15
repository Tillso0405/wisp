import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/** Reine Logik (testbar) ------------------------------------------------ */

/** Netzwerkadapter-Namen, die zu Proton VPN gehören (Windows: "ProtonVPN", Linux: "proton0", "pvpn-…"). */
export function isProtonInterface(name: string): boolean {
  return /proton|^pvpn/i.test(name);
}

export function detectProton(ifaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()): boolean {
  return Object.entries(ifaces).some(([name, infos]) => isProtonInterface(name) && (infos ?? []).some((i) => !i.internal));
}

/** Impure Helfer ---------------------------------------------------------- */

function findIn(dir: string, depth: number, re: RegExp): string | null {
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isFile() && re.test(e.name)) return full;
      if (e.isDirectory() && depth > 0) {
        const r = findIn(full, depth - 1, re);
        if (r) return r;
      }
    }
  } catch {
    /* Ordner existiert nicht */
  }
  return null;
}

/** Sucht die installierte Proton-VPN-App an üblichen Orten. */
export function findProtonApp(): string | null {
  if (process.platform === 'win32') {
    const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')].filter(Boolean) as string[];
    for (const r of roots) {
      for (const sub of ['Proton/VPN', 'Proton Technologies/ProtonVPN', 'Proton VPN', 'ProtonVPN']) {
        const hit = findIn(path.join(r, sub), 3, /^ProtonVPN(\.Launcher)?\.exe$/i);
        if (hit) return hit;
      }
    }
    return null;
  }
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    for (const bin of ['protonvpn-app', 'proton-vpn-gtk-app']) {
      const f = path.join(dir, bin);
      try {
        fs.accessSync(f, fs.constants.X_OK);
        return f;
      } catch {
        /* nächster */
      }
    }
  }
  return null;
}

/** Startet die VPN-App losgelöst und ohne Argumente (kein Shell-Aufruf). */
export function launchApp(file: string): boolean {
  try {
    if (!fs.statSync(file).isFile()) return false;
    const child = spawn(file, [], { detached: true, stdio: 'ignore', windowsHide: false });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}
