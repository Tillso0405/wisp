type WelcomeSettings = { theme: string; searchUrl: string; adblock: boolean; httpsOnly: boolean; aiSites: { name: string }[] };
type WelcomeData = {
  settings: WelcomeSettings;
  themes: Record<string, { label: string; accent: string; bg: string }>;
  searchPresets: Record<string, string>;
  version: string;
};
type WelcomeApi = {
  get(): Promise<WelcomeData>;
  set(p: Record<string, unknown>): Promise<WelcomeData>;
  welcomeDone(): Promise<boolean>;
  openSettings(): Promise<boolean>;
};

(async () => {
  const wisp = (globalThis as unknown as { wisp: WelcomeApi }).wisp;
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  let data = await wisp.get();

  function render(): void {
    const s = data.settings;
    $('ver').textContent = 'v' + data.version;
    $('aiNames').textContent = s.aiSites.map((a) => a.name).join(', ') || 'deinem KI-Dienst';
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
        d.onclick = async () => { data = await wisp.set({ theme: key }); render(); };
        return d;
      }),
    );
    const sel = $<HTMLSelectElement>('searchPreset');
    sel.replaceChildren(...Object.entries(data.searchPresets).map(([n, u]) => new Option(n, u, false, u === s.searchUrl)));
    $<HTMLInputElement>('adblock').checked = s.adblock;
    $<HTMLInputElement>('httpsOnly').checked = s.httpsOnly;
  }

  $('searchPreset').onchange = async (e) => { data = await wisp.set({ searchUrl: (e.target as HTMLSelectElement).value }); };
  $('adblock').onchange = async (e) => { data = await wisp.set({ adblock: (e.target as HTMLInputElement).checked }); };
  $('httpsOnly').onchange = async (e) => { data = await wisp.set({ httpsOnly: (e.target as HTMLInputElement).checked }); };
  $('done').onclick = () => { void wisp.welcomeDone(); };
  $('more').onclick = () => { void wisp.openSettings(); };
  render();
})();
