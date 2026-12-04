#!/usr/bin/env node
/**
 * Génère l'icône originale d'Eyambastudio (fond sombre arrondi, monogramme « E » ambre) sans aucune dépendance :
 *   packages/desktop/build/icon.png   (1024×1024, PNG RGBA)
 *   packages/desktop/build/icon.icns  (macOS : iconutil si disponible, sinon écriture ICNS directe)
 *   packages/desktop/build/icon.ico   (Windows : BMP 16/24/32/48/64/128 + PNG 256)
 *   packages/desktop/build/icon.iconset/  (sources macOS, conservé pour inspection)
 * Usage : node scripts/make-icons.mjs [dossier de sortie]
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, 'packages', 'desktop', 'build'));
const SIZE = 1024;

// Palette (cohérente avec l'accent ambre de l'interface : #f2b84b)
const BG_TOP = [0x1d, 0x20, 0x27], BG_BOTTOM = [0x10, 0x12, 0x16];
const AMBER = [0xf2, 0xb8, 0x4b], AMBER_DEEP = [0xd9, 0x96, 0x2e];

/** Rendu vectoriel minimal : carré arrondi dégradé + « E » en quatre rectangles, suréchantillonné ×4 pour l'anticrénelage. */
function render(size) {
  const ss = 4; const px = new Float64Array(size * size * 4); // RGBA prémultiplié
  const s = size / SIZE; // facteur d'échelle par rapport à la grille 1024
  const sq = { x0: 96 * s, y0: 96 * s, x1: 928 * s, y1: 928 * s, r: 190 * s };
  // Monogramme E : tige + trois barres (grille 1024)
  const bars = [[318, 268, 436, 756], [318, 268, 706, 380], [318, 456, 656, 568], [318, 644, 706, 756]].map((b) => b.map((v) => v * s));
  const inSquare = (x, y) => {
    if (x < sq.x0 || x > sq.x1 || y < sq.y0 || y > sq.y1) return false;
    const cx = Math.min(Math.max(x, sq.x0 + sq.r), sq.x1 - sq.r), cy = Math.min(Math.max(y, sq.y0 + sq.r), sq.y1 - sq.r);
    return (x - cx) ** 2 + (y - cy) ** 2 <= sq.r ** 2;
  };
  const inE = (x, y) => bars.some(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) {
      const sx = x + (i + 0.5) / ss, sy = y + (j + 0.5) / ss;
      if (!inSquare(sx, sy)) continue;
      const t = (sy - sq.y0) / (sq.y1 - sq.y0);
      let c;
      if (inE(sx, sy)) { const u = (sx - sq.x0) / (sq.x1 - sq.x0); c = AMBER.map((v, k) => v + (AMBER_DEEP[k] - v) * Math.max(0, (u + t) / 2 - 0.35)); }
      else c = BG_TOP.map((v, k) => v + (BG_BOTTOM[k] - v) * t);
      r += c[0]; g += c[1]; b += c[2]; a += 255;
    }
    const n = ss * ss, o = (y * size + x) * 4;
    px[o] = r / n; px[o + 1] = g / n; px[o + 2] = b / n; px[o + 3] = a / n;
  }
  return px;
}

function toRgba(px, size) {
  const out = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const a = px[i * 4 + 3];
    if (a <= 0) continue;
    const k = 255 / a;
    out[i * 4] = Math.round(Math.min(255, px[i * 4] * k)); out[i * 4 + 1] = Math.round(Math.min(255, px[i * 4 + 1] * k));
    out[i * 4 + 2] = Math.round(Math.min(255, px[i * 4 + 2] * k)); out[i * 4 + 3] = Math.round(a);
  }
  return out;
}

const crc32 = (buf) => (zlib.crc32 ? zlib.crc32(buf) >>> 0 : crcFallback(buf));
function crcFallback(buf) { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; }

