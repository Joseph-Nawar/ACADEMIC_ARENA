#!/usr/bin/env node
// Colourways for the roster outfit overlays (roster-outfits.mjs): each outfit
// layer's dominant material (canvas dominantSeeds) is recoloured with the
// seeded material recolour (OKLab shading kept per pixel, skin guarded) and
// shipped as a garment-only layer drawn over that outfit. The outfit's own
// colour, and colours too near it, are skipped. Only solid single-material
// garments are recoloured: hoodie, sweater, denim (cable-knit cardigans and dark
// blazers came out patchy, sheet 2026-12-03, so they keep their drawn colour).
// Per-outfit material tolerance where the default leaves part of the garment in its drawn colour.
const TOL = { "amara/hoodie": 0.07, "youssef/denim": 0.07, "kofi/denim": 0.07, "rami/denim": 0.07 };
// More material seeds where a second tone of the garment (a sleeve in shadow) was left uncoloured.
const SEEDS = { "malek/hoodie": 20, "salwa/hoodie": 20, "amara/hoodie": 20, "ari/hoodie": 20, "zahra/hoodie": 20 };
export const RECOLOURABLE = ["hoodie", "sweater", "denim"];
// Writes art-intake/roster-171/overlays/<key>/top-<value>.<colour>.png.
//   node scripts/art-intake/roster-outfit-colours.mjs <key> [key ...]
import { existsSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { OUTFITS } from "./roster-accepted.mjs";
import { TOP_COLOURS } from "./roster-colours.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const IN = path.join(root, "art-intake/roster-171/overlays");
await import("../../assets/avatar-v2/catalog.js");
const C = globalThis.AcademicArenaAvatarCatalog;
const cloth = (c) => C.palettes.clothColors[c][1];
const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const dist = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));
// Six colourways, none within 70 (RGB) of the outfit's own colour.
export const outfitColourways = (mean) => TOP_COLOURS.filter((c) => dist(cloth(c), mean) > 70).slice(0, 6);
if (import.meta.url === `file://${process.argv[1]}`) {
  const cv = await openCanvas(); const report = {};
  for (const key of process.argv.slice(2)) for (const top of (OUTFITS[key] || []).filter((t) => RECOLOURABLE.includes(t))) {
    const file = path.join(IN, key, `top-${top}.png`); if (!existsSync(file)) continue;
    const src = dataUrl(file);
    const { seeds, mean } = await cv.call("dominantSeeds", src, SEEDS[`${key}/${top}`] || 8);
    if (!seeds.length) continue;
    const colours = outfitColourways(mean); report[`${key}/${top}`] = { mean, colours };
    for (const colour of colours) {
      // Dark knits (maroon sweaters) have deep shading that a tight tolerance leaves in the old colour:
      // a wider tolerance, then every dark pixel the recolour left beside it takes the new colour.
      const knit = top === "sweater";
      const r = await cv.call("recolorLayer", src, { match: { dark: true, lMax: -1, chromaMax: 0 }, target: cloth(colour), contrast: 1, material: { seeds, abTol: TOL[`${key}/${top}`] || (knit ? 0.045 : 0.035), only: true, minIsland: 30, fillHoles: false, edge: 2 } });
      const filled = knit ? (await cv.call("darkFill", r.png, src, { lumMax: 120, reach: 12, warm: true })).png : r.png;
      const png = knit ? (await cv.call("warmOnly", filled, src)).png : filled;
      // Objects of another hue on the garment (a notebook, a strap) keep their own colour.
      const guarded = knit ? png : (await cv.call("hueGuard", png, src, { tol: 28, satMin: 0.14 })).png;
      writeDataUrl(path.join(IN, key, `top-${top}.${colour}.png`), guarded);
    }
    console.log(key, top, mean, colours.join(" "));
  }
  await cv.close();
}
