#!/usr/bin/env node
// Controlled rendering comparison, stages A/B (C and D come from the app itself).
//   node scripts/hybrid/ab.mjs <outDir>
// A  original 1254 PNG, drawn directly.
// B  the same picture through the production chain: registered 418 PNG (canvas) -> WebP q84 (what the hybrid ships today).
// B0 diagnostic: 1254 -> 418 with a Lanczos resize straight from the source (no canvas registration), lossless.
// B2 diagnostic: 1254 -> 916 Lanczos, WebP q90 (a 2x derivative made directly from the source).
// All are shown in the same 458 CSS px box on the stage colour at devicePixelRatio 2 in the same Chromium.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { chromium } from "playwright";

const SRC = "/Users/nawar/Downloads/ACADEMIC_ARENA/.worktrees/roster-intake/art-intake/roster-171";
const out = path.resolve(process.argv[2] || "ab-out"); mkdirSync(out, { recursive: true });
const CASES = [
  ["mariam-blazer", "mariam", "mariam-3d__blazer__v01"],
  ["jude-denim", "jude", "jude-3d__hair-buzz--top-denim__v01"],
  ["jude-sweater", "jude", "jude-3d__hair-wavybob--top-sweater__v01"],
  ["tariq-overshirt", "tariq", "tariq-3d__hair-crop--top-overshirt__v01"],
  ["zein-blazer", "zein", "zein-3d__blazer__v01"],
];
const files = {};
for (const [id, ch, stem] of CASES) {
  const src = path.join(SRC, "candidates", ch, `${stem}.png`);
  const reg = path.join(SRC, "registered", ch, `${stem}.registered.png`);
  const d = path.join(out, "files"); mkdirSync(d, { recursive: true });
  files[id] = { A: src };
  await sharp(reg).ensureAlpha().webp({ quality: 84, alphaQuality: 92, effort: 5 }).toFile(path.join(d, `${id}.B.webp`)); files[id].B = path.join(d, `${id}.B.webp`);
  await sharp(src).ensureAlpha().resize(418, 418, { kernel: "lanczos3" }).png().toFile(path.join(d, `${id}.B0.png`)); files[id].B0 = path.join(d, `${id}.B0.png`);
  await sharp(src).ensureAlpha().resize(916, 916, { kernel: "lanczos3" }).webp({ quality: 90, alphaQuality: 100, effort: 5 }).toFile(path.join(d, `${id}.B2.webp`)); files[id].B2 = path.join(d, `${id}.B2.webp`);
}
const html = `<!doctype html><meta charset=utf-8><style>body{margin:0;background:#fff}#s{width:458px;height:458px;background:rgb(191,227,217);display:block}img{width:458px;height:458px;display:block;image-rendering:auto}</style><div id=s><img id=i></div>`;
const htmlPath = path.join(out, "bench.html"); writeFileSync(htmlPath, html);
const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 500, height: 500 }, deviceScaleFactor: 2 })).newPage();
await page.goto("file://" + htmlPath);
for (const [id, set] of Object.entries(files)) for (const [stage, file] of Object.entries(set)) {
  await page.evaluate(async (u) => { const i = document.getElementById("i"); i.src = u; await i.decode(); }, "file://" + file);
  await page.locator("#s").screenshot({ path: path.join(out, `${stage}-${id}.png`) });
}
await b.close(); console.log("ok", out);
