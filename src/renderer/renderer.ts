type UiCommand = import('../shared').UiCommand;
type UiState = import('../shared').UiState;

declare const api: {
  send(cmd: UiCommand): void;
  ready(): void;
  onState(cb: (s: UiState) => void): void;
  onTheme(cb: (css: string) => void): void;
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
  url.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') send({ type: 'navigate', input: url.value });
    if (e.key === 'Escape' && last) { url.value = last.url; url.blur(); }
  });
  url.addEventListener('focus', () => url.select());

  function renderTabs(s: UiState): void {
    tablist.replaceChildren(
      ...s.tabs.map((t) => {
        const el = document.createElement('div');
        el.className = 'tab' + (t.id === s.activeId ? ' active' : '') + (t.discarded ? ' discarded' : '');
        el.title = t.title + (t.discarded ? ' (schläft)' : '');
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
        el.append(title, x);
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
