#!/usr/bin/env node
// Reward overlays for roster characters from registration-passing reward
// sources (ledger). A reward edit keeps the character's own hair and face,
// so the reward is the registered edit's changed pixels outside the head
// zone, drawn over the untouched illustration (overlay model): no slot seams.
//   elite-varsity -> top.varsity   podium-medal -> neck.medal
//   champion-coat -> back.cape (Omar's "Champion coat & cape" mapping)
// Writes art-intake/roster-171/overlays/<key>/<field>-<value>.png for review.
//   node scripts/art-intake/roster-rewards.mjs <key> [key ...]
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { geometry } from "./roster-geometry.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const IN = path.join(root, "art-intake/roster-171");
export const REWARD_MAP = { "elite-varsity": ["top", "varsity"], "podium-medal": ["neck", "medal"], "champion-coat": ["back", "cape"] };
const L = JSON.parse(readFileSync(path.join(root, "docs/design/roster-intake-ledger.json"), "utf8")).sources;
const cv = await openCanvas();
for (const key of process.argv.slice(2)) {
  const g = geometry(key);
  const original = dataUrl(path.join(root, "assets/characters", `${key}-3d.png`));
  // Head zone ends at the mouth: collars behind the neck belong to the garment.
  const head = { cx: g.mx, cy: g.my - 0.5 * g.d, rx: 2.0 * g.d, ry: 1.5 * g.d };
  const mask = await cv.call("shapeMask", 418, 418, { add: [{ x0: 0, y0: 0, x1: 417, y1: 417 }], sub: [g.face, head] });
  const out = path.join(IN, "overlays", key); mkdirSync(out, { recursive: true });
  for (const [id, v] of Object.entries(L)) {
    if (v.character !== key || v.kind !== "reward" || v.registration !== "pass") continue;
    const item = Object.keys(REWARD_MAP).find((k) => v.archive.includes(`__${k}__`));
    if (!item) continue;
    const [field, value] = REWARD_MAP[item];
    const reg = dataUrl(path.join(IN, "registered", key, `${path.basename(v.archive, ".png")}.registered.png`));
    // Garments (varsity, coat): solid, holes filled. Medal: a small object.
    const garment = field !== "neck";
    const layer = await cv.call("deltaLayer", original, reg, mask, { threshold: garment ? 34 : 40, soft: 10, minIsland: garment ? 300 : 60, grow: 2, fillHoles: garment });
    writeDataUrl(path.join(out, `${field}-${value}.png`), layer.png);
    console.log(`${key} ${item} -> ${field}.${value}: ${layer.pixels} px`);
  }
}
await cv.close();
