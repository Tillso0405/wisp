import { app } from 'electron';

export interface UpdateInfo {
  version: string;
  url: string;
}

const REPO = 'Tillso0405/wisp';

export function isNewer(latest: string, current: string): boolean {
  const n = (v: string) => v.replace(/^v/, '').split('-')[0].split('.').map((x) => parseInt(x, 10) || 0);
  const a = n(latest);
  const b = n(current);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}

/** Fragt die neueste GitHub-Release ab. Stillschweigend null bei Fehlern (z. B. privates Repo). */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Wisp-update-check' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { tag_name?: string; html_url?: string };
    if (!j.tag_name || !j.html_url || !j.html_url.startsWith(`https://github.com/${REPO}/`)) return null;
    return isNewer(j.tag_name, app.getVersion()) ? { version: j.tag_name.replace(/^v/, ''), url: j.html_url } : null;
  } catch {
    return null;
  }
}
