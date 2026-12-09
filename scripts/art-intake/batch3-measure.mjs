#!/usr/bin/env node
// Batch 3 (artwork request 2): registers every template-A candidate against
// its reference with the request's edit mask, and records the residual
// (acceptance limit 15, artwork-request-2.md). Offline only.
//   node scripts/art-intake/batch3-measure.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const B = "art-intake/inbox/batch-3";
const KIT = "art-intake/reference-package/07-fitted-requests";
const L = "art-intake/interchange/omar-3d/layers";
const ORIG = "assets/characters/omar-3d.png";
const CROP = `${L}/hair-textured-crop.registered.png`;
const WAVES = `${L}/hair-swept-waves.registered.png`;
export const BATCH3 = {
  // id: [file, reference, edit mask]
  "elite-varsity": ["omar-3d__elite-varsity__v02.png", ORIG, "outfit"],
  "podium-jacket": ["omar-3d__podium-jacket__v02.png", ORIG, "outfit"],
  "podium-medal": ["omar-3d__podium-medal__v02.png", ORIG, "outfit"],
  "champion-coat": ["omar-3d__champion-coat__v02.png", ORIG, "cape"],
  "laurel-curltop": ["omar-3d__laurel-curltop__v01.png", ORIG, "hair"],
  "laurel-crop": ["omar-3d__laurel-crop__v01.png", CROP, "hair"],
  "laurel-sidepart": ["omar-3d__laurel-sidepart__v01.png", WAVES, "hair"],
  bomber: ["omar-3d__bomber__v01.png", ORIG, "outfit"],
  cardigan: ["omar-3d__cardigan__v01.png", ORIG, "outfit"],
  blazer: ["omar-3d__blazer__v01.png", ORIG, "outfit"],
  overshirt: ["omar-3d__overshirt__v01.png", ORIG, "outfit"],
  puffer: ["omar-3d__puffer__v01.png", ORIG, "outfit"],
  tee: ["omar-3d__tee__v01.png", ORIG, "outfit"],
  ...Object.fromEntries(["afro", "locs", "braids", "cornrows", "buzz", "bun", "wavylong", "fade"].map((s) => [`hair-${s}`, [`omar-3d__hair-${s}__v01.png`, ORIG, "hair"]])),
  ...Object.fromEntries(["round", "square", "cateye", "half", "shades"].map((s) => [`glasses-${s}`, [`omar-3d__glasses-${s}__v01.png`, ORIG, "face"]])),
  headphones: ["omar-3d__headphones__v01.png", ORIG, "outfit"],
  beanie: ["omar-3d__beanie__v01.png", CROP, "hair"],
  cap: ["omar-3d__cap__v01.png", CROP, "hair"],
  "elite-cap": ["omar-3d__elite-cap__v01.png", CROP, "hair"],
  "earrings-studs": ["omar-3d__earrings-studs__v01.png", ORIG, "face"],
};
if (import.meta.url === `file://${process.argv[1]}`) {
  const out = path.join(root, "art-intake/batch-3"); mkdirSync(path.join(out, "registered"), { recursive: true });
  const cv = await openCanvas(); const results = {};
  const only = process.argv.slice(2);
  for (const [id, [file, ref, mask]] of Object.entries(BATCH3)) {
    if (only.length && !only.includes(id)) continue;
    const reg = await cv.call("registerEdit", dataUrl(path.join(root, ref)), dataUrl(path.join(root, B, file)), dataUrl(path.join(root, KIT, `omar-3d.${mask}.edit-mask.png`)), { grow: 2, wide: true });
    writeDataUrl(path.join(out, "registered", `${id}.png`), reg.registered);
    writeDataUrl(path.join(out, "registered", `${id}.diff.png`), reg.diff);
    results[id] = { file, reference: ref, mask, residual: +reg.residual.toFixed(2), protectedMeanDelta: +reg.protectedMeanDelta.toFixed(1), protectedDrift: +reg.protectedDrift.toFixed(4), scale: +reg.transform.scale.toFixed(4), dx: +reg.transform.dx.toFixed(1), dy: +reg.transform.dy.toFixed(1) };
    console.log(id.padEnd(16), results[id].residual, results[id].protectedMeanDelta, results[id].scale);
  }
  await cv.close();
  writeFileSync(path.join(out, only.length ? "measure-partial.json" : "measure.json"), `${JSON.stringify(results, null, 2)}\n`);
}
