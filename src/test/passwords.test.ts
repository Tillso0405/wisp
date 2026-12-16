import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { JsonStore } from '../main/store';
import { originOf, parseCsv, parseLoginCsv, Passwords, PwEntry } from '../main/passwords';

const fake = { enc: (s: string) => 'E:' + Buffer.from(s).toString('base64'), dec: (s: string) => Buffer.from(s.slice(2), 'base64').toString() };
const mk = () => new Passwords(new JsonStore<PwEntry[]>(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wisp-pw-')), 'p.json'), []), fake);

test('CSV: Anführungszeichen, Kommas, Zeilenumbrüche', () => {
  assert.deepEqual(parseCsv('a,"b,c","d ""x"""\r\n1,2,3\n'), [['a', 'b,c', 'd "x"'], ['1', '2', '3']]);
  assert.deepEqual(parseCsv('\uFEFFa,b\n"x\ny",z'), [['a', 'b'], ['x\ny', 'z']]);
});

test('Chrome/Edge-Export und Firefox-Export werden gelesen, schlechte Zeilen verworfen', () => {
  const chrome = 'name,url,username,password,note\nex,https://ex.com/login,me@ex.com,"pa,ss",\nbad,android://abc,u,p,\nnopw,https://x.com,u,,\njs,javascript:1,u,p,';
  assert.deepEqual(parseLoginCsv(chrome), [{ origin: 'https://ex.com', username: 'me@ex.com', password: 'pa,ss' }]);
  const ff = '"url","username","password","httpRealm"\n"https://a.org","bob","geheim",""';
  assert.deepEqual(parseLoginCsv(ff), [{ origin: 'https://a.org', username: 'bob', password: 'geheim' }]);
  assert.deepEqual(parseLoginCsv('foo,bar\n1,2'), []);
});

test('Passwort-Speicher: nie Klartext, Duplikate werden aktualisiert, Liste ohne Passwort', () => {
  const p = mk();
  assert.deepEqual(p.addMany([{ origin: 'https://a.org', username: 'bob', password: 'eins' }]), { added: 1, updated: 0 });
  assert.deepEqual(p.addMany([{ origin: 'https://a.org', username: 'bob', password: 'eins' }]), { added: 0, updated: 0 });
  assert.deepEqual(p.addMany([{ origin: 'https://a.org', username: 'bob', password: 'zwei' }]), { added: 0, updated: 1 });
  const l = p.list();
  assert.equal(l.length, 1);
  assert.equal(JSON.stringify(l).includes('zwei'), false);
  assert.equal(JSON.stringify((p as unknown as { store: { data: unknown } }).store.data).includes('zwei'), false);
  assert.equal(p.secret(l[0].id)?.password, 'zwei');
  assert.equal(p.forOrigin('https://a.org').length, 1);
  assert.equal(p.forOrigin('https://evil.org').length, 0);
  p.remove(l[0].id);
  assert.equal(p.list().length, 0);
});

test('originOf: nur http(s), exakter Ursprung', () => {
  assert.equal(originOf('https://a.org/x?y'), 'https://a.org');
  assert.equal(originOf('http://a.org:8080/'), 'http://a.org:8080');
  assert.equal(originOf('file:///c:/x'), null);
});
