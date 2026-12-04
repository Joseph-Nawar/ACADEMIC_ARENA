#!/usr/bin/env node
// Podium medal for characters whose reward edit is a combined look (the medal is
// worn with a cloak and pin, so a clean per-character cutout is not recoverable):
// one clean medal (the donor, cut from Youssef's edit with canvas medalCut) is
// scaled and placed under each character's own neck. Writes overlays/<key>/neck-medal.png.
//   node scripts/art-intake/roster-medals-donor.mjs <key...>
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { geometry } from "./roster-geometry.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const IN = path.join(root, "art-intake/roster-171");
const L = JSON.parse(readFileSync(path.join(root, "docs/design/roster-intake-ledger.json"), "utf8")).sources;
const DONOR = "youssef";
const donorFile = path.join(IN, "donor-medal.png");
const cv = await openCanvas();
if (!existsSync(donorFile)) {
  const g = geometry(DONOR);
  const v = Object.values(L).find((s) => s.character === DONOR && s.kind === "rewards");
  const original = dataUrl(path.join(root, "assets/characters", `${DONOR}-3d.png`));
  const reg = dataUrl(path.join(IN, "registered", DONOR, `${path.basename(v.archive, ".png")}.registered.png`));
  const box = { x0: g.mx - 1.6 * g.d, x1: g.mx + 1.6 * g.d, y0: g.chin - 0.4 * g.d, y1: Math.min(417, g.chin + 4.5 * g.d) };
  const r = await cv.call("medalCut", original, reg, { box, chromaMax: 28, lumMax: 228, bridge: 2 });
  writeDataUrl(donorFile, r.png);
  console.log("donor medal cut from", DONOR, r.pixels, "px");
}
const gd = geometry(DONOR); const donor = dataUrl(donorFile);
for (const key of process.argv.slice(2)) {
  const g = geometry(key); const s = Math.min(1.15, g.d / gd.d);
  const r = await cv.call("affine", donor, { a: s, b: 0, e: g.mx - s * gd.mx, f: g.chin - s * gd.chin });
  writeDataUrl(path.join(IN, "overlays", key, "neck-medal.png"), r);
  console.log(key, "medal placed at scale", s.toFixed(2));
}
await cv.close();
