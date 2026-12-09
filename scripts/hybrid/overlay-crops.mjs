#!/usr/bin/env node
// Enlarged detail crops of authored overlays from audit renders (1280 px studio-size renders): node overlay-crops.mjs <dir> <out.png> medal|pin|both char...
import path from "node:path";
import { readFileSync } from "node:fs";
import sharp from "sharp";
const [dir, out, kind, ...chars] = process.argv.slice(2);
const spec = JSON.parse(readFileSync(path.join(import.meta.dirname, "medals.json"), "utf8")).characters;
const K = 1280 / 920; const W = 420, H = 420; const tiles = [];
for (const ch of chars) for (const k of ["medal", "pin"]) {
  if (kind !== "both" && kind !== k) continue; const m = spec[ch]?.[k]; if (!m) continue;
  const c = k === "medal" ? [m.pendant[0], m.pendant[1] - m.r * 0.6] : m.at; const tier = k === "medal" ? "podium" : "elite";
  const half = k === "medal" ? 150 : 90;
  const left = Math.max(0, Math.min(1280 - 2 * half * K, Math.round((c[0] - half) * K))); const top = Math.max(0, Math.min(1280 - 2 * half * K, Math.round((c[1] - half) * K)));
  const buf = await sharp(path.join(dir, `${ch}-${tier}.png`)).extract({ left, top, width: Math.round(2 * half * K), height: Math.round(2 * half * K) }).resize(W, H).png().toBuffer();
  const lab = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="20"><rect width="100%" height="100%" fill="#fff"/><text x="4" y="14" font-family="Helvetica" font-size="13" font-weight="700">${ch} ${k}</text></svg>`);
  tiles.push(await sharp({ create: { width: W, height: H + 20, channels: 3, background: "#fff" } }).composite([{ input: buf, top: 0, left: 0 }, { input: lab, top: H, left: 0 }]).png().toBuffer());
}
const cols = Math.min(4, tiles.length); const rows = Math.ceil(tiles.length / cols);
await sharp({ create: { width: cols * W, height: rows * (H + 20), channels: 3, background: "#fff" } }).composite(tiles.map((b, i) => ({ input: b, left: (i % cols) * W, top: Math.floor(i / cols) * (H + 20) }))).png().toFile(out);
console.log(out, tiles.length);
