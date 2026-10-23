// Generates the PWA icons (PNG) with no image dependencies.
// Run with:  node scripts/make-icons.mjs
// The artwork is a small "sunrise over a horizon" mark in sage green.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const BG = [0x55, 0x76, 0x5f];
const FG = [0xfa, 0xf8, 0xf4];

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixels) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    pixels.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3);
  }
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Coverage test in unit coordinates (0..1) for the mark. `s` scales the mark
// around the centre (use < 1 for maskable icons so it stays in the safe zone).
function coverage(x, y, s) {
  const u = (x - 0.5) / s + 0.5, v = (y - 0.5) / s + 0.5;
  // sun: half disc above the horizon
  const cx = 0.5, cy = 0.55, r = 0.2;
  if (v <= cy && (u - cx) ** 2 + (v - cy) ** 2 <= r * r) return 1;
  // horizon bars (rounded)
  const bar = (x0, x1, yc, h) => {
    const hh = h / 2;
    if (v < yc - hh || v > yc + hh) return false;
    if (u >= x0 + hh && u <= x1 - hh) return true;
    const ex = u < x0 + hh ? x0 + hh : x1 - hh;
    return (u - ex) ** 2 + (v - yc) ** 2 <= hh * hh;
  };
  if (bar(0.22, 0.78, 0.6, 0.045)) return 1;
  if (bar(0.32, 0.68, 0.69, 0.045)) return 0.7;
  return 0;
}

function render(size, s) {
  const SS = 3; // supersampling for smooth edges
  const px = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let acc = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
      acc += coverage((x + (i + 0.5) / SS) / size, (y + (j + 0.5) / SS) / size, s);
    }
    const a = acc / (SS * SS);
    const o = (y * size + x) * 3;
    for (let c = 0; c < 3; c++) px[o + c] = Math.round(BG[c] + (FG[c] - BG[c]) * a);
  }
  return png(size, px);
}

mkdirSync('public', { recursive: true });
writeFileSync('public/icon-192.png', render(192, 1));
writeFileSync('public/icon-512.png', render(512, 1));
writeFileSync('public/icon-maskable-512.png', render(512, 0.8));
writeFileSync('public/apple-touch-icon.png', render(180, 1));
console.log('Icons written to public/');
