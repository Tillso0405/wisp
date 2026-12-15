import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Bookmark, Bookmarks } from '../main/data';
import { isRegisteredWindows, registerWindows, unregisterWindows } from '../main/defaultbrowser';
import { findSources, parseChromium, parseNetscape, readBookmarkFile } from '../main/importer';
import { JsonStore } from '../main/store';
import { urlFromArg, urlsFromArgv } from '../main/url';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wisp-v2-'));

test('Import: Chromium-JSON (verschachtelt, nur Web-URLs)', () => {
  const json = {
    roots: {
      bookmark_bar: { children: [{ type: 'url', name: 'A', url: 'https://a.example' }, { type: 'folder', children: [{ type: 'url', name: 'B', url: 'http://b.example/x' }] }] },
      other: { children: [{ type: 'url', name: 'JS', url: 'javascript:alert(1)' }, { type: 'url', name: 'File', url: 'file:///c:/x' }] },
    },
  };
  assert.deepEqual(parseChromium(json).map((i) => i.url), ['https://a.example', 'http://b.example/x']);
  assert.deepEqual(parseChromium(null), []);
  assert.deepEqual(parseChromium({ roots: 5 }), []);
});

test('Import: Netscape-HTML (Firefox)', () => {
  const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3>Ordner</H3><DL><p>
    <DT><A HREF="https://x.example/?a=1&amp;b=2" ADD_DATE="1">Titel &amp; <b>fett</b></A>
    <DT><A HREF="javascript:evil()">Böse</A><DT><a href="http://y.example">Klein</a></DL>`;
  const r = parseNetscape(html);
  assert.equal(r.length, 2);
  assert.equal(r[0].url, 'https://x.example/?a=1&b=2');
  assert.equal(r[0].title, 'Titel & fett');
});

test('Import: Quellen finden und Datei lesen (nur Testordner, keine echten Daten)', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'Default'));
  fs.mkdirSync(path.join(root, 'Profile 2'));
  fs.mkdirSync(path.join(root, 'Crashpad'));
  const j = JSON.stringify({ roots: { bookmark_bar: { children: [{ type: 'url', name: 'A', url: 'https://a.example' }] } } });
  fs.writeFileSync(path.join(root, 'Default', 'Bookmarks'), j);
  fs.writeFileSync(path.join(root, 'Profile 2', 'Bookmarks'), j);
  const src = findSources([{ name: 'Test', dir: root }]);
  assert.deepEqual(src.map((s) => s.id).sort(), ['Test|Default', 'Test|Profile 2']);
  assert.equal(readBookmarkFile(src[0].file).length, 1);
  assert.deepEqual(findSources([{ name: 'X', dir: path.join(root, 'gibtsnicht') }]), []);
});

test('Bookmarks.addMany: Duplikate und Nicht-Web-Adressen werden übersprungen', () => {
  const b = new Bookmarks(new JsonStore<Bookmark[]>(path.join(tmp(), 'b.json'), []));
  const r1 = b.addMany([{ title: 'A', url: 'https://a.example' }, { title: 'A2', url: 'https://a.example' }, { title: 'X', url: 'file:///x' }]);
  assert.deepEqual(r1, { added: 1, skipped: 2 });
  assert.deepEqual(b.addMany([{ title: 'A', url: 'https://a.example' }]), { added: 0, skipped: 1 });
});

test('Kommandozeile: nur http(s)-Links und vorhandene HTML-Dateien', () => {
  const exists = (p: string) => p === 'C:\\seite.html';
  assert.equal(urlFromArg('https://example.com/a', exists), 'https://example.com/a');
  assert.equal(urlFromArg('--remote-debugging-port=9222', exists), null);
  assert.equal(urlFromArg('.', exists), null);
  assert.equal(urlFromArg('javascript:alert(1)', exists), null);
  assert.equal(urlFromArg('C:\\seite.html', exists)?.startsWith('file:///'), true);
  assert.equal(urlFromArg('C:\\fehlt.html', exists), null);
  assert.equal(urlFromArg('C:\\evil.exe', () => true), null);
  assert.deepEqual(urlsFromArgv(['x.exe', 'https://a.example', 'https://a.example', 'http://b.example'], exists), ['https://a.example/', 'http://b.example/']);
});

test('Windows: Browser-Registrierung schreibt und löscht die Schlüssel (nur im Testzweig der Registry)', { skip: process.platform !== 'win32' }, async () => {
  const root = 'HKCU\\Software\\WispUnitTest' + process.pid;
  try {
    await registerWindows('C:\\Test\\Wisp.exe', root);
    assert.equal(await isRegisteredWindows(root), true);
    const q = execFileSync('reg', ['query', `${root}\\Clients\\StartMenuInternet\\Wisp\\Capabilities\\URLAssociations`], { encoding: 'utf8' });
    assert.match(q, /https\s+REG_SZ\s+WispURL/);
    const cmd = execFileSync('reg', ['query', `${root}\\Classes\\WispURL\\shell\\open\\command`], { encoding: 'utf8' });
    assert.match(cmd, /"C:\\Test\\Wisp\.exe" "%1"/);
    await unregisterWindows(root);
    assert.equal(await isRegisteredWindows(root), false);
  } finally {
    try { execFileSync('reg', ['delete', root, '/f'], { stdio: 'ignore' }); } catch { /* schon weg */ }
  }
});
