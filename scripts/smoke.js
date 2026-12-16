// End-to-End-Smoke-Test: startet die gebaute App mit isoliertem Profil und prüft Kernfunktionen per DevTools-Protokoll.
// Aufruf: npm run smoke   (vorher: npm run build)
const { spawn, execSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const electron = require('electron');
const root = path.join(__dirname, '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wisp-smoke-profile-'));
const dls = fs.mkdtempSync(path.join(os.tmpdir(), 'wisp-smoke-dl-'));
const importRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wisp-smoke-import-'));
fs.mkdirSync(path.join(importRoot, 'Default'));
fs.writeFileSync(path.join(importRoot, 'Default', 'Bookmarks'), JSON.stringify({ roots: { bookmark_bar: { children: [{ type: 'url', name: 'Imp A', url: 'https://imp-a.example/' }, { type: 'url', name: 'Imp B', url: 'https://imp-b.example/' }, { type: 'url', name: 'Evil', url: 'javascript:1' }] } } }));
const PORT = 9300 + Math.floor(Math.random() * 500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
async function waitFor(fn, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch {} await sleep(200); } return null; }
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + extra}`); if (!ok) failed++; };

const server = http.createServer((req, res) => {
  if (req.url === '/dl') { res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="smoke.txt"' }); return res.end('x'.repeat(2048)); }
  if (req.url === '/ai') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<title>Fake AI</title><textarea id=t></textarea>'); }
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(`<title>Smoke Page ${req.url}</title><body><p>wisp banana wisp banana</p><a id=d href="/dl">dl</a></body>`);
});

// Test-Proxy: protokolliert Anfragen, verlangt optional Anmeldung (407)
const proxyLog = []; let proxyAuthExpected = null;
const proxy = http.createServer((req, res) => {
  proxyLog.push(req.url);
  if (proxyAuthExpected && req.headers['proxy-authorization'] !== proxyAuthExpected) { res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="t"' }); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<title>ProxyOK</title>ok');
});

let child;
const launch = () => {
  const args = [root, `--remote-debugging-port=${PORT}`];
  if (process.env.WISP_NO_SANDBOX) args.push('--no-sandbox'); // CI unter Linux: kein SUID-Sandbox-Helper
  child = spawn(electron, args, { env: { ...process.env, WISP_PROFILE: profile, WISP_DOWNLOADS: dls, WISP_IMPORT_ROOT: importRoot }, stdio: ['ignore', 'ignore', process.env.CI ? 'inherit' : 'ignore'] });
};
const targets = async () => (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json());
async function waitTarget(match, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const t = (await targets()).find(match); if (t) return t; } catch {} await sleep(250); }
  throw new Error('target timeout');
}
async function conn(match) {
  const t = await waitTarget(match);
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pend = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); pend.get(d.id)?.(d); };
  return (expr) => new Promise((r) => { const i = ++id; const to = setTimeout(() => r(undefined), 10000); pend.set(i, (d) => { clearTimeout(to); r(d.result?.result?.value); }); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } })); });
}
const killApp = () => {
  try {
    if (process.platform === 'win32') execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: 'ignore' });
    else child.kill('SIGKILL');
  } catch {}
};

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  launch();
  let ui = await conn((t) => t.url.endsWith('index.html'));
  const nav = async (u) => { await ui(`(()=>{const i=document.getElementById('url');i.value=${JSON.stringify(u)};i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))})()`); await sleep(400); };
  const tabTitles = async () => { try { return JSON.parse(await ui(`JSON.stringify([...document.querySelectorAll('.tab')].map(e=>e.title))`)); } catch { return []; } };

  for (let i = 0; i < 60 && (await tabTitles()).length < 2; i++) await sleep(250); // auf ersten State warten
  const t0 = await tabTitles();
  check('Willkommensseite beim ersten Start', t0.some((t) => /Willkommen/.test(t)), JSON.stringify(t0));
  const wel = await conn((t) => t.url.includes('welcome.html'));
  check('Willkommensseite hat Designauswahl', (await wel(`document.querySelectorAll('.theme').length`)) >= 5);
  wel(`wisp.welcomeDone()`); // schließt die Seite selbst, daher nicht auf die Antwort warten
  await waitFor(async () => (await tabTitles()).length === 1);
  check('Willkommen schließt sich, ein Tab bleibt', (await tabTitles()).length === 1, JSON.stringify(await tabTitles()));
  check('VPN-Knopf ist sichtbar', (await ui(`!document.getElementById('vpn').hidden`)) === true);

  await nav(base + '/');
  await waitFor(async () => (await tabTitles())[0]?.startsWith('Smoke Page'));
  check('Navigation (Titel)', (await tabTitles())[0].startsWith('Smoke Page'), JSON.stringify(await tabTitles()));

  // Verlauf + Vorschläge
  const sug = await ui(`api.suggest('smoke').then(r=>JSON.stringify(r))`);
  check('Verlauf liefert Adress-Vorschlag', JSON.parse(sug).some((s) => s.kind === 'history' && s.url.startsWith(base)), sug);

  // Lesezeichen
  await ui(`document.getElementById('star').click()`);
  await waitFor(async () => (await ui(`document.getElementById('star').className`)) === 'on');
  check('Lesezeichen-Stern aktiv', (await ui(`document.getElementById('star').className`)) === 'on');
  const sug2 = JSON.parse(await ui(`api.suggest('smoke').then(r=>JSON.stringify(r))`));
  check('Lesezeichen erscheint zuerst in Vorschlägen', sug2[0]?.kind === 'bookmark');

  // Suche auf der Seite
  await ui(`api.send({type:'findOpen'})`); await sleep(500);
  check('Suchleiste sichtbar', (await ui(`!document.getElementById('find').hidden`)) === true);
  await ui(`(()=>{const f=document.getElementById('findInput');f.value='banana';f.dispatchEvent(new Event('input'))})()`); 
  await waitFor(async () => /\d+ \/ \d+/.test(await ui(`document.getElementById('findCount').textContent`)));
  const cnt = await ui(`document.getElementById('findCount').textContent`);
  check('Treffer auf der Seite gezählt', /\d+ \/ 2/.test(cnt), cnt);
  await ui(`api.send({type:'findClose'})`); await sleep(300);

  // Download (in temporäres Verzeichnis)
  await ui(`api.send({type:'newTab'})`); await sleep(500);
  await nav(base + '/dl');
  await waitFor(() => fs.existsSync(path.join(dls, 'smoke.txt')) && fs.statSync(path.join(dls, 'smoke.txt')).size === 2048);
  check('Download-Datei gespeichert', fs.existsSync(path.join(dls, 'smoke.txt')));
  await ui(`api.send({type:'openLibrary',page:'downloads'})`); await sleep(2000);
  const lib = await conn((t) => t.url.includes('library.html'));
  const dlList = await lib(`wisp.downloads().then(d=>JSON.stringify(d.map(x=>[x.filename,x.state])))`);
  check('Bibliothek zeigt Download', dlList.includes('smoke.txt') && dlList.includes('completed'), dlList);
  const hist = await lib(`wisp.history('').then(h=>h.length)`);
  check('Bibliothek zeigt Verlauf', hist >= 1, String(hist));

  // Lesezeichen-Import aus Test-Profil (Chrome-Format)
  const srcs = JSON.parse(await lib(`wisp.importSources().then(s=>JSON.stringify(s))`));
  check('Import findet Test-Browser-Profil', srcs.length === 1 && srcs[0].id === 'Test|Default', JSON.stringify(srcs));
  const imp1 = JSON.parse(await lib(`wisp.importRun('Test|Default').then(r=>JSON.stringify(r))`));
  check('Import fügt 2 Lesezeichen hinzu (javascript: wird verworfen)', imp1.added === 2, JSON.stringify(imp1));
  const imp2 = JSON.parse(await lib(`wisp.importRun('Test|Default').then(r=>JSON.stringify(r))`));
  check('Zweiter Import erzeugt keine Duplikate', imp2.added === 0, JSON.stringify(imp2));

  const pwl = JSON.parse(await lib(`wisp.pwList('').then(r=>JSON.stringify(r))`));
  check('Login-Liste ist erreichbar (leer)', Array.isArray(pwl) && pwl.length === 0, JSON.stringify(pwl));

  // Tab anheften (Tab-IDs sind nicht im DOM: alle durchprobieren, nicht vorhandene werden ignoriert)
  for (let id = 1; id < 40; id++) await ui(`api.send({type:'pinTab',id:${id}})`);
  const pinned = await waitFor(async () => (await ui(`document.querySelectorAll('.tab.pinned').length`)) > 0 ? true : null, 5000);
  check('Tabs lassen sich anheften', !!pinned);
  for (let id = 1; id < 40; id++) await ui(`api.send({type:'pinTab',id:${id}})`); // wieder lösen, sonst stimmt die Sitzungs-Prüfung nicht
  const unpinned = await waitFor(async () => (await ui(`document.querySelectorAll('.tab.pinned').length`)) === 0 ? true : null, 5000);
  check('Tabs lassen sich wieder lösen', !!unpinned);

  // Lesezeichen-Leiste
  await ui(`api.send({type:'toggleBookmarksBar'})`);
  const bar = await waitFor(async () => { const r = JSON.parse(await ui(`JSON.stringify({h:document.getElementById('bmbar').hidden,t:[...document.querySelectorAll('#bmbar button')].map(b=>b.textContent)})`)); return !r.h && r.t.includes('Imp A') ? r : null; }, 8000);
  check('Lesezeichen-Leiste zeigt importierte Lesezeichen', !!bar, JSON.stringify(bar));
  await ui(`api.send({type:'toggleBookmarksBar'})`);

  // Neue-Tab-Seite mit Kacheln aus den Lesezeichen
  await ui(`api.send({type:'newTab'})`);
  const nt = await conn((t) => t.url.includes('newtab.html'));
  const tiles = await waitFor(async () => { const r = JSON.parse(await nt(`JSON.stringify([...document.querySelectorAll('#tiles a')].map(a=>a.textContent))`)); return r.length ? r : null; }, 8000);
  check('Neue-Tab-Seite zeigt Lesezeichen-Kacheln', !!tiles && tiles.some((x) => x.includes('Imp')), JSON.stringify(tiles));

  // wisp://-Adressen
  await nav('wisp://history');
  await waitFor(async () => (await tabTitles()).some((t) => /Bibliothek/.test(t)));
  check('wisp://history öffnet die Bibliothek', (await tabTitles()).some((t) => /Bibliothek/.test(t)));

  // Fehlerseite
  await ui(`api.send({type:'newTab'})`); await sleep(500);
  await nav('http://127.0.0.1:1/');
  await waitFor(async () => (await tabTitles()).some((t) => /nicht erreichbar/i.test(t)));
  const titles = await tabTitles();
  check('Fehlerseite bei nicht erreichbarem Server', titles.some((t) => /nicht erreichbar/i.test(t)), JSON.stringify(titles));

  // Sicherheit: fremde Seiten dürfen die interne API nicht nutzen
  const page = await conn((t) => t.url.startsWith(base) && t.type === 'page').catch(() => null);
  if (page) check('Normale Webseite hat keine interne API', (await page(`typeof wisp`)) === 'undefined');

  // Einstellungsseite für die folgenden Tests
  await ui(`api.send({type:'openSettings'})`);
  const st = await conn((t) => t.url.includes('settings.html'));
  await waitFor(async () => (await st('typeof wisp')) === 'object'); // Preload bereit
  const ds = JSON.parse(await st(`wisp.defaultStatus().then(d=>JSON.stringify(d))`));
  check('Standardbrowser-Status lesbar', typeof ds.platform === 'string' && typeof ds.canRegister === 'boolean', JSON.stringify(ds));

  // KI-Aktion: Seitentext landet im Eingabefeld der (Test-)KI-Seite, wird nie automatisch gesendet
  await st(`wisp.set({aiSites:[{id:'t',name:'TestKI',url:'${base}/ai'}],lastAi:'t'}).then(d=>d.settings.lastAi)`);
  await ui(`api.send({type:'newTab'})`); await sleep(400);
  await nav(base + '/');
  await waitFor(async () => (await tabTitles()).some((t) => t.startsWith('Smoke Page')));
  await ui(`api.send({type:'askAi',kind:'summarize'})`);
  const aiPage = await conn((t) => t.url.endsWith('/ai'));
  const aiVal = await waitFor(async () => { const v = await aiPage(`document.getElementById('t').value`); return v && v.includes('wisp banana') ? v : null; }, 20000);
  check('KI-Aktion setzt Seitentext ins Eingabefeld', !!aiVal && aiVal.includes('Fasse diese Webseite') && aiVal.includes('Smoke Page'), String(aiVal));
  await ui(`api.send({type:'toggleSidebar'})`);

  // Link von außen: zweiter Start mit URL öffnet einen Tab in der laufenden Instanz
  const second = spawn(electron, [root, base + '/viaarg', ...(process.env.WISP_NO_SANDBOX ? ['--no-sandbox'] : [])], { env: { ...process.env, WISP_PROFILE: profile }, stdio: 'ignore' });
  await waitFor(async () => (await tabTitles()).some((t) => t.includes('/viaarg')));
  check('Link von außen öffnet Tab in laufender Instanz', (await tabTitles()).some((t) => t.includes('/viaarg')), JSON.stringify(await tabTitles()));
  try { second.kill(); } catch {}

  // Proxy (ohne und mit Anmeldung)
  const pport = proxy.address().port;
  const setProxy = (on) => st(`wisp.set({proxyUrl:'http://127.0.0.1:${pport}',proxyEnabled:${on},proxyScope:'browsing'}).then(d=>d.settings.proxyEnabled)`);
  check('Proxy lässt sich einschalten', (await setProxy(true)) === true);
  await ui(`api.send({type:'newTab'})`); await sleep(400);
  await nav('http://wisp-proxy-test.invalid/hello');
  await waitFor(async () => (await tabTitles()).some((t) => t === 'ProxyOK'));
  check('Anfrage läuft über den Proxy', (await tabTitles()).some((t) => t === 'ProxyOK') && proxyLog.some((u) => u.includes('wisp-proxy-test.invalid')), JSON.stringify({ titles: await tabTitles(), proxyLog }));
  const authState = await st(`wisp.proxyAuthState().then(a=>a.canEncrypt)`);
  if (authState) {
    proxyAuthExpected = 'Basic ' + Buffer.from('smoke:geheim').toString('base64'); proxyLog.length = 0;
    await st(`wisp.proxyAuthSet('smoke','geheim')`);
    await ui(`api.send({type:'newTab'})`); await sleep(400);
    await nav('http://wisp-proxy-auth.invalid/x');
    await waitFor(async () => proxyLog.length >= 2);
    const stored = fs.readFileSync(path.join(profile, 'proxy-auth.json'), 'utf8');
    check('Proxy-Anmeldung funktioniert, Passwort liegt nicht im Klartext', proxyLog.length >= 2 && !stored.includes('geheim'), stored);
  } else console.log('SKIP  Proxy-Anmeldung (keine sichere Verschlüsselung auf diesem System)');
  check('Proxy lässt sich ausschalten', (await setProxy(false)) === false);
  await st(`wisp.proxyAuthSet('','')`);

  // Sitzung wiederherstellen
  await ui(`api.send({type:'newTab'})`); await sleep(500);
  await nav(base + '/second');
  await waitFor(async () => (await tabTitles()).some((t) => t.includes('/second')));
  await sleep(2200); // Sitzung wird entprellt gespeichert
  const before = await tabTitles();
  try { const v = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); const w = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r) => (w.onopen = r)); w.send(JSON.stringify({ id: 1, method: 'Browser.close' })); } catch {}
  await sleep(2500);
  const sessFile = path.join(profile, 'session.json');
  const saved = fs.existsSync(sessFile) ? fs.readFileSync(sessFile, 'utf8') : 'fehlt';
  killApp(); await sleep(1500);
  launch();
  ui = await conn((t) => t.url.endsWith('index.html'));
  await waitFor(async () => (await tabTitles()).length >= 1);
  await sleep(1500);
  const after = await tabTitles();
  check('Sitzung wiederhergestellt (Tab-Anzahl)', after.length === before.length, JSON.stringify({ before, after, saved }));
  check('Wiederhergestellte Tabs schlafen bis zum Anklicken', (await ui(`document.querySelectorAll('.tab.discarded').length`)) >= after.length - 1);

  killApp(); server.close(); proxy.close();
  console.log(failed ? `\n${failed} FEHLER` : '\nAlles bestanden');
  await sleep(1500);
  for (const d of [profile, dls, importRoot]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* temp, harmless */ } }
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('Smoke-Test abgebrochen:', e); killApp(); process.exit(2); });
