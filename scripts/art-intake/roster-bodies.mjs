#!/usr/bin/env node
// Replacement garments (2026-12-04 compositing rework). A garment is not the
// "changed pixels" over the original any more (that could not erase the old
// garment and carried the re-render noise of the whole body). The layer is the
// registered edit's whole body outside the head zone: the old garment, its
// shadows and its straps are simply not drawn. The head comes from a
// separate layer (head.png: the original's head zone; hair-<style>.png: a
// style's head), so hairstyle and outfit stay independent.
//   top-<value>.png   edit body, head zone cleared, own hair taken off as for
//                     the head-swap styles (OLD_HAIR)
//   head.png          the original's own head (zone, face, neck, hair)
//   node scripts/art-intake/roster-bodies.mjs <key> [key ...]
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { geometry, SCARF } from "./roster-geometry.mjs";
import { regions } from "./roster-styles.mjs";
import { OUTFITS } from "./roster-accepted.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const IN = path.join(root, "art-intake/roster-171");
const L = JSON.parse(readFileSync(path.join(root, "docs/design/roster-intake-ledger.json"), "utf8")).sources;
const INDIVIDUAL = { blazer: "blazer", cardigan: "cardigan", "sage-hoodie": "hoodie" };
const REWARD = { "elite-varsity": "varsity", "champion-coat": "coat" };
// How far down (in d below the chin) the edit's own hair is taken off its
// body. A combined look carries a new hairstyle that can fall over the
// shoulder (Mira's braids); the generic depth stops at the mouth.
// Characters whose garments are whole-body replacements (rolled out one by one).
export const REPLACED = ["mira", "mariam", "nour2"];
export const BODY_HAIR_DEPTH = { mira: 3.2, nour2: 3.2, mariam: 2.4 };
// Mean colour of the character's hair (the deeper removal follows only hair-coloured pixels, never a dark garment).
// Objects that are dark or hair-coloured but not hair (headphone cups): never taken off.
export const PROTECT = { nour2: [{ cx: 228, cy: 172, rx: 62, ry: 30 }], mira: [{ cx: 228, cy: 215, rx: 70, ry: 40 }] };
export const HAIR_REF = { mira: [42, 26, 19] };
// The edit that shows `value` on this character: individual edits and the
// combined looks (their own new hairstyle is removed with the head zone).
export function garmentSource(key, value) {
  for (const v of Object.values(L)) {
    if (v.character !== key) continue;
    const id = v.archive.split("__")[1];
    const got = v.kind === "outfit" ? INDIVIDUAL[id] : v.kind === "combined_look" ? id.split("--top-")[1] : v.kind === "reward" ? REWARD[id.replace(/^.*?$/u, id)] : null;
    if (got === value) return path.join(IN, "registered", key, `${path.basename(v.archive, ".png")}.registered.png`);
  }
  return null;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const cv = await openCanvas();
  for (const key of process.argv.slice(2)) {
    const g = geometry(key);
    const out = path.join(IN, "overlays", key); mkdirSync(out, { recursive: true });
    const original = dataUrl(path.join(root, "assets/characters", `${key}-3d.png`));
    const r = regions(g, key);
    // The original's own head, with its own hair kept (hair beyond the zone
    // follows the zone outward, as in the head-swap styles).
    const dd = BODY_HAIR_DEPTH[key];
    const hairRef = HAIR_REF[key] || (dd ? await cv.call("hairMean", original, { zone: r.zone, yMax: Math.round(g.my) }) : null);
    // Own hair that falls below the zone is part of the head layer, as deep as the body's removal.
    const own = await cv.call("headSwap", original, original, { ...r, oldHairTo: 0, oldHairFade: 0, ...(dd ? { hairTo: Math.round(g.chin + dd * g.d), hairRef, hairTol: 75, hairLum: 150, hairClose: 3, keep: PROTECT[key] || [] } : {}) });
    writeDataUrl(path.join(out, "head.png"), own.head);
    // The original outfit's body, for other hairstyles: the old hair removed as deep as the replaced outfits.
    if (dd) writeDataUrl(path.join(out, "body.png"), (await cv.call("headSwap", original, original, { ...r, oldHairTo: Math.round(g.chin + dd * g.d), oldHairFade: 0, hairRef, hairTol: 75, hairLum: 150, hairClose: 3, keep: PROTECT[key] || [] })).body);
    for (const value of [...(OUTFITS[key] || []), "varsity", "coat"]) {
      const src = garmentSource(key, value); if (!src) { console.log(`${key} ${value}: no source`); continue; }
      const edit = dataUrl(src);
      const depth = BODY_HAIR_DEPTH[key]; const res = await cv.call("headSwap", edit, edit, depth ? { ...r, oldHairTo: Math.round(g.chin + depth * g.d), oldHairFade: 0, hairRef, hairTol: 45, keep: PROTECT[key] || [] } : r);
      writeDataUrl(path.join(out, `top-${value}.png`), res.body);
      console.log(`${key} top.${value}`);
    }
  }
  await cv.close();
}
