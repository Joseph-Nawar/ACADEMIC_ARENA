#!/usr/bin/env node
// Catalogue-to-image audit sheet: every complete look as its portrait crop with the catalogue values it claims
// (hair / top / headwear / neck / back). Usage: node scripts/hybrid/label-sheet.mjs <outPrefix> [char ...]
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
const root = path.resolve(import.meta.dirname, "../..");
const src = readFileSync(path.join(root, "assets/avatar-v2/hybrid-manifest.js"), "utf8");
const M = new Function("globalThis", src + "; return globalThis.AcademicArenaHybridManifest;")({});
const prefix = process.argv[2]; const only = process.argv.slice(3);
const T = 210, CAP = 46;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const chars = Object.entries(M.characters).filter(([k]) => !only.length || only.includes(k));
const cols = 8; const rowsOf = [];
for (const [key, def] of chars) {
  const looks = def.looks;
  for (let i = 0; i < looks.length; i += cols) rowsOf.push({ key, def, looks: looks.slice(i, i + cols), first: i === 0 });
}
const H = rowsOf.length * (T + CAP);
const comps = [];
for (const [r, row] of rowsOf.entries()) {
  for (const [c, look] of row.looks.entries()) {
    const f = path.join(root, "assets", look.portrait);
    const tile = existsSync(f) ? await sharp(f).resize(T, T, { fit: "contain", background: "#bfe3d9" }).flatten({ background: "#bfe3d9" }).png().toBuffer() : null;
    if (tile) comps.push({ input: tile, left: c * T, top: r * (T + CAP) });
    const set = { hair: look.set?.hair ?? row.def.native.hair, top: look.set?.top ?? row.def.native.top, hw: look.set?.headwear ?? row.def.native.headwear, neck: look.set?.neck, back: look.set?.back };
    const line1 = `${row.key}/${look.id}`; const line2 = `hair:${set.hair ?? "-"} top:${set.top ?? "-"}`; const line3 = [set.hw && `hw:${set.hw}`, set.neck && `neck:${set.neck}`, set.back && `back:${set.back}`, look.reward && `R:${look.reward}`].filter(Boolean).join(" ");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${T}" height="${CAP}"><rect width="100%" height="100%" fill="#fff"/><text x="3" y="12" font-family="Helvetica" font-size="11" font-weight="700">${esc(line1)}</text><text x="3" y="25" font-family="Helvetica" font-size="10">${esc(line2)}</text><text x="3" y="38" font-family="Helvetica" font-size="10" fill="#a33">${esc(line3)}</text></svg>`;
    comps.push({ input: Buffer.from(svg), left: c * T, top: r * (T + CAP) + T });
  }
}
await sharp({ create: { width: cols * T, height: H, channels: 3, background: "#fff" } }).composite(comps).png().toFile(`${prefix}.png`);
console.log(`${prefix}.png ${rowsOf.length} rows`);
