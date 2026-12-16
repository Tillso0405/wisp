import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, sanitize } from '../main/settings';
import { THEMES, themeCss } from '../main/theme';

const base = () => ({ ...DEFAULTS, aiSites: DEFAULTS.aiSites.map((s) => ({ ...s })) });

test('sanitize: ungültige Werte werden verworfen oder begrenzt', () => {
  const s = sanitize({ searchUrl: 'nope', accent: 'red', hibernateMinutes: 99999, sidebarWidth: 5, sidebarSide: 'up' as never }, base());
  assert.equal(s.searchUrl, DEFAULTS.searchUrl);
  assert.equal(s.accent, '');
  assert.equal(s.hibernateMinutes, 1440);
  assert.equal(s.sidebarWidth, 280);
  assert.equal(s.sidebarSide, 'right');
});

test('sanitize: KI-Seiten nur mit http(s), eindeutigen IDs, max. 6', () => {
  const sites = [
    { id: 'a', name: 'A', url: 'https://a.example' },
    { id: 'a', name: 'Dup', url: 'https://dup.example' },
    { id: 'b', name: 'Bad', url: 'javascript:alert(1)' },
    { id: 'c', name: 'File', url: 'file:///etc/passwd' },
    ...Array.from({ length: 10 }, (_, i) => ({ id: 'x' + i, name: 'X' + i, url: 'https://x.example/' + i })),
  ];
  const s = sanitize({ aiSites: sites }, base());
  assert.equal(s.aiSites[0].id, 'a');
  assert.ok(s.aiSites.length <= 6);
  assert.ok(s.aiSites.every((x) => /^https?:\/\//.test(x.url)));
  assert.equal(new Set(s.aiSites.map((x) => x.id)).size, s.aiSites.length);
});

test('sanitize: gültige Eingaben werden übernommen', () => {
  const s = sanitize({ searchUrl: 'https://kagi.com/search?q=%s', accent: '#ff0066', httpsOnly: true, homepage: 'https://start.example' }, base());
  assert.equal(s.searchUrl, 'https://kagi.com/search?q=%s');
  assert.equal(s.accent, '#ff0066');
  assert.equal(s.httpsOnly, true);
  assert.equal(s.homepage, 'https://start.example');
  assert.equal(sanitize({ homepage: 'javascript:1' }, base()).homepage, '');
});

test('Themes: alle Presets liefern vollständige Variablen, Akzent überschreibbar', () => {
  for (const [name, t] of Object.entries(THEMES)) {
    for (const v of ['bg', 'bar', 'tab', 'tab-active', 'fg', 'dim', 'accent', 'hover', 'on-accent']) assert.ok(t.vars[v], `${name}.${v}`);
  }
  assert.match(themeCss('rose', '#123456', '.x{}'), /--accent:#123456/);
  assert.match(themeCss('gibtsnicht', '', ''), /--bg:#14161a/);
});

test('bookmarksBar: nur Boolean, Standard aus', async () => {
  const { sanitize, DEFAULTS } = await import('../main/settings');
  assert.equal(DEFAULTS.bookmarksBar, false);
  assert.equal(sanitize({ bookmarksBar: true }, DEFAULTS).bookmarksBar, true);
  assert.equal(sanitize({ bookmarksBar: 'ja' as never }, DEFAULTS).bookmarksBar, false);
});

test('clearOnStart: nur Boolean, Standard aus', async () => {
  const { sanitize, DEFAULTS } = await import('../main/settings');
  assert.equal(DEFAULTS.clearOnStart, false);
  assert.equal(sanitize({ clearOnStart: true }, DEFAULTS).clearOnStart, true);
});
