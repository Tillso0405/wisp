(() => {
  const q = new URLSearchParams(location.search);
  const crash = q.get('type') === 'crash';
  const url = q.get('url') ?? '';
  document.getElementById('title')!.textContent = crash ? 'Die Seite ist abgestürzt' : 'Diese Seite ist nicht erreichbar';
  document.getElementById('url')!.textContent = url;
  document.getElementById('code')!.textContent = crash ? `Grund: ${q.get('code')}` : `${q.get('desc') ?? ''} (${q.get('code') ?? ''})`;
  document.title = crash ? 'Seite abgestürzt' : 'Seite nicht erreichbar';
  document.getElementById('retry')!.onclick = () => {
    if (/^https?:\/\//i.test(url)) location.href = url; // nur Web-URLs, nie javascript:/file:
  };
})();
