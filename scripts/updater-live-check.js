// Manueller Test des Download- und Prüfpfads gegen das echte GitHub-Release (installiert nichts).
// Aufruf: npx electron scripts/updater-live-check.js
const { app, net } = require('electron');
const fs = require('fs');
const { pickAsset, downloadUpdate, parseDigest } = require('../dist/main/updater');
app.whenReady().then(async () => {
  try {
    const res = await net.fetch('https://api.github.com/repos/Tillso0405/wisp/releases/latest', { headers: { 'User-Agent': 'Wisp-live-check' } });
    const j = await res.json();
    console.log('release', j.tag_name, j.assets.map((a) => `${a.name} digest=${a.digest ? 'ja' : 'nein'}`).join(', '));
    const a = pickAsset('appimage', j.assets) || pickAsset('msi', j.assets);
    if (!a || !a.sha256) throw new Error('kein Asset mit Digest');
    console.log('lade', a.name, a.size, 'Bytes');
    let last = -1;
    const file = await downloadUpdate(a, (f) => { const p = Math.floor(f * 10); if (p !== last) { last = p; process.stdout.write(`${p * 10}% `); } });
    console.log('\nOK, geprüft:', file, fs.statSync(file).size);
    fs.rmSync(file, { force: true });
    // Gegenprobe: falscher Digest muss scheitern und die Datei löschen
    try { await downloadUpdate({ ...a, sha256: '0'.repeat(64) }, () => {}); console.log('FEHLER: falscher Digest wurde akzeptiert'); process.exitCode = 1; }
    catch (e) { console.log('Gegenprobe OK:', e.message); }
  } catch (e) { console.error('FEHLER', e); process.exitCode = 1; }
  app.quit();
});
