type LibApi = {
  history(q: string): Promise<{ url: string; title: string; time: number }[]>;
  removeHistory(url: string): Promise<void>;
  clearHistory(): Promise<void>;
  bookmarks(q: string): Promise<{ url: string; title: string; added: number }[]>;
  removeBookmark(url: string): Promise<void>;
  downloads(): Promise<{ id: number; filename: string; url: string; received: number; total: number; state: string; time: number }[]>;
  cancelDownload(id: number): Promise<void>;
  openDownload(id: number): Promise<void>;
  showDownload(id: number): Promise<void>;
  clearDownloads(): Promise<void>;
  importSources(): Promise<{ id: string; label: string }[]>;
  importRun(id: string): Promise<{ added?: number; skipped?: number; error?: string }>;
  pwList(q: string): Promise<{ id: string; origin: string; username: string; added: number }[]>;
  pwRemove(id: string): Promise<void>;
  pwClear(): Promise<boolean>;
  pwImport(): Promise<{ added?: number; updated?: number; error?: string; canceled?: boolean }>;
  importFile(): Promise<{ added?: number; skipped?: number; error?: string; canceled?: boolean }>;
};
(() => {
  const wisp = (globalThis as unknown as { wisp: LibApi }).wisp;
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  type Page = 'bookmarks' | 'history' | 'downloads' | 'logins';
  const pageFromHash = (): Page => (['bookmarks', 'history', 'downloads', 'logins'] as const).find((p) => location.hash === '#' + p) ?? 'bookmarks';
  let page: Page = pageFromHash();
  let timer: number | undefined;

  const btn = (label: string, fn: () => void) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = fn;
    return b;
  };
  const fmt = (t: number) => new Date(t).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
  const mb = (n: number) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

  function linkRow(title: string, url: string, time: number, onRemove: () => void): HTMLElement {
    const row = document.createElement('div');
    row.className = 'row';
    const main = document.createElement('div');
    main.className = 'main';
    const a = document.createElement('a');
    a.textContent = title || url;
    a.href = url;
    a.target = '_blank'; // öffnet in neuem Tab, die Bibliothek bleibt stehen
    a.rel = 'noopener';
    const sub = document.createElement('div');
    sub.className = 'sub';
    sub.textContent = url;
    main.append(a, sub);
    const t = document.createElement('span');
    t.className = 'time';
    t.textContent = fmt(time);
    row.append(main, t, btn('✕', onRemove));
    return row;
  }

  async function render(): Promise<void> {
    for (const b of document.querySelectorAll<HTMLButtonElement>('#nav button')) b.className = b.dataset.p === page ? 'sel' : '';
    const q = $<HTMLInputElement>('q');
    const clear = $('clear');
    const list = $('list');
    let rows: HTMLElement[] = [];
    q.hidden = page === 'downloads';
    $('import').hidden = page !== 'bookmarks';
    $('pwimport').hidden = page !== 'logins';
    clear.hidden = page === 'bookmarks';
    if (page === 'bookmarks') {
      rows = (await wisp.bookmarks(q.value)).map((b) => linkRow(b.title, b.url, b.added, async () => { await wisp.removeBookmark(b.url); render(); }));
    } else if (page === 'history') {
      clear.textContent = 'Verlauf löschen';
      clear.onclick = async () => { await wisp.clearHistory(); render(); };
      rows = (await wisp.history(q.value)).map((h) => linkRow(h.title, h.url, h.time, async () => { await wisp.removeHistory(h.url); render(); }));
    } else if (page === 'logins') {
      clear.textContent = 'Alle Logins löschen';
      clear.onclick = async () => { await wisp.pwClear(); render(); };
      rows = (await wisp.pwList(q.value)).map((l) => {
        const row = document.createElement('div');
        row.className = 'row';
        const main = document.createElement('div');
        main.className = 'main';
        const name = document.createElement('div');
        name.textContent = l.origin;
        const sub = document.createElement('div');
        sub.className = 'sub';
        sub.textContent = (l.username || '(ohne Benutzername)') + ' · Passwort verschlüsselt gespeichert';
        main.append(name, sub);
        row.append(main, btn('✕', async () => { await wisp.pwRemove(l.id); render(); }));
        return row;
      });
    } else {
      clear.textContent = 'Fertige entfernen';
      clear.onclick = async () => { await wisp.clearDownloads(); render(); };
      rows = (await wisp.downloads()).map((d) => {
        const row = document.createElement('div');
        row.className = 'row';
        const main = document.createElement('div');
        main.className = 'main';
        const name = document.createElement('div');
        name.textContent = d.filename;
        const sub = document.createElement('div');
        sub.className = 'sub';
        const stateText = { progressing: 'Lädt…', completed: 'Fertig', cancelled: 'Abgebrochen', interrupted: 'Fehlgeschlagen' }[d.state] ?? d.state;
        sub.textContent = `${stateText} · ${mb(d.received)}${d.total ? ' / ' + mb(d.total) : ''} · ${fmt(d.time)}`;
        main.append(name, sub);
        if (d.state === 'progressing') {
          const p = document.createElement('progress');
          p.max = d.total || 1; p.value = d.total ? d.received : 0;
          main.append(p);
          row.append(main, btn('Abbrechen', () => wisp.cancelDownload(d.id)));
        } else if (d.state === 'completed') {
          row.append(main, btn('Öffnen', () => wisp.openDownload(d.id)), btn('Im Ordner', () => wisp.showDownload(d.id)));
        } else row.append(main);
        return row;
      });
    }
    if (!rows.length) {
      const e = document.createElement('div');
      e.className = 'empty';
      e.textContent = 'Nichts vorhanden.';
      rows = [e];
    }
    list.replaceChildren(...rows);
    clearTimeout(timer);
    if (page === 'downloads') timer = window.setTimeout(render, 1000); // Fortschritt aktualisieren
  }

  const report = (r: { added?: number; skipped?: number; error?: string; canceled?: boolean }) => {
    if (r.canceled) return;
    $('importMsg').textContent = r.error ? `Fehler: ${r.error}` : `${r.added} neu, ${r.skipped} übersprungen (schon da oder ungültig).`;
    render();
  };
  void wisp.importSources().then((src) => {
    $('sources').replaceChildren(...src.map((x) => btn(x.label, async () => report(await wisp.importRun(x.id)))));
  });
  $('pwImport').onclick = async () => {
    const r = await wisp.pwImport();
    if (r.canceled) return;
    $('pwMsg').textContent = r.error ? `Fehler: ${r.error}` : `${r.added} neu, ${r.updated} aktualisiert. Lösche jetzt die CSV-Datei, sie enthält Klartext-Passwörter. Im Eingabefeld einer Seite: Rechtsklick > Anmelden als…`;
    render();
  };
  $('importFile').onclick = async () => report(await wisp.importFile());
  for (const b of document.querySelectorAll<HTMLButtonElement>('#nav button')) {
    b.onclick = () => { page = b.dataset.p as Page; location.hash = page; };
  }
  $('q').addEventListener('input', () => render());
  window.addEventListener('hashchange', () => { page = pageFromHash(); render(); });
  render();
})();
