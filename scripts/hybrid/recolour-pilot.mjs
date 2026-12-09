import sharp from "sharp"; import fs from "fs";
import { analyse, apply } from "./recolour.mjs";
sharp.cache(false);
const m = eval("(()=>{const globalThis={};" + fs.readFileSync("assets/avatar-v2/hybrid-manifest.js", "utf8") + ";return globalThis.AcademicArenaHybridManifest})()");
const [out, ...specs] = process.argv.slice(2);
const TARGETS = ["#2E4A7D", "#3F6B4F", "#C6433B", "#6E3E6E", "#2F8F88", "#D39A2E"];
const T = 300; const tiles = [];
for (let r = 0; r < specs.length; r += 1) {
  const [ch, id, hex, zt] = specs[r].split(":"); const look = m.characters[ch].looks.find((l) => l.id === id);
  const { data, info } = await sharp("assets/" + look.image).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const t0 = Date.now(); const an = analyse(data, info.width, info.height, { hex, zone: [0.04, Number(zt || 0.3), 0.96, 1] });
  if (!an) { console.log(ch, id, "NO CORE"); continue; }
  console.log(ch, id, "area", an.area, "base", an.base.map((v) => v.toFixed(3)).join(","), "ms", Date.now() - t0);
  const row = [data];
  // mask view: tint kept pixels magenta
  const mk = Buffer.from(data); for (let i = 0; i < an.weights.length; i += 1) { const w = an.weights[i]; if (w > 0) { mk[i * 4] = mk[i * 4] * (1 - w) + 255 * w; mk[i * 4 + 1] = mk[i * 4 + 1] * (1 - w); mk[i * 4 + 2] = mk[i * 4 + 2] * (1 - w) + 255 * w; } }
  row.push(mk);
  for (const t of TARGETS) row.push(apply(data, an, t));
  for (let c = 0; c < row.length; c += 1) { const b = await sharp(row[c], { raw: { width: info.width, height: info.height, channels: 4 } }).resize(T, T).flatten({ background: "#e8ecf2" }).png().toBuffer(); tiles.push({ input: b, left: c * T, top: r * T }); }
}
await sharp({ create: { width: (TARGETS.length + 2) * T, height: specs.length * T, channels: 3, background: "#fff" } }).composite(tiles).png().toFile(out);