function encodePng(rgba, size) {
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Entrée BMP (DIB 32 bits + masque AND) pour les petites tailles d'un .ico. */
function encodeDib(rgba, size) {
  const hdr = Buffer.alloc(40); hdr.writeUInt32LE(40, 0); hdr.writeInt32LE(size, 4); hdr.writeInt32LE(size * 2, 8); hdr.writeUInt16LE(1, 12); hdr.writeUInt16LE(32, 14); hdr.writeUInt32LE(0, 16); hdr.writeUInt32LE(size * size * 4, 20);
  const xor = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const s = ((size - 1 - y) * size + x) * 4, d = (y * size + x) * 4; xor[d] = rgba[s + 2]; xor[d + 1] = rgba[s + 1]; xor[d + 2] = rgba[s]; xor[d + 3] = rgba[s + 3]; }
  const andRow = Math.ceil(size / 32) * 4; const and = Buffer.alloc(andRow * size); // 0 = pixel visible (alpha gère la transparence)
  return Buffer.concat([hdr, xor, and]);
}

function encodeIco(entries) {
  const head = Buffer.alloc(6); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length); let offset = 6 + dir.length; const datas = [];
  entries.forEach(({ size, data }, i) => {
    const o = i * 16; dir[o] = size >= 256 ? 0 : size; dir[o + 1] = size >= 256 ? 0 : size; dir[o + 2] = 0; dir[o + 3] = 0;
    dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6); dir.writeUInt32LE(data.length, o + 8); dir.writeUInt32LE(offset, o + 12);
    offset += data.length; datas.push(data);
  });
  return Buffer.concat([head, dir, ...datas]);
}

/** ICNS à charges PNG (format moderne, lu par macOS 10.7+). */
function encodeIcns(pngBySize) {
  const types = { 16: 'icp4', 32: 'icp5', 64: 'icp6', 128: 'ic07', 256: 'ic08', 512: 'ic09', 1024: 'ic10' };
  const chunks = [];
  for (const [size, type] of Object.entries(types)) { const png = pngBySize[size]; if (!png) continue; const h = Buffer.alloc(8); h.write(type, 0, 'latin1'); h.writeUInt32BE(8 + png.length, 4); chunks.push(h, png); }
  const total = 8 + chunks.reduce((n, c) => n + c.length, 0); const head = Buffer.alloc(8); head.write('icns', 0, 'latin1'); head.writeUInt32BE(total, 4);
  return Buffer.concat([head, ...chunks]);
}

fs.mkdirSync(OUT, { recursive: true });
const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
const rgba = {}, png = {};
for (const s of sizes) { rgba[s] = toRgba(render(s), s); png[s] = encodePng(rgba[s], s); }
fs.writeFileSync(path.join(OUT, 'icon.png'), png[1024]);

// Windows
fs.writeFileSync(path.join(OUT, 'icon.ico'), encodeIco([16, 24, 32, 48, 64, 128].map((s) => ({ size: s, data: encodeDib(rgba[s], s) })).concat([{ size: 256, data: png[256] }])));

// macOS : iconset + iconutil quand disponible, sinon ICNS écrit directement
const iconset = path.join(OUT, 'icon.iconset'); fs.rmSync(iconset, { recursive: true, force: true }); fs.mkdirSync(iconset);
for (const [name, s] of [['icon_16x16', 16], ['icon_16x16@2x', 32], ['icon_32x32', 32], ['icon_32x32@2x', 64], ['icon_128x128', 128], ['icon_128x128@2x', 256], ['icon_256x256', 256], ['icon_256x256@2x', 512], ['icon_512x512', 512], ['icon_512x512@2x', 1024]]) fs.writeFileSync(path.join(iconset, `${name}.png`), png[s]);
let icnsHow = 'écriture directe';
if (process.platform === 'darwin') {
  try { execFileSync('iconutil', ['-c', 'icns', iconset, '-o', path.join(OUT, 'icon.icns')], { stdio: 'ignore' }); icnsHow = 'iconutil'; } catch { fs.writeFileSync(path.join(OUT, 'icon.icns'), encodeIcns(png)); }
} else fs.writeFileSync(path.join(OUT, 'icon.icns'), encodeIcns(png));

for (const f of ['icon.png', 'icon.ico', 'icon.icns']) console.log(`${path.join(OUT, f)} (${fs.statSync(path.join(OUT, f)).size} octets)`);
console.log(`icns : ${icnsHow}`);
