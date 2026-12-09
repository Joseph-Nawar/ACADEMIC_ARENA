#!/usr/bin/env node
// Everyday outfit overlays for roster characters: the outfit edit's body
// region over the character's own head (the method proven for the reward
// garments). Individual edits: blazer -> top.blazer, cardigan ->
// top.cardigan, sage-hoodie -> top.hoodie. Combined looks
// (hair-X--top-Y) -> top.Y (their hairstyle is handled separately). An edit
// whose key is the character's own drawn garment is skipped (one key, one
// drawing). Writes art-intake/roster-171/overlays/<key>/top-<value>.png.
//   node scripts/art-intake/roster-outfits.mjs <key> [key ...]
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { geometry } from "./roster-geometry.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const IN = path.join(root, "art-intake/roster-171");
const L = JSON.parse(readFileSync(path.join(root, "docs/design/roster-intake-ledger.json"), "utf8")).sources;
await import("../../assets/avatar-v2/catalog.js"); await import("../../assets/avatar-v2/render.js");
await import("../../assets/avatar-v2/illustrated-manifest.js"); await import("../../assets/avatar-v2/illustrated.js");
const I = globalThis.AcademicArenaAvatarRenderer.illustrated;
const INDIVIDUAL = { blazer: "blazer", cardigan: "cardigan", "sage-hoodie": "hoodie" };
export function outfitFor(v) {
  const id = v.archive.split("__")[1];
  if (v.kind === "outfit") return INDIVIDUAL[id] || null;
  if (v.kind === "combined_look") return id.split("--top-")[1] || null;
  return null;
}
const cv = await openCanvas();
for (const key of process.argv.slice(2)) {
  const g = geometry(key); const native = I.nativeLook(key).top;
  const original = dataUrl(path.join(root, "assets/characters", `${key}-3d.png`));
  const head = { cx: g.mx, cy: g.my - 0.5 * g.d, rx: 2.0 * g.d, ry: 1.5 * g.d };
  const mask = await cv.call("shapeMask", 418, 418, { add: [{ x0: 0, y0: 0, x1: 417, y1: 417 }], sub: [g.face, head] });
  const out = path.join(IN, "overlays", key); mkdirSync(out, { recursive: true });
  for (const v of Object.values(L)) {
    if (v.character !== key) continue;
    const top = outfitFor(v); if (!top) continue;
    if (top === native) { console.log(`${key} ${v.archive.split("/").pop()}: skipped (own garment key ${top})`); continue; }
    const reg = dataUrl(path.join(IN, "registered", key, `${path.basename(v.archive, ".png")}.registered.png`));
    const layer = await cv.call("deltaLayer", original, reg, mask, { threshold: 34, soft: 10, minIsland: 300, grow: 2, fillHoles: true });
    writeDataUrl(path.join(out, `top-${top}.png`), layer.png);
    console.log(`${key} ${v.archive.split("/").pop()} -> top.${top}`);
  }
}
await cv.close();
