// Dependency-free placeholder icon: white cat head with grey ear spot on a soft blue square.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
const N = 512, px = Buffer.alloc(N * N * 4);
const put = (x, y, r, g, b, a = 255) => { const i = (y * N + x) * 4; px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a; };
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  const rr = 90, cx = Math.min(Math.max(x, rr), N - rr), cy = Math.min(Math.max(y, rr), N - rr);
  if ((x - cx) ** 2 + (y - cy) ** 2 > rr * rr) { put(x, y, 0, 0, 0, 0); continue; }
  put(x, y, 168, 196, 226);
  const d = Math.hypot(x - 256, y - 290);
  const ear = (ex) => { const dx = (x - ex) / 70, dy = (y - 150) / 110; return Math.abs(dx) + dy < 1 && dy > -1 && y > 95 && y < 250; };
  if (d < 150 || ear(170) || ear(342)) put(x, y, 251, 251, 253);
  if (Math.hypot(x - 330, y - 330) < 30) put(x, y, 91, 95, 107);
  if (Math.hypot(x - 205, y - 280) < 14 || Math.hypot(x - 307, y - 280) < 14) put(x, y, 43, 45, 54);
}
const raw = Buffer.alloc((N * 4 + 1) * N);
for (let y = 0; y < N; y++) { raw[y * (N * 4 + 1)] = 0; px.copy(raw, y * (N * 4 + 1) + 1, y * N * 4, (y + 1) * N * 4); }
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
writeFileSync(new URL('../src-tauri/icons/icon.png', import.meta.url), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log('wrote src-tauri/icons/icon.png');
