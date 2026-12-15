import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, isProxyUrl, sanitize } from '../main/settings';
import { detectMode, parseDigest, pickAsset, trustedUrl } from '../main/updater';
import { detectProton, isProtonInterface } from '../main/vpn';

const base = () => ({ ...DEFAULTS, aiSites: DEFAULTS.aiSites.map((s) => ({ ...s })) });

test('isProxyUrl: erlaubte und verbotene Adressen', () => {
  for (const ok of ['socks5://127.0.0.1:1080', 'http://proxy.example:8080', 'https://p.example:443', 'socks4://h:9050', 'socks5://host']) assert.ok(isProxyUrl(ok), ok);
  for (const bad of ['', 'ftp://x:1', 'socks5://user:pw@host:1', 'http://host:80/path', 'http://host?x=1', 'host:80', 'javascript:alert(1)', 'http://']) assert.ok(!isProxyUrl(bad), bad);
});

test('sanitize: Proxy ohne gültige Adresse wird nie aktiv', () => {
  assert.equal(sanitize({ proxyEnabled: true, proxyUrl: 'quatsch' }, base()).proxyEnabled, false);
  const s = sanitize({ proxyEnabled: true, proxyUrl: 'socks5://127.0.0.1:1080', proxyScope: 'ai' }, base());
  assert.equal(s.proxyEnabled, true);
  assert.equal(s.proxyScope, 'ai');
  assert.equal(sanitize({ proxyScope: 'alles' as never }, base()).proxyScope, 'all');
  assert.equal(sanitize({ vpnApp: 'C:\\evil.exe' } as never, base()).vpnApp, ''); // nur per Dateidialog setzbar
});

test('Proton-Adapter-Erkennung', () => {
  assert.ok(isProtonInterface('ProtonVPN'));
  assert.ok(isProtonInterface('proton0'));
  assert.ok(isProtonInterface('pvpn-ipv6leak-if'));
  assert.ok(!isProtonInterface('Ethernet'));
  assert.ok(!isProtonInterface('wlan0'));
  const info = (internal: boolean) => [{ address: '10.2.0.2', netmask: '255.255.255.0', family: 'IPv4' as const, mac: '', internal, cidr: null }];
  assert.ok(detectProton({ ProtonVPN: info(false) }));
  assert.ok(!detectProton({ ProtonVPN: info(true) })); // nur interne Adresse zählt nicht
  assert.ok(!detectProton({ Ethernet: info(false) }));
});

test('Updater: Modus je Installationsart', () => {
  assert.equal(detectMode('win32', {}, true), 'msi');
  assert.equal(detectMode('win32', { PORTABLE_EXECUTABLE_FILE: 'C:\\x.exe' }, true), 'portable');
  assert.equal(detectMode('linux', { APPIMAGE: '/a.AppImage' }, true), 'appimage');
  assert.equal(detectMode('linux', {}, true), 'manual');
  assert.equal(detectMode('win32', {}, false), 'manual'); // Entwicklung
  assert.equal(detectMode('darwin', {}, true), 'manual');
});

test('Updater: Digest und vertrauenswürdige URL', () => {
  const h = 'a'.repeat(64);
  assert.equal(parseDigest('sha256:' + h), h);
  assert.equal(parseDigest('sha256:XYZ'), null);
  assert.equal(parseDigest(undefined), null);
  assert.ok(trustedUrl('https://github.com/Tillso0405/wisp/releases/download/v1.2.0/Wisp-1.2.0-setup.msi'));
  assert.ok(!trustedUrl('https://evil.example/Tillso0405/wisp/releases/download/x'));
  assert.ok(!trustedUrl('http://github.com/Tillso0405/wisp/releases/download/x'));
  assert.ok(!trustedUrl('https://github.com/other/wisp/releases/download/x'));
});

test('Updater: richtige Datei je Modus, unsichere Assets werden verworfen', () => {
  const u = (n: string) => `https://github.com/Tillso0405/wisp/releases/download/v1/${n}`;
  const assets = [
    { name: 'Wisp-1.2.0-setup.msi', browser_download_url: u('Wisp-1.2.0-setup.msi'), size: 10, digest: 'sha256:' + 'b'.repeat(64) },
    { name: 'Wisp-1.2.0-portable.exe', browser_download_url: u('Wisp-1.2.0-portable.exe'), size: 20 },
    { name: 'Wisp-1.2.0-x86_64.AppImage', browser_download_url: u('Wisp-1.2.0-x86_64.AppImage'), size: 30, digest: 'sha256:' + 'c'.repeat(64) },
    { name: '../evil.msi', browser_download_url: u('evil.msi'), size: 5 },
  ];
  assert.equal(pickAsset('msi', assets)?.name, 'Wisp-1.2.0-setup.msi');
  assert.equal(pickAsset('msi', assets)?.sha256, 'b'.repeat(64));
  assert.equal(pickAsset('portable', assets)?.sha256, null); // ohne Digest: Aufrufer weicht auf Release-Seite aus
  assert.equal(pickAsset('appimage', assets)?.size, 30);
  assert.equal(pickAsset('manual', assets), null);
  assert.equal(pickAsset('msi', [{ name: 'x.msi', browser_download_url: 'https://evil.example/x.msi', size: 1 }]), null);
});
