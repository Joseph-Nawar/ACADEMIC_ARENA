#!/usr/bin/env node
// Per-stage quality audit of a complete illustration. Reference = the original 1254 px PNG
// brought into the 418 frame with the recorded registration (lossless, 1254-wide canvas).
//   node scripts/hybrid/audit.mjs [outJson]
import { writeFileSync, statSync, mkdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { frame, encode, SRC } from "./derive.mjs";

const CASES = [["mariam", "mariam-3d__blazer__v01"], ["jude", "jude-3d__hair-buzz--top-denim__v01"], ["jude", "jude-3d__hair-wavybob--top-sweater__v01"], ["tariq", "tariq-3d__hair-crop--top-overshirt__v01"], ["zein", "zein-3d__blazer__v01"]];
const MINT = [191, 227, 217];
const tmp = path.join(import.meta.dirname, "../../.hybrid-audit"); mkdirSync(tmp, { recursive: true });

async function rgba(input, size) { // -> Buffer RGBA at size x size (Lanczos, alpha-aware)
  const s = sharp(input).ensureAlpha(); const m = await s.metadata();
  return (m.width === size ? s : s.resize(size, size, { kernel: "lanczos3" })).raw().toBuffer();
}
function over(buf) { const o = new Float32Array(buf.length / 4 * 3); for (let i = 0, j = 0; i < buf.length; i += 4, j += 3) { const a = buf[i + 3] / 255; for (let c = 0; c < 3; c += 1) o[j + c] = buf[i + c] * a + MINT[c] * (1 - a); } return o; }
const rmse = (a, b) => { let s = 0; for (let i = 0; i < a.length; i += 1) { const d = a[i] - b[i]; s += d * d; } return Math.sqrt(s / a.length); };
function alphaStats(buf, ref) {
  const n = buf.length / 4; let holes = 0, spill = 0, partial = 0;
  for (let i = 0; i < n; i += 1) { const a = buf[i * 4 + 3]; const r = ref[i * 4 + 3]; if (r >= 230 && a < 128) holes += 1; if (r <= 10 && a >= 128) spill += 1; if (a > 8 && a < 247) partial += 1; }
  return { holes, spill, partialPct: +(100 * partial / n).toFixed(2) };
}
function fragments(buf, size) { // opaque (a>=128) connected components other than the largest
  const n = size * size; const seen = new Uint8Array(n); const sizes = [];
  for (let s = 0; s < n; s += 1) { if (seen[s] || buf[s * 4 + 3] < 128) continue; let cnt = 0; const st = [s]; seen[s] = 1;
    while (st.length) { const q = st.pop(); cnt += 1; const x = q % size; const y = (q / size) | 0;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue; const r = ny * size + nx; if (!seen[r] && buf[r * 4 + 3] >= 128) { seen[r] = 1; st.push(r); } } }
    sizes.push(cnt); }
  sizes.sort((a, b) => b - a); return { islands: sizes.length - 1, islandPx: sizes.slice(1).reduce((a, b) => a + b, 0) };
}
const kb = (f) => +(statSync(f).size / 1024).toFixed(1);

const GRID = 916; // 458 CSS px at devicePixelRatio 2: what a Retina studio shows
const sharp1 = (buf) => { // mean gradient magnitude over opaque pixels (edge/detail energy)
  const n = GRID; let g = 0, c = 0;
  for (let y = 1; y < n - 1; y += 1) for (let x = 1; x < n - 1; x += 1) { const i = (y * n + x) * 4; if (buf[i + 3] < 128) continue;
    const l = (j) => 0.3 * buf[j] + 0.59 * buf[j + 1] + 0.11 * buf[j + 2];
    g += Math.abs(l(i + 4) - l(i - 4)) + Math.abs(l(i + n * 4) - l(i - n * 4)); c += 1; }
  return g / c;
};
const rows = [];
for (const [char, stem] of CASES) {
  const ref = await frame(char, stem, 1254, { snapAlpha: false });
  const refPng = await sharp(ref.data, { raw: ref.info }).png().toBuffer();
  const refG = await rgba(refPng, GRID); const refRGB = over(refG); const refS = sharp1(refG);
  const row = { stem, reference: { islands: fragments(await rgba(refPng, 418), 418).islands }, stages: {} };
  const add = async (name, file, nativeSize, extra = {}) => {
    const nat = await rgba(file, nativeSize); const g = await rgba(file, GRID);
    row.stages[name] = { px: nativeSize, rmse916: +rmse(over(g), refRGB).toFixed(2), sharpness: +(100 * sharp1(g) / refS).toFixed(0), ...fragments(nat, nativeSize), kb: kb(file), ...extra };
  };
  const regPng = path.join(SRC, "registered", char, `${stem}.registered.png`);
  await add("S1 registered PNG (canvas, 418)", regPng, 418);
  const regWebp = path.join(tmp, `${stem}.reg.webp`); await sharp(regPng).ensureAlpha().webp({ quality: 84, alphaQuality: 92, effort: 5 }).toFile(regWebp);
  await add("S2 S1 -> WebP q84 (shipped today)", regWebp, 418);
  for (const [size, q] of [[836, 82], [1254, 80]]) {
    const raw = await frame(char, stem, size); const png = path.join(tmp, `${stem}.${size}.png`); await sharp(raw.data, { raw: raw.info }).png().toFile(png);
    await add(`direct ${size} lossless PNG`, png, size);
    const f = path.join(tmp, `${stem}.${size}.webp`); await encode(raw, f, { quality: q });
    await add(`direct ${size} WebP q${q}`, f, size);
  }
  rows.push(row);
}
writeFileSync(process.argv[2] || path.join(tmp, "audit.json"), JSON.stringify(rows, null, 1));
console.log("rmse916 = RMS colour error vs the lossless 1254 reference, both viewed at 916 px (Retina studio); sharpness = edge energy, reference = 100");
for (const r of rows) { console.log("\n" + r.stem + "  (reference has " + r.reference.islands + " small islands at 418)"); for (const [k, v] of Object.entries(r.stages)) console.log("  " + k.padEnd(40), `rmse ${v.rmse916}`.padEnd(11), `sharp ${v.sharpness}`.padEnd(10), `islands ${v.islands}`.padEnd(11), v.kb + " KB"); }
