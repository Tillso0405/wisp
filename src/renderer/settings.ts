type WispSettings = {
  hibernateMinutes: number; searchUrl: string; homepage: string; showMemory: boolean; adblock: boolean;
  restoreSession: boolean; httpsOnly: boolean; bookmarksBar: boolean; clearOnStart: boolean; checkUpdates: boolean;
  proxyEnabled: boolean; proxyUrl: string; proxyScope: 'all' | 'browsing' | 'ai'; showVpn: boolean; vpnApp: string;
  sidebarWidth: number; sidebarSide: 'left' | 'right'; lastAi: string;
  aiSites: { id: string; name: string; url: string }[]; theme: string; accent: string; customCss: string;
};
type WispPayload = {
  settings: WispSettings;
  themes: Record<string, { label: string; accent: string; bg: string }>;
  searchPresets: Record<string, string>;
  userData: string;
  version: string;
};
declare const wisp: { get(): Promise<WispPayload>; set(p: Partial<WispSettings>): Promise<WispPayload>; reset(): Promise<WispPayload>; clearPermissions(): Promise<boolean>;
  proxyAuthState(): Promise<{ user: string; hasPass: boolean; canEncrypt: boolean }>;
  proxyAuthSet(u: string, p: string): Promise<{ ok: boolean; error?: string }>;
  vpnInfo(): Promise<{ configured: string; found: string | null; detected: boolean }>;
  checkUpdate(): Promise<{ current: string; latest: string | null; error: string | null }>;
  clearData(): Promise<boolean>;
  defaultStatus(): Promise<{ platform: string; canRegister: boolean; registered: boolean; portable: boolean; appImage: boolean }>;
  defaultSet(): Promise<{ ok: boolean; message: string }>;
  defaultRemove(): Promise<boolean>;
  vpnChoose(): Promise<string | null>; vpnClear(): Promise<boolean> };

