#!/usr/bin/env node
// Mask review sheet: for every look/material that has colour patches, the complete picture in grey with the patch's alpha (the
// recoloured region) tinted magenta, so leaks onto skin, hair, hands, props and other garments are visible at a glance.
//   node scripts/hybrid/mask-sheet.mjs <out.png> [character ...]
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
const root = path.resolve(import.meta.dirname, "../..");
const src = readFileSync(path.join(root, "assets/avatar-v2/hybrid-manifest.js"), "utf8");
const M = new Function("globalThis", src + "; return globalThis.AcademicArenaHybridManifest;")({});
const [out, ...only] = process.argv.slice(2); const T = 330; const cols = 6; const tiles = [];
for (const [ch, def] of Object.entries(M.characters)) { if (only.length && !only.includes(ch)) continue;
  for (const look of def.looks) for (const [field, mat] of Object.entries(look.materials || {})) {
    const patch = Object.values(mat.patches)[0]; if (!patch) continue;
    const base = await sharp(path.join(root, "assets", look.thumb)).resize(T, T).flatten({ background: "#d8e6e2" }).modulate({ saturation: 0.25 }).png().toBuffer();
    const a = await sharp(path.join(root, "assets", patch.thumb)).resize(T, T).ensureAlpha().extractChannel(3).raw().toBuffer();
    const rgba = Buffer.alloc(T * T * 4); for (let i = 0; i < T * T; i += 1) { rgba[i * 4] = 255; rgba[i * 4 + 1] = 0; rgba[i * 4 + 2] = 200; rgba[i * 4 + 3] = Math.round(a[i] * 0.62); }
    const tint = await sharp(rgba, { raw: { width: T, height: T, channels: 4 } }).png().toBuffer();
    const lab = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${T}" height="18"><rect width="100%" height="100%" fill="#fff"/><text x="3" y="13" font-family="Helvetica" font-size="12" font-weight="700">${ch}/${look.id} ${field.replace("Color", "")} (${Object.keys(mat.patches).length}, ${(mat.share * 100).toFixed(0)}%)</text></svg>`);
    tiles.push(await sharp(base).composite([{ input: tint }, { input: lab, top: 0, left: 0 }]).png().toBuffer());
  }
}
const rows = Math.ceil(tiles.length / cols);
await sharp({ create: { width: cols * T, height: rows * T, channels: 3, background: "#fff" } }).composite(tiles.map((b, i) => ({ input: b, left: (i % cols) * T, top: Math.floor(i / cols) * T }))).png().toFile(out);
console.log(out, tiles.length, "tiles");
