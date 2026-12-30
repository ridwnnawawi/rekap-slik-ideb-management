// Draws the app icon: the three bars from the desktop sidebar. node icons/make.mjs
import zlib from 'node:zlib'; import fs from 'node:fs'; import path from 'node:path';
const dir = path.dirname(process.argv[1]);
const crc = b => { let c, r = ~0; for (const x of b) { c = (r ^ x) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; r = (r >>> 8) ^ c; } return ~r >>> 0; };
const chunk = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length); o.write(t, 4); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const INK = hex('#0f766e'), PAPER = hex('#ffffff');
const at = (x, y) => { // unit square -> colour or null
  const r = .2, dx = Math.max(r - x, x - 1 + r, 0), dy = Math.max(r - y, y - 1 + r, 0);
  if (dx * dx + dy * dy > r * r) return null;
  for (const [center, top] of [[.29,.55],[.5,.4],[.71,.25]]) {
    const distance = Math.hypot(x - center, y - Math.max(top, Math.min(.75, y)));
    if (distance < .066) return PAPER;
  }
  return INK;
};
const png = n => { const raw = Buffer.alloc(n * (n * 4 + 1)), S = 4; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let a = 0, c = [0, 0, 0]; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const p = at((x + (i + .5) / S) / n, (y + (j + .5) / S) / n); if (p) { a++; p.forEach((v, k) => c[k] += v); } } const o = y * (n * 4 + 1) + 1 + x * 4; if (a) c.forEach((v, k) => raw[o + k] = v / a); raw[o + 3] = 255 * a / S / S; }
  const h = Buffer.alloc(13); h.writeUInt32BE(n); h.writeUInt32BE(n, 4); h[8] = 8; h[9] = 6;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', h), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); };
const sizes = [16, 24, 32, 48, 64, 256], imgs = sizes.map(png), head = Buffer.alloc(6 + 16 * sizes.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let off = head.length; sizes.forEach((s, i) => { const p = 6 + 16 * i; head[p] = head[p + 1] = s & 255; head.writeUInt16LE(1, p + 4); head.writeUInt16LE(32, p + 6); head.writeUInt32LE(imgs[i].length, p + 8); head.writeUInt32LE(off, p + 12); off += imgs[i].length; });
fs.writeFileSync(path.join(dir, 'icon.ico'), Buffer.concat([head, ...imgs])); fs.writeFileSync(path.join(dir, 'icon.png'), png(256));
