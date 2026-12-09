#!/usr/bin/env node
// Builds Omar's first garment-edit kit (both families): a solid edit mask for
// the whole varsity jacket (body from the PoC colour mask, sleeves and cuffs
// from seeded region fills, closed to include its ink lines, snaps and
// stripes), the protected-region mask (everything else on the figure), the
// "transparent = edit" image used by image-editing tools, and a magenta guide.
//   node scripts/art-intake/omar-masks.mjs <out-dir>
import { mkdirSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const out = path.resolve(process.argv[2] || "art-intake/reference-package/05-omar-garment-edit"); mkdirSync(out, { recursive: true });
const KITS = [
  { stem: "omar-ink", seeds: [[0.08, 0.53], [0.15, 0.55], [0.25, 0.56], [0.12, 0.47], [0.95, 0.77], [0.9, 0.8]], fill: { stopL: 0.22, radius: 4 }, close: 9 },
  { stem: "omar-3d", seeds: [[0.3, 0.6], [0.28, 0.5], [0.45, 0.68], [0.78, 0.65], [0.75, 0.52], [0.36, 0.78], [0.7, 0.75], [0.8, 0.74], [0.62, 0.74]], fill: { edge: 9, reach: 95, radius: 2 }, close: 2 },
];
const cv = await openCanvas();
for (const kit of KITS) {
  const original = dataUrl(path.join(root, "assets/characters", `${kit.stem}.png`));
  const body = await cv.call("closeMask", dataUrl(path.join(root, "poc/illustrated/masks", `${kit.stem}.jacket.mask.png`)), original, kit.close);
  const edit = await cv.call("fillMask", original, kit.seeds, { ...kit.fill, baseMaskSrc: body });
  const keep = await cv.call("protectedMask", original, edit);
  const { hole, guide } = await cv.call("editKit", original, edit);
  writeDataUrl(path.join(out, `${kit.stem}.png`), original);
  writeDataUrl(path.join(out, `${kit.stem}.jacket.edit-mask.png`), edit);
  writeDataUrl(path.join(out, `${kit.stem}.jacket.protected-mask.png`), keep);
  writeDataUrl(path.join(out, `${kit.stem}.jacket.erased.png`), hole);
  writeDataUrl(path.join(out, `${kit.stem}.jacket.guide.png`), guide);
  console.log(`${kit.stem}: edit mask, protected mask, erased image and guide written`);
}
await cv.close();
