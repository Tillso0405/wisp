import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLocalHost, toUrl, upgradeHttps } from '../main/url';

const DDG = 'https://duckduckgo.com/?q=%s';

test('toUrl: Domains und URLs', () => {
  assert.equal(toUrl('example.com', DDG), 'https://example.com');
  assert.equal(toUrl('https://example.com/a?b=1', DDG), 'https://example.com/a?b=1');
  assert.equal(toUrl('localhost:3000', DDG), 'http://localhost:3000');
  assert.equal(toUrl('192.168.1.1/admin', DDG), 'http://192.168.1.1/admin');
});

test('toUrl: Suche statt Navigation', () => {
  assert.equal(toUrl('hallo welt', DDG), 'https://duckduckgo.com/?q=hallo%20welt');
  assert.equal(toUrl('javascript:alert(1)', DDG), 'https://duckduckgo.com/?q=javascript%3Aalert(1)');
  assert.equal(toUrl('file:///c:/x', DDG), 'https://duckduckgo.com/?q=file%3A%2F%2F%2Fc%3A%2Fx');
  assert.equal(toUrl('   ', DDG), null);
});

test('toUrl: Sonderzeichen im Suchbegriff werden maskiert', () => {
  assert.equal(toUrl('a&b=c d', DDG), 'https://duckduckgo.com/?q=a%26b%3Dc%20d');
});

test('HTTPS-only: hochstufen außer lokal', () => {
  assert.equal(upgradeHttps('http://example.com/x'), 'https://example.com/x');
  assert.equal(upgradeHttps('http://localhost:8080'), 'http://localhost:8080');
  assert.equal(upgradeHttps('http://192.168.0.5'), 'http://192.168.0.5');
  assert.equal(upgradeHttps('https://example.com'), 'https://example.com');
  assert.equal(toUrl('http://example.com', DDG, true), 'https://example.com/');
  assert.equal(toUrl('http://example.com', DDG, false), 'http://example.com');
});

test('isLocalHost', () => {
  assert.ok(isLocalHost('localhost'));
  assert.ok(isLocalHost('172.16.0.1'));
  assert.ok(!isLocalHost('172.32.0.1'));
  assert.ok(!isLocalHost('example.com'));
});
