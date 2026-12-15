// Erzeugt build/icon.png und build/icon.ico (256x256, PNG-in-ICO) ohne externe Abhängigkeiten
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const N = 256, SS = 3; // Supersampling
const px = Buffer.alloc(N * N * 4);
const lerp = (a, b, t) => a + (b - a) * t;
function sample(x, y) {
  // abgerundetes Quadrat
  const r = 56, m = 8;
  const cx = Math.min(Math.max(x, m + r), N - m - r), cy = Math.min(Math.max(y, m + r), N - m - r);
  if (Math.hypot(x - cx, y - cy) > r) return [0, 0, 0, 0];
  const t = (x + y) / (2 * N);
  let c = [lerp(110, 139, t), lerp(168, 124, t), lerp(254, 255, t)]; // Blau -> Violett
  // "Wisp": drei fließende Wellenlinien
  for (let i = 0; i < 3; i++) {
    const u = (x - 52) / 152;
    if (u < 0 || u > 1) continue;
    const yc = 96 + i * 32 + Math.sin(u * Math.PI * 2 + i * 0.7) * 16 * (1 - 0.25 * i);
    const w = 7 * Math.sin(u * Math.PI) + 1;
    if (Math.abs(y - yc) < w) c = [255, 255, 255];
  }
  return [c[0], c[1], c[2], 255];
}
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  let r = 0, g = 0, b = 0, a = 0;
  for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
    const s = sample(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS);
    r += s[0] * s[3]; g += s[1] * s[3]; b += s[2] * s[3]; a += s[3];
  }
  const o = (y * N + x) * 4, n = SS * SS;
  px[o] = a ? r / a : 0; px[o + 1] = a ? g / a : 0; px[o + 2] = a ? b / a : 0; px[o + 3] = a / n;
}
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (buf) => { let c = -1; for (const b of buf) c = crcT[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (type, data) => { const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, cr]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
const raw = Buffer.alloc((N * 4 + 1) * N);
for (let y = 0; y < N; y++) { raw[y * (N * 4 + 1)] = 0; px.copy(raw, y * (N * 4 + 1) + 1, y * N * 4, (y + 1) * N * 4); }
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
const dir = path.join(__dirname, '..', 'build');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'icon.png'), png);
const hdr = Buffer.alloc(22);
hdr.writeUInt16LE(1, 2); hdr.writeUInt16LE(1, 4); hdr[6] = 0; hdr[7] = 0; hdr.writeUInt16LE(1, 10); hdr.writeUInt16LE(32, 12);
hdr.writeUInt32LE(png.length, 14); hdr.writeUInt32LE(22, 18);
fs.writeFileSync(path.join(dir, 'icon.ico'), Buffer.concat([hdr, png]));
console.log('icon ok');
