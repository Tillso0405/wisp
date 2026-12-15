import { app, DownloadItem as ElectronDownload, Session, shell } from 'electron';
import * as fs from 'fs';
import * as path from 'path';

export interface DownloadInfo {
  id: number;
  filename: string;
  url: string;
  path: string;
  received: number;
  total: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted';
  time: number;
}

const DANGEROUS = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|vbe|js|jse|wsf|jar|lnk|reg|hta|cpl|msc|sh|bash|run|bin|desktop|appimage|deb|rpm|command|app)$/i;

function uniquePath(dir: string, name: string): string {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let p = path.join(dir, name);
  for (let i = 1; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}

export class Downloads {
  list: DownloadInfo[] = [];
  private items = new Map<number, ElectronDownload>();
  private nextId = 1;
  onChange: () => void = () => {};

  /** An jede Session hängen (Standard + KI-Seitenleiste). */
  attach(ses: Session): void {
    ses.on('will-download', (_e, item) => {
      const name = path.basename(item.getFilename() || 'download').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'download';
      const savePath = uniquePath(app.getPath('downloads'), name);
      item.setSavePath(savePath);
      const info: DownloadInfo = {
        id: this.nextId++,
        filename: path.basename(savePath),
        url: item.getURL(),
        path: savePath,
        received: 0,
        total: item.getTotalBytes(),
        state: 'progressing',
        time: Date.now(),
      };
      this.list.unshift(info);
      this.items.set(info.id, item);
      item.on('updated', (_ev, state) => {
        info.received = item.getReceivedBytes();
        info.total = item.getTotalBytes();
        if (state === 'interrupted') info.state = 'interrupted';
        this.onChange();
      });
      item.once('done', (_ev, state) => {
        info.received = item.getReceivedBytes();
        info.state = state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted';
        this.items.delete(info.id);
        this.onChange();
      });
      this.onChange();
    });
  }

  get active(): number {
    return this.list.filter((d) => d.state === 'progressing').length;
  }

  cancel(id: number): void {
    this.items.get(id)?.cancel();
  }

  /** Ausführbare Dateien werden nur im Ordner gezeigt, nie direkt gestartet. */
  open(id: number): void {
    const d = this.list.find((x) => x.id === id);
    if (!d || d.state !== 'completed') return;
    if (DANGEROUS.test(d.path)) shell.showItemInFolder(d.path);
    else void shell.openPath(d.path);
  }

  show(id: number): void {
    const d = this.list.find((x) => x.id === id);
    if (d) shell.showItemInFolder(d.path);
  }

  clearFinished(): void {
    this.list = this.list.filter((d) => d.state === 'progressing');
    this.onChange();
  }
}
