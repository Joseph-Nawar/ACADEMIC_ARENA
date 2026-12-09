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
import { COMBINED_REWARD_REGIONS } from "./roster-regions.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const IN = path.join(root, "art-intake/roster-171");
export const REWARD_MAP = { "elite-varsity": ["top", "varsity"], "podium-medal": ["neck", "medal"], "champion-coat": ["back", "cape"] };
const L = JSON.parse(readFileSync(path.join(root, "docs/design/roster-intake-ledger.json"), "utf8")).sources;
const cv = await openCanvas();
const COMBINED = process.argv.includes("--combined");
// --all: every reward source, whatever its registration residual (owner
// decision 2026-12-03: the rendered result decides, the residual is evidence).
const ALL = process.argv.includes("--all");
for (const key of process.argv.slice(2).filter((a) => !a.startsWith("--"))) {
  if (COMBINED) { console.log(key, await splitCombined(cv, key)); continue; }
  const g = geometry(key);
  const original = dataUrl(path.join(root, "assets/characters", `${key}-3d.png`));
  // Head zone ends at the mouth: collars behind the neck belong to the garment.
  const head = { cx: g.mx, cy: g.my - 0.5 * g.d, rx: 2.0 * g.d, ry: 1.5 * g.d };
  const mask = await cv.call("shapeMask", 418, 418, { add: [{ x0: 0, y0: 0, x1: 417, y1: 417 }], sub: [g.face, head] });
  const out = path.join(IN, "overlays", key); mkdirSync(out, { recursive: true });
  for (const [id, v] of Object.entries(L)) {
    if (v.character !== key || v.kind !== "reward" || (v.registration !== "pass" && !ALL)) continue;
    const item = Object.keys(REWARD_MAP).find((k) => v.archive.includes(`__${k}__`));
    if (!item) continue;
    const [field, value] = REWARD_MAP[item];
    const reg = dataUrl(path.join(IN, "registered", key, `${path.basename(v.archive, ".png")}.registered.png`));
    // Garments (varsity, coat): solid, holes filled. Medal: only the medal's
    // own materials inside a medal box from the character's geometry (not the
    // re-rendered body around it).
    const garment = field !== "neck";
    const medalBox = [g.mx - 1.6 * g.d, g.chin - 0.5 * g.d, g.mx + 1.6 * g.d, Math.min(417, g.chin + 4.5 * g.d)];
    // Rana's medal is gold (recoloured to silver afterwards by
    // roster-silver.mjs), so it is taken as the whole changed region.
    const layer = garment || key === "rana"
      ? await cv.call("deltaLayer", original, reg, mask, { threshold: garment ? 34 : 40, soft: 10, minIsland: garment ? 300 : 60, grow: 2, fillHoles: garment })
      : { png: (await cv.call("regionSplit", original, reg, { head, face: g.face, medal: medalBox, pin: [0, 0, 0, 0] })).medal.png, pixels: 0 };
    writeDataUrl(path.join(out, `${field}-${value}.png`), layer.png);
    console.log(`${key} ${item} -> ${field}.${value}: ${layer.pixels} px`);
  }
}
await cv.close();

// Combined reward edits (pin + medal + cape in one image): split by material
// and components (canvas rewardSplit) into neck.elitepin, neck.medal and
// back.cape overlays, each inspected before acceptance.
export async function splitCombined(cvx, key) {
  const g = geometry(key);
  const v = Object.values(L).find((s) => s.character === key && s.kind === "rewards" && (s.registration === "pass" || ALL));
  if (!v) return null;
  const original = dataUrl(path.join(root, "assets/characters", `${key}-3d.png`));
  const reg = dataUrl(path.join(IN, "registered", key, `${path.basename(v.archive, ".png")}.registered.png`));
  const head = { cx: g.mx, cy: g.my - 0.5 * g.d, rx: 2.0 * g.d, ry: 1.5 * g.d };
  const medalBox = { x0: g.mx - 1.3 * g.d, x1: g.mx + 1.3 * g.d, y0: g.chin - 0.4 * g.d, y1: Math.min(417, g.chin + 4 * g.d) };
  const box = COMBINED_REWARD_REGIONS[key];
  const r = box ? await cvx.call("regionSplit", original, reg, { head, face: g.face, medal: box.medal, pin: box.pin }) : await cvx.call("rewardSplit", original, reg, { head, face: g.face, medalBox });
  const out = path.join(IN, "overlays", key); mkdirSync(out, { recursive: true });
  for (const [name, file] of [["cape", "back-cape"], ["medal", "neck-medal"], ["pin", "neck-elitepin"]]) writeDataUrl(path.join(out, `${file}.png`), r[name].png);
  return Object.fromEntries(Object.entries(r).map(([k, x]) => [k, x.pixels]));
}
