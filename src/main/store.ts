import * as fs from 'fs';
import * as path from 'path';

/** Kleiner JSON-Speicher: entprellte, atomare Schreibzugriffe (tmp + rename). */
export class JsonStore<T> {
  data: T;
  private timer: NodeJS.Timeout | null = null;

  constructor(private file: string, fallback: T) {
    try {
      this.data = JSON.parse(fs.readFileSync(file, 'utf8')) as T;
    } catch {
      this.data = fallback;
    }
  }

  save(delay = 600): void {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), delay);
    this.timer.unref?.();
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    } catch {
      /* Speichern ist best effort */
    }
  }
}
