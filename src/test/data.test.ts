import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Bookmark, Bookmarks, History, HistoryEntry, suggest } from '../main/data';
import { JsonStore } from '../main/store';
import { isNewer } from '../main/updater';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wisp-test-'));

test('JsonStore: atomar speichern und wieder laden', () => {
  const f = path.join(tmp(), 'a.json');
  const s = new JsonStore<number[]>(f, []);
  s.data.push(1, 2);
  s.flush();
  assert.deepEqual(new JsonStore<number[]>(f, []).data, [1, 2]);
  assert.ok(!fs.existsSync(f + '.tmp'));
  fs.writeFileSync(f, '{kaputt');
  assert.deepEqual(new JsonStore<number[]>(f, [9]).data, [9]); // defekte Datei -> Fallback
});

test('History: nur Web-URLs, Besuchszähler, Suche, Löschen', () => {
  const h = new History(new JsonStore<HistoryEntry[]>(path.join(tmp(), 'h.json'), []));
  h.add('https://example.com', 'Example');
  h.add('https://example.com', 'Example 2');
  h.add('file:///c:/secret', 'Lokal');
  h.add('javascript:1', 'x');
  assert.equal(h.list().length, 1);
  assert.equal(h.list()[0].visits, 2);
  assert.equal(h.list('example 2').length, 1);
  assert.equal(h.list('nichts').length, 0);
  h.remove('https://example.com');
  assert.equal(h.list().length, 0);
});

test('Bookmarks: umschalten und Vorschläge', () => {
  const dir = tmp();
  const b = new Bookmarks(new JsonStore<Bookmark[]>(path.join(dir, 'b.json'), []));
  const h = new History(new JsonStore<HistoryEntry[]>(path.join(dir, 'h.json'), []));
  assert.equal(b.toggle('https://wisp.example', 'Wisp'), true);
  assert.equal(b.has('https://wisp.example'), true);
  assert.equal(b.toggle('file:///x', 'x'), false);
  h.add('https://wikipedia.org', 'Wikipedia');
  h.add('https://wisp.example', 'Wisp');
  const s = suggest(b, h, 'wi');
  assert.equal(s[0].kind, 'bookmark');
  assert.equal(s.filter((x) => x.url === 'https://wisp.example').length, 1); // keine Duplikate
  assert.deepEqual(suggest(b, h, 'w'), []); // zu kurz
  assert.equal(b.toggle('https://wisp.example', 'Wisp'), false);
});

test('isNewer: Versionsvergleich', () => {
  assert.ok(isNewer('v1.0.1', '1.0.0'));
  assert.ok(isNewer('1.10.0', '1.9.9'));
  assert.ok(!isNewer('v1.0.0', '1.0.0'));
  assert.ok(!isNewer('0.9.9', '1.0.0'));
});
