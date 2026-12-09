#!/usr/bin/env node
// Champion cape for characters whose reward edit is a combined look (cape, medal
// and pin on the original outfit): the cape layer is the cloak's own material
// only (canvas capeCut), never the outfit under it, so it can be worn over every
// outfit. Writes overlays/<key>/back-cape.png.
//   node scripts/art-intake/roster-capes.mjs <key> [key ...]
import { readFileSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { geometry } from "./roster-geometry.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const IN = path.join(root, "art-intake/roster-171");
const L = JSON.parse(readFileSync(path.join(root, "docs/design/roster-intake-ledger.json"), "utf8")).sources;
// Per-character tuning: extra exclusion shapes (objects that are maroon/gold but not cape) and maroon rule overrides.
const TUNE = {};
const cv = await openCanvas();
for (const key of process.argv.slice(2)) {
  const g = geometry(key);
  const v = Object.values(L).find((s) => s.character === key && s.kind === "rewards");
  if (!v) { console.log(key, "no combined source"); continue; }
  const reg = dataUrl(path.join(IN, "registered", key, `${path.basename(v.archive, ".png")}.registered.png`));
  const t = TUNE[key] || {};
  const head = { cx: g.mx, cy: g.my - 0.5 * g.d, rx: 2.0 * g.d, ry: 1.5 * g.d };
  const r = await cv.call("capeCut", reg, { exclude: [head, g.face, ...(t.exclude || [])], minIsland: t.minIsland || 1500, maroon: { bOverG: 0.95, ...(t.maroon || {}) } });
  writeDataUrl(path.join(IN, "overlays", key, "back-cape.png"), r.png);
  console.log(key, "cape", r.pixels, "px");
}
await cv.close();
