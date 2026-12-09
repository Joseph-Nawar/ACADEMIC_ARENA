#!/usr/bin/env node
// Accessory overlays from the roster accessory edits (one image per character
// with glasses plus headphones or a lanyard): each accessory is the edit's
// changed pixels inside its own region (geometry from the eyes), drawn over
// the untouched illustration.
//   glasses: a band across the eyes, frame material only (dark, low chroma)
//            -> glasses.round
//   neck:    below the chin -> neck.headphones or neck.lanyard
// Writes art-intake/roster-171/overlays/<key>/glasses-round.png and
// neck-<value>.png for review.
//   node scripts/art-intake/roster-accessories.mjs <key> [key ...]
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { geometry } from "./roster-geometry.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const IN = path.join(root, "art-intake/roster-171");
const L = JSON.parse(readFileSync(path.join(root, "docs/design/roster-intake-ledger.json"), "utf8")).sources;
// The neck item each accessory edit draws (by inspection of the edits).
export const ACCESSORY_NECK = { nour2: "lanyard", youssef: "headphones", amara: "headphones", tariq: "headphones", kofi: "headphones", rami: "headphones", jude: "lanyard", mira: "lanyard", leo: "headphones" };
if (import.meta.url === `file://${process.argv[1]}`) {
  const cv = await openCanvas();
  for (const key of process.argv.slice(2)) {
    const v = Object.values(L).find((s) => s.character === key && s.kind === "accessories");
    if (!v) continue;
    const g = geometry(key);
    const original = dataUrl(path.join(root, "assets/characters", `${key}-3d.png`));
    const reg = dataUrl(path.join(IN, "registered", key, `${path.basename(v.archive, ".png")}.registered.png`));
    const out = path.join(IN, "overlays", key); mkdirSync(out, { recursive: true });
    const eyes = { cx: g.mx, cy: g.my + 0.05 * g.d, rx: 1.75 * g.d, ry: 0.62 * g.d };
    const gm = await cv.call("shapeMask", 418, 418, { add: [eyes] });
    const glasses = await cv.call("deltaLayer", original, reg, gm, { threshold: 40, soft: 10, minIsland: 40, grow: 1, require: { lumMax: 95, chromaMax: 70 } });
    writeDataUrl(path.join(out, "glasses-round.png"), glasses.png);
    const neckItem = ACCESSORY_NECK[key];
    const neckBox = { x0: g.mx - 3.2 * g.d, x1: g.mx + 3.2 * g.d, y0: g.chin - 0.6 * g.d, y1: Math.min(417, g.chin + 4.5 * g.d) };
    const nm = await cv.call("shapeMask", 418, 418, { add: [neckBox], sub: [g.face] });
    const neck = await cv.call("deltaLayer", original, reg, nm, { threshold: 40, soft: 10, minIsland: 150, grow: 2, fillHoles: neckItem === "headphones", ...(neckItem === "headphones" ? { require: { lumMax: 140, chromaMax: 60 } } : {}) });
    writeDataUrl(path.join(out, `neck-${neckItem}.png`), neck.png);
    console.log(`${key}: glasses ${glasses.pixels} px, ${neckItem} ${neck.pixels} px`);
  }
  await cv.close();
}
