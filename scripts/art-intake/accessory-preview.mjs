#!/usr/bin/env node
// Composes accessory layers over hair × outfit combinations for inspection.
//   node scripts/art-intake/accessory-preview.mjs <out-dir> hair:outfit:acc1+acc2 ...
import { mkdirSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
const root = path.resolve(import.meta.dirname, "../..");
const L = path.join(root, "art-intake/interchange/omar-3d/layers");
const [outDir, ...specs] = process.argv.slice(2); mkdirSync(outDir, { recursive: true });
const cv = await openCanvas(); const fs = await import("node:fs");
for (const spec of specs) {
  const [hair, outfit, accs = "", neck = ""] = spec.split(":");
  const list = [`outfit-${outfit}.png`, ...neck.split("+").filter(Boolean).map((a) => `acc-${a}.png`), ...accs.split("+").filter(Boolean).map((a) => `acc-${a}-under.png`), `hair-${hair}.png`, "face.png", `hair-${hair}-front.png`, ...accs.split("+").filter(Boolean).map((a) => `acc-${a}.png`)];
  const srcs = list.filter((f) => fs.existsSync(path.join(L, f))).map((f) => dataUrl(path.join(L, f)));
  writeDataUrl(path.join(outDir, `${spec.replace(/[:+]/g, "_")}.png`), await cv.call("compose", srcs, 418, 418));
}
await cv.close();
