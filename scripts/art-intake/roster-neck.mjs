#!/usr/bin/env node
// Neck accessories as precise cosmetics (2026-12-04 compositing rework). The
// old extraction took every changed pixel below the chin, which carried the
// outlines of the redrawn body, a denim jacket and a printed shirt. Now:
//   lanyard:    strap = navy material inside a box; clip and card = hand-
//               annotated rectangles on the edit (cutout). Nothing else.
//   headphones: changed dark neutral pixels (ear cups and band) inside a
//               tight neck box, opened so thin outlines cannot join.
//   node scripts/art-intake/roster-neck.mjs <key> [key ...]
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { geometry } from "./roster-geometry.mjs";
import { ACCESSORY_NECK } from "./roster-accessories.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const IN = path.join(root, "art-intake/roster-171");
const L = JSON.parse(readFileSync(path.join(root, "docs/design/roster-intake-ledger.json"), "utf8")).sources;
// Hand annotation on the 418 px registered edit (gridded crops).
export const LANYARD = {
  mira: { strapBox: { x0: 215, x1: 290, y0: 215, y1: 300 }, sumMax: 330, bOverR: 35, bOverG: 25, rects: [{ x0: 242, y0: 307, x1: 269, y1: 341, r: 4 }, { x0: 251, y0: 295, x1: 260, y1: 312, r: 2 }] },
  nour2: { strapBox: { x0: 175, x1: 266, y0: 155, y1: 266 }, sumMax: 200, rects: [{ x0: 235, y0: 288, x1: 270, y1: 321, r: 4 }, { x0: 244, y0: 261, x1: 253, y1: 288, r: 2 }] },
  jude: { strapBox: { x0: 200, x1: 276, y0: 210, y1: 286 }, sumMax: 260, rects: [{ x0: 240, y0: 299, x1: 268, y1: 335, r: 4 }, { x0: 243, y0: 281, x1: 253, y1: 302, r: 2 }] },
};
// Headphones: [cx, cy, rx, ry] of each cup and of each visible stretch of band
// (the band behind the neck is hidden by the head), read on gridded 4x crops
// of the registered edits.
export const HEADPHONES = {
  youssef: { cups: [[189, 174, 18, 24], [241, 175, 23, 25]], bands: [[186, 146, 12, 8], [256, 142, 16, 11]] },
  amara: { cups: [[223, 194, 22, 22], [280, 198, 17, 23]], bands: [[198, 172, 10, 14], [278, 170, 18, 8]] },
  tariq: { cups: [[199, 166, 25, 24], [256, 167, 16, 24]], bands: [[171, 142, 9, 13], [270, 147, 10, 12]] },
  kofi: { cups: [[208, 167, 22, 23], [258, 168, 18, 24]], bands: [[183, 144, 9, 14], [260, 141, 13, 9]] },
  rami: { cups: [[195, 151, 25, 26], [268, 155, 18, 25]], bands: [[163, 128, 12, 17]] },
  leo: { cups: [[190, 194, 25, 28], [260, 192, 19, 29]], bands: [] },
};
if (import.meta.url === `file://${process.argv[1]}`) {
  const cv = await openCanvas();
  for (const key of process.argv.slice(2)) {
    const item = ACCESSORY_NECK[key]; if (!item) continue;
    const v = Object.values(L).find((s) => s.character === key && s.kind === "accessories");
    const reg = dataUrl(path.join(IN, "registered", key, `${path.basename(v.archive, ".png")}.registered.png`));
    const original = dataUrl(path.join(root, "assets/characters", `${key}-3d.png`));
    const out = path.join(IN, "overlays", key); mkdirSync(out, { recursive: true });
    let r;
    if (item === "lanyard") {
      const c = LANYARD[key]; if (!c) { console.log(`${key}: no lanyard annotation`); continue; }
      r = await cv.call("cutout", reg, { rects: c.rects, material: { box: c.strapBox, sumMax: c.sumMax, bOverR: c.bOverR ?? 20, bOverG: c.bOverG ?? 15 }, open: 1, minIsland: 40 });
    } else {
      const h = HEADPHONES[key]; if (!h) { console.log(`${key}: no headphones annotation`); continue; }
      const ellipses = [...h.cups.flatMap(([cx, cy, rx, ry]) => [{ cx, cy, rx: rx * 0.78, ry: ry * 0.8, all: true }, { cx, cy, rx: rx * 1.18, ry: ry * 1.14, chromaMax: 42 }]), ...h.bands.map(([cx, cy, rx, ry]) => ({ cx, cy, rx, ry }))];
      r = await cv.call("cutout", reg, { ellipses, open: 0, minIsland: 40 });
    }
    writeDataUrl(path.join(out, `neck-${item}.png`), r.png);
    console.log(`${key} neck.${item}: ${r.pixels} px`);
  }
  await cv.close();
}
