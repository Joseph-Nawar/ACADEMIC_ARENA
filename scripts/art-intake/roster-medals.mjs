#!/usr/bin/env node
// Podium medal for characters with an individual medal edit: the pendant and
// its chain/ribbon only (canvas medalCut), over any outfit.
// Writes overlays/<key>/neck-medal.png.   node scripts/art-intake/roster-medals.mjs <key...>
import { readFileSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { geometry } from "./roster-geometry.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const IN = path.join(root, "art-intake/roster-171");
const L = JSON.parse(readFileSync(path.join(root, "docs/design/roster-intake-ledger.json"), "utf8")).sources;
// rana's medal is drawn gold (roster-silver.mjs then recolours it to silver).
const TUNE = { rana: { chromaMax: 170, lumMin: 70, lumMax: 250, diff: 60 } };
const cv = await openCanvas();
for (const key of process.argv.slice(2)) {
  const g = geometry(key);
  const v = Object.values(L).find((s) => s.character === key && s.kind === "reward" && s.archive.includes("__podium-medal__")) || Object.values(L).find((s) => s.character === key && s.kind === "rewards");
  if (!v) { console.log(key, "no medal source"); continue; }
  const original = dataUrl(path.join(root, "assets/characters", `${key}-3d.png`));
  const reg = dataUrl(path.join(IN, "registered", key, `${path.basename(v.archive, ".png")}.registered.png`));
  const box = { x0: g.mx - 1.6 * g.d, x1: g.mx + 1.6 * g.d, y0: g.chin - 0.4 * g.d, y1: Math.min(417, g.chin + 4.5 * g.d) };
  const r = await cv.call("medalCut", original, reg, { box, chromaMax: 28, lumMax: 228, bridge: 2, ...(TUNE[key] || {}) });
  writeDataUrl(path.join(IN, "overlays", key, "neck-medal.png"), r.png);
  console.log(key, "medal", r.pixels, "px");
}
await cv.close();