(async () => {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  let data = await wisp.get();
  let timer: number | undefined;

  const save = (patch: Partial<WispSettings>, rerender = false) => {
    clearTimeout(timer);
    timer = window.setTimeout(async () => {
      data = await wisp.set(patch);
      if (rerender) render();
    }, 250);
  };

  function render(): void {
    const s = data.settings;
    $('themes').replaceChildren(
      ...Object.entries(data.themes).map(([key, t]) => {
        const d = document.createElement('div');
        d.className = 'theme' + (s.theme === key ? ' sel' : '');
        d.style.background = t.bg;
        d.style.color = parseInt(t.bg.slice(1, 3), 16) * 0.299 + parseInt(t.bg.slice(3, 5), 16) * 0.587 + parseInt(t.bg.slice(5, 7), 16) * 0.114 > 150 ? '#1c1f24' : '#e6e8eb';
        d.textContent = t.label;
        const i = document.createElement('i');
        i.style.background = t.accent;
        d.append(i);
        d.onclick = () => { data.settings.theme = key; render(); save({ theme: key }); };
        return d;
      }),
    );
    const accent = $<HTMLInputElement>('accent');
    accent.value = s.accent || data.themes[s.theme]?.accent || '#6ea8fe';
    $<HTMLTextAreaElement>('customCss').value = s.customCss;

    const preset = $<HTMLSelectElement>('searchPreset');
    preset.replaceChildren(
      ...Object.entries(data.searchPresets).map(([n, u]) => new Option(n, u, false, u === s.searchUrl)),
      new Option('Eigene…', '', false, !Object.values(data.searchPresets).includes(s.searchUrl)),
    );
    $<HTMLInputElement>('searchUrl').value = s.searchUrl;
    $<HTMLInputElement>('homepage').value = s.homepage;
    $<HTMLSelectElement>('sidebarSide').value = s.sidebarSide;
    $<HTMLInputElement>('sidebarWidth').value = String(s.sidebarWidth);
    $('widthVal').textContent = String(s.sidebarWidth);
    $<HTMLInputElement>('hibernateMinutes').value = String(s.hibernateMinutes);
    $<HTMLInputElement>('adblock').checked = s.adblock;
    $<HTMLInputElement>('showMemory').checked = s.showMemory;
    $<HTMLInputElement>('httpsOnly').checked = s.httpsOnly;
    $<HTMLInputElement>('bookmarksBar').checked = s.bookmarksBar;
    $<HTMLInputElement>('clearOnStart').checked = s.clearOnStart;
    $<HTMLInputElement>('restoreSession').checked = s.restoreSession;
    $<HTMLInputElement>('checkUpdates').checked = s.checkUpdates;
    $<HTMLInputElement>('showVpn').checked = s.showVpn;
    $<HTMLInputElement>('proxyEnabled').checked = s.proxyEnabled;
    $<HTMLInputElement>('proxyUrl').value = s.proxyUrl;
    $<HTMLSelectElement>('proxyScope').value = s.proxyScope;
    void wisp.vpnInfo().then((v) => { $('vpnPath').textContent = v.configured || v.found || 'nicht gefunden'; });
    void wisp.proxyAuthState().then((a) => {
      $<HTMLInputElement>('proxyUser').value = a.user;
      $<HTMLInputElement>('proxyPass').placeholder = a.hasPass ? '(gespeichert)' : '';
    });
    $('path').textContent = `Wisp ${data.version} · Daten: ${data.userData}`;
    renderSites();
  }

  function renderSites(): void {
    const sites = data.settings.aiSites;
    $('sites').replaceChildren(
      ...sites.map((site, i) => {
        const row = document.createElement('div');
        row.className = 'site';
        const name = document.createElement('input');
        name.type = 'text'; name.value = site.name; name.placeholder = 'Name';
        const url = document.createElement('input');
        url.type = 'text'; url.value = site.url; url.placeholder = 'https://…'; url.spellcheck = false;
        const commit = () => { sites[i] = { ...site, name: name.value, url: url.value }; save({ aiSites: sites }); };
        name.oninput = commit; url.oninput = commit;
        const del = document.createElement('button');
        del.textContent = '✕';
        del.onclick = () => { sites.splice(i, 1); save({ aiSites: sites }, true); renderSites(); };
        row.append(name, url, del);
        return row;
      }),
    );
  }

  $('addSite').onclick = () => {
    if (data.settings.aiSites.length >= 6) return;
    data.settings.aiSites.push({ id: 's' + Date.now().toString(36), name: 'Neu', url: 'https://' });
    renderSites();
  };
  $('accent').oninput = (e) => save({ accent: (e.target as HTMLInputElement).value });
  $('accentReset').onclick = () => save({ accent: '' }, true);
  $('customCss').oninput = (e) => save({ customCss: (e.target as HTMLTextAreaElement).value });
  $('searchPreset').onchange = (e) => { const v = (e.target as HTMLSelectElement).value; if (v) save({ searchUrl: v }, true); };
  $('searchUrl').oninput = (e) => save({ searchUrl: (e.target as HTMLInputElement).value });
  $('homepage').oninput = (e) => save({ homepage: (e.target as HTMLInputElement).value });
  $('sidebarSide').onchange = (e) => save({ sidebarSide: (e.target as HTMLSelectElement).value as 'left' | 'right' });
  $('sidebarWidth').oninput = (e) => { const v = Number((e.target as HTMLInputElement).value); $('widthVal').textContent = String(v); save({ sidebarWidth: v }); };
  $('hibernateMinutes').oninput = (e) => save({ hibernateMinutes: Number((e.target as HTMLInputElement).value) });
  $('adblock').onchange = (e) => save({ adblock: (e.target as HTMLInputElement).checked });
  $('showMemory').onchange = (e) => save({ showMemory: (e.target as HTMLInputElement).checked });
  for (const k of ['httpsOnly', 'bookmarksBar', 'clearOnStart', 'restoreSession', 'checkUpdates'] as const) {
    $(k).onchange = (e) => save({ [k]: (e.target as HTMLInputElement).checked });
  }
  $('clearPerms').onclick = async () => { await wisp.clearPermissions(); $('clearPerms').textContent = 'Gelöscht ✓'; };
  void wisp.defaultStatus().then((d) => {
    ($('defSet') as HTMLButtonElement).disabled = !d.canRegister;
    ($('defRemove') as HTMLButtonElement).hidden = d.platform !== 'win32' || !d.registered;
    $('defMsg').textContent = d.canRegister ? (d.registered ? 'Wisp ist in Windows als Browser eingetragen.' : '') : 'Nur in der installierten oder portablen Version möglich.';
    if (d.portable) $('defMsg').textContent += ' Portable: die Datei darf danach nicht verschoben werden.';
    if (d.appImage) $('defMsg').textContent = 'Die AppImage kann das nicht. Installiere die .deb.';
  });
  $('defSet').onclick = async () => { $('defMsg').textContent = (await wisp.defaultSet()).message; };
  $('defRemove').onclick = async () => { await wisp.defaultRemove(); $('defMsg').textContent = 'Eintrag entfernt.'; ($('defRemove') as HTMLButtonElement).hidden = true; };
  $('clearNow').onclick = async () => { $('clearMsg').textContent = (await wisp.clearData()) ? 'Gelöscht.' : ''; };
  $('checkNow').onclick = async () => {
    $('updMsg').textContent = 'Suche…';
    const r = await wisp.checkUpdate();
    $('updMsg').textContent = r.error ? `Nicht möglich: ${r.error}` : r.latest ? `Neue Version ${r.latest} verfügbar (Knopf in der Leiste).` : `Wisp ${r.current} ist aktuell.`;
  };
  $('showVpn').onchange = (e) => save({ showVpn: (e.target as HTMLInputElement).checked });
  $('proxyEnabled').onchange = (e) => save({ proxyEnabled: (e.target as HTMLInputElement).checked }, true);
  // Erst beim Verlassen des Feldes speichern, damit halb getippte Adressen nicht sofort aktiv werden
  $('proxyUrl').onchange = async (e) => {
    const v = (e.target as HTMLInputElement).value.trim();
    data = await wisp.set({ proxyUrl: v });
    $('proxyMsg').textContent = !v || data.settings.proxyUrl ? '' : 'Ungültige Adresse. Erlaubt: http://, https://, socks4://, socks5:// mit Host und Port, ohne Benutzername.';
    render();
  };
  $('proxyScope').onchange = (e) => save({ proxyScope: (e.target as HTMLSelectElement).value as 'all' | 'browsing' | 'ai' });
  $('proxyAuthSave').onclick = async () => {
    const r = await wisp.proxyAuthSet($<HTMLInputElement>('proxyUser').value, $<HTMLInputElement>('proxyPass').value);
    $('proxyMsg').textContent = r.ok ? 'Zugangsdaten gespeichert.' : (r.error ?? 'Fehler');
    $<HTMLInputElement>('proxyPass').value = '';
    render();
  };
  $('vpnChoose').onclick = async () => { await wisp.vpnChoose(); render(); };
  $('vpnClear').onclick = async () => { await wisp.vpnClear(); render(); };
  $('reset').onclick = async () => { data = await wisp.reset(); render(); };

  render();
})();
