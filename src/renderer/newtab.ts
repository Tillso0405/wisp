(() => {
  const box = document.getElementById('tiles') as HTMLElement;
  (globalThis as unknown as { renderTiles: (t: { title: string; url: string }[]) => void }).renderTiles = (tiles) => {
    box.replaceChildren(...tiles.map((t) => {
      const a = document.createElement('a');
      a.href = t.url;
      let host = t.url;
      try { host = new URL(t.url).hostname.replace(/^www\./, ''); } catch { /* bleibt */ }
      const ic = document.createElement('div');
      ic.className = 'ic';
      ic.textContent = (t.title || host).trim().charAt(0).toUpperCase() || '•';
      const name = document.createElement('div');
      name.className = 't';
      name.textContent = t.title || host;
      a.append(ic, name);
      return a;
    }));
  };
})();
