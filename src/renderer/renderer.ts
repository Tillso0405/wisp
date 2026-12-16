type UiCommand = import('../shared').UiCommand;
type UiState = import('../shared').UiState;

declare const api: {
  send(cmd: UiCommand): void;
  ready(): void;
  onState(cb: (s: UiState) => void): void;
  onTheme(cb: (css: string) => void): void;
  suggest(q: string): Promise<{ url: string; title: string; kind: 'bookmark' | 'history' }[]>;
  onFindResult(cb: (active: number, total: number) => void): void;
  onFindOpen(cb: () => void): void;
  onFocusUrl(cb: () => void): void;
};

(() => {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const tablist = $('tablist');
  const url = $<HTMLInputElement>('url');
  let last: UiState | null = null;

  const send = (cmd: UiCommand) => api.send(cmd);
  $('newtab').onclick = () => send({ type: 'newTab' });
  $('back').onclick = () => send({ type: 'back' });
  $('fwd').onclick = () => send({ type: 'forward' });
  $('reload').onclick = () => send({ type: 'reload' });
  $('adblock').onclick = () => send({ type: 'toggleAdblock' });
  $('sleep').onclick = () => send({ type: 'sleepSidebar' });
  $('sidebar').onclick = () => send({ type: 'toggleSidebar' });
  $('settings').onclick = () => send({ type: 'settings' });
  $('library').onclick = () => send({ type: 'openLibrary', page: 'bookmarks' });
  $('star').onclick = () => send({ type: 'bookmark' });
  $('dl').onclick = () => send({ type: 'openLibrary', page: 'downloads' });
  $('vpn').onclick = () => send({ type: 'vpn' });
  $('upd').onclick = () => send({ type: 'openUpdate' });

  // ---- Suche auf der Seite ----
  const findInput = $<HTMLInputElement>('findInput');
  const doFind = (forward: boolean, next: boolean) => send({ type: 'find', text: findInput.value, forward, next });
  findInput.addEventListener('input', () => { $('findCount').textContent = ''; doFind(true, false); });
  findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doFind(!e.shiftKey, true);
    if (e.key === 'Escape') send({ type: 'findClose' });
  });
  $('findNext').onclick = () => doFind(true, true);
  $('findPrev').onclick = () => doFind(false, true);
  $('findClose').onclick = () => send({ type: 'findClose' });
  api.onFindOpen(() => { findInput.focus(); findInput.select(); });
  api.onFindResult((a, t) => { $('findCount').textContent = t ? `${a} / ${t}` : 'Keine Treffer'; });

  // ---- Adressvorschläge (Lesezeichen + Verlauf) ----
  const sugg = $('sugg');
  let items: { url: string; title: string; kind: string }[] = [];
  let sel = -1;
  let suggTimer: number | undefined;
  const hideSugg = () => { items = []; sel = -1; sugg.hidden = true; send({ type: 'overlay', height: 0 }); };
  const renderSugg = () => {
    if (!items.length) return hideSugg();
    const r = url.getBoundingClientRect();
    sugg.style.left = r.left + 'px';
    sugg.style.width = r.width + 'px';
    sugg.replaceChildren(...items.map((it, i) => {
      const row = document.createElement('div');
      row.className = 'sg' + (i === sel ? ' sel' : '');
      const k = document.createElement('span'); k.className = 'k'; k.textContent = it.kind === 'bookmark' ? '★' : '🕘';
      const t = document.createElement('span'); t.className = 't'; t.textContent = it.title;
      const u = document.createElement('span'); u.className = 'u'; u.textContent = it.url;
      row.append(k, t, u);
      row.onmousedown = (e) => { e.preventDefault(); hideSugg(); send({ type: 'navigate', input: it.url }); };
      return row;
    }));
    sugg.hidden = false;
    send({ type: 'overlay', height: sugg.offsetHeight + 6 });
  };
  url.addEventListener('input', () => {
    clearTimeout(suggTimer);
    suggTimer = window.setTimeout(async () => {
      const q = url.value;
      if (document.activeElement !== url || q.length < 2) return hideSugg();
      items = await api.suggest(q);
      sel = -1;
      renderSugg();
    }, 90);
  });
  url.addEventListener('blur', () => setTimeout(hideSugg, 120));
  url.addEventListener('keydown', (e) => {
    if (items.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const n = items.length + 1; // Positionen: -1 (keine) bis items.length-1
      sel = ((sel + 1 + (e.key === 'ArrowDown' ? 1 : -1) + n) % n) - 1;
      renderSugg();
      return;
    }
    if (e.key === 'Enter') {
      const target = sel >= 0 ? items[sel].url : url.value;
      hideSugg();
      send({ type: 'navigate', input: target });
    }
    if (e.key === 'Escape') {
      if (items.length) return hideSugg();
      if (last) { url.value = last.url; url.blur(); }
    }
  });
  url.addEventListener('focus', () => url.select());

  function renderTabs(s: UiState): void {
    tablist.replaceChildren(
      ...s.tabs.map((t) => {
        const el = document.createElement('div');
        el.className = 'tab' + (t.pinned ? ' pinned' : '') + (t.id === s.activeId ? ' active' : '') + (t.discarded ? ' discarded' : '');
        el.title = t.title + (t.discarded ? ' (schläft)' : '');
        el.oncontextmenu = (e) => { e.preventDefault(); send({ type: 'tabMenu', id: t.id }); };
        el.onmousedown = (e) => {
          if (e.button === 1) send({ type: 'closeTab', id: t.id });
          else if (e.button === 0) send({ type: 'switchTab', id: t.id });
        };
        if (t.loading) {
          const d = document.createElement('span');
          d.className = 'dot';
          el.append(d);
        } else if (t.favicon) {
          const img = document.createElement('img');
          img.src = t.favicon;
          img.onerror = () => img.remove();
          el.append(img);
        }
        const title = document.createElement('span');
        title.className = 'title';
        title.textContent = t.title || 'Neuer Tab';
        const x = document.createElement('span');
        x.className = 'x';
        x.textContent = '×';
        x.onmousedown = (e) => { e.stopPropagation(); if (e.button === 0) send({ type: 'closeTab', id: t.id }); };
        if (t.pinned) {
          if (!t.favicon && !t.loading) { const l = document.createElement('span'); l.textContent = (t.title || '•').trim().charAt(0).toUpperCase(); el.append(l); }
        } else el.append(title, x);
        return el;
      }),
    );
  }

  function render(s: UiState): void {
    last = s;
    renderTabs(s);
    if (document.activeElement !== url) url.value = s.url;
    ($('back') as HTMLButtonElement).disabled = !s.canGoBack;
    ($('fwd') as HTMLButtonElement).disabled = !s.canGoForward;
    $('reload').textContent = s.loading ? '✕' : '↻';
    const ab = $('adblock');
    ab.className = !s.adblock.enabled ? 'off' : s.adblock.ready ? '' : 'pending';
    $('blocked').textContent = s.adblock.enabled ? String(s.adblock.blocked) : 'aus';
    ab.title = `Adblocker ${s.adblock.enabled ? (s.adblock.ready ? 'aktiv' : 'lädt Filterlisten…') : 'aus'} – ${s.adblock.blocked} auf dieser Seite, ${s.adblock.blockedTotal} gesamt (Strg+Shift+A)`;
    $('ais').replaceChildren(
      ...s.sidebar.sites.map((site, i) => {
        const b = document.createElement('button');
        b.className = 'ai' + (s.sidebar.open && s.sidebar.active === site.id ? ' on' : '') + (s.sidebar.loaded[site.id] ? ' loaded' : '');
        b.textContent = site.name;
        b.title = site.name + (i < 2 ? ` (Strg+Shift+${i === 0 ? 'C' : 'G'})` : '');
        b.onclick = () => send({ type: 'openAi', which: site.id });
        return b;
      }),
    );
    $('sidebar').className = s.sidebar.open ? 'on' : '';
    $('star').textContent = s.bookmarked ? '★' : '☆';
    $('star').className = s.bookmarked ? 'on' : '';
    $('find').hidden = !s.findOpen;
    const bm = $('bmbar');
    bm.hidden = !s.bookmarksBar.show;
    if (s.bookmarksBar.show) {
      const key = JSON.stringify(s.bookmarksBar.items);
      if (bm.dataset.k !== key) {
        bm.dataset.k = key;
        bm.replaceChildren(...s.bookmarksBar.items.map((b) => {
          const el = document.createElement('button');
          el.textContent = b.title || b.url;
          el.title = b.url;
          el.onclick = () => send({ type: 'navigate', input: b.url });
          return el;
        }));
      }
    }
    $('dl').hidden = s.downloads.active === 0;
    $('dl').textContent = '⬇ ' + s.downloads.active;
    const vpn = $('vpn');
    vpn.hidden = !s.vpn.show;
    vpn.className = s.vpn.detected || s.vpn.proxy ? 'on' : '';
    vpn.title = [
      s.vpn.detected ? 'Proton-VPN-Adapter erkannt: VPN scheint aktiv.' : 'Kein Proton-VPN-Adapter erkannt.',
      s.vpn.proxy ? 'Proxy ist eingeschaltet.' : '',
      s.vpn.appFound ? 'Klick: Proton-VPN-App öffnen.' : 'Klick: Proton-VPN-Download öffnen (App nicht gefunden).',
    ].filter(Boolean).join(' ');
    const upd = $('upd');
    upd.hidden = !s.update;
    if (s.update) {
      const u = s.update;
      upd.textContent = u.progress !== null ? `⬇ ${Math.round(u.progress * 100)}%` : u.error ? '⚠ Update' : '⬆ v' + u.version;
      upd.title = u.progress !== null ? 'Update wird geladen…' : u.error ? `Update fehlgeschlagen: ${u.error}. Klick: erneut versuchen.` : `Wisp ${u.version} ist verfügbar. Klick: ${u.mode === 'manual' ? 'Release-Seite öffnen' : 'installieren'}.`;
    }
    const mem = $('mem');
    mem.hidden = !s.showMemory;
    mem.textContent = s.memoryMB ? `${s.memoryMB} MB` : '';
  }

  const themeStyle = document.createElement('style');
  document.head.append(themeStyle);
  api.onTheme((css) => { themeStyle.textContent = css; });
  api.onState(render);
  api.onFocusUrl(() => { url.focus(); url.select(); });
  api.ready();
})();
