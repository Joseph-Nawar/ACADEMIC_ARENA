#!/usr/bin/env node
// Gridded views of each character's base picture in the 920 px look frame (for authoring overlay placement).
// Usage: node scripts/hybrid/grid-sheet.mjs out.png x0 y0 x1 y1 scale char...
import { existsSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
const root = path.resolve(import.meta.dirname, "../..");
const [out, x0, y0, x1, y1, scale, ...chars] = process.argv.slice(2);
const X0 = +x0, Y0 = +y0, W = +x1 - X0, H = +y1 - Y0, S = +scale;
const tiles = [];
for (const ch of chars) {
  const d = path.join(root, "assets/avatar-v2/illustrated", ch);
  const f = existsSync(path.join(d, "looks/native.webp")) ? path.join(d, "looks/native.webp") : path.join(d, "full.webp");
  const full = await sharp(f).resize(920, 920, { kernel: "lanczos3" }).flatten({ background: "#bfe3d9" }).png().toBuffer(); const base = await sharp(full).extract({ left: X0, top: Y0, width: W, height: H }).resize(Math.round(W * S), Math.round(H * S), { kernel: "lanczos3" }).png().toBuffer();
  let g = ""; for (let x = Math.ceil(X0 / 20) * 20; x < X0 + W; x += 20) { const m = x % 100 === 0; g += `<line x1="${(x - X0) * S}" y1="0" x2="${(x - X0) * S}" y2="${H * S}" stroke="${m ? "#f0f" : "#fff"}" stroke-opacity="${m ? 0.8 : 0.35}" stroke-width="${m ? 1.2 : 0.6}"/>`; if (m) g += `<text x="${(x - X0) * S + 2}" y="12" font-size="12" fill="#f0f" font-family="Helvetica" font-weight="700">${x}</text>`; }
  for (let y = Math.ceil(Y0 / 20) * 20; y < Y0 + H; y += 20) { const m = y % 100 === 0; g += `<line x1="0" y1="${(y - Y0) * S}" x2="${W * S}" y2="${(y - Y0) * S}" stroke="${m ? "#f0f" : "#fff"}" stroke-opacity="${m ? 0.8 : 0.35}" stroke-width="${m ? 1.2 : 0.6}"/>`; if (m) g += `<text x="2" y="${(y - Y0) * S - 2}" font-size="12" fill="#f0f" font-family="Helvetica" font-weight="700">${y}</text>`; }
  g += `<text x="${W * S - 70}" y="${H * S - 6}" font-size="16" fill="#000" font-family="Helvetica" font-weight="700">${ch}</text>`;
  tiles.push(await sharp(base).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(W * S)}" height="${Math.round(H * S)}">${g}</svg>`) }]).png().toBuffer());
}
const tw = Math.round(W * S), th = Math.round(H * S);
await sharp({ create: { width: tw * tiles.length, height: th, channels: 3, background: "#fff" } }).composite(tiles.map((b, i) => ({ input: b, left: i * tw, top: 0 }))).png().toFile(out);
console.log(out, tw * tiles.length, th);
