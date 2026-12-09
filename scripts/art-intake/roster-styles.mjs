#!/usr/bin/env node
// Hairstyles and headscarf styles for one-illustration roster characters by
// head swap (canvas headSwap). The head zone is the one the outfit overlays
// leave untouched, so any style works with any outfit overlay. Writes, per
// character, art-intake/roster-171/overlays/<key>/body.png (the original
// without the head zone) and hair-<style>.png or headwear-<style>.png (a
// headscarf style replaces the character's own headscarf).
//   node scripts/art-intake/roster-styles.mjs <key> [key ...]
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { openCanvas, dataUrl, writeDataUrl } from "./canvas.mjs";
import { geometry, SCARF } from "./roster-geometry.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const IN = path.join(root, "art-intake/roster-171");
const L = JSON.parse(readFileSync(path.join(root, "docs/design/roster-intake-ledger.json"), "utf8")).sources;
await import("../../assets/avatar-v2/catalog.js"); await import("../../assets/avatar-v2/render.js");
await import("../../assets/avatar-v2/illustrated-manifest.js"); await import("../../assets/avatar-v2/illustrated.js");
const I = globalThis.AcademicArenaAvatarRenderer.illustrated;
// Style id in the source name -> catalogue value.
const HAIR = { bob: "wavybob", crop: "crop", fade: "fade", sidepart: "sidepart", afro: "afro", braids: "braids", bun: "bun", cornrows: "cornrows", wavylong: "wavylong",
  ponytail: "ponytail", puff: "puff", locs: "locs", buzz: "buzz", shag: "shag" };
export function styleFor(v) {
  const id = v.archive.split("__")[1];
  if (v.kind === "style") { const m = /^(hair|headscarf)-(.+)$/.exec(id); return m ? (m[1] === "headscarf" ? ["headwear", m[2]] : ["hair", HAIR[m[2]] || m[2]]) : null; }
  if (v.kind === "combined_look") { const m = /^hair-(.+?)--top-/.exec(id); return m ? ["hair", HAIR[m[1]] || m[1]] : null; }
  return null;
}
// How far the character's own hair is taken off the body when another style
// is worn (per character, by the length of their own hair):
//   mouth: big hair beside the head, taken off down to mouth level (lower,
//         beards and collars would go too);
//   eye:  long hair, so only what is above eye level goes (the rest falls
//         behind the shoulders); none: bald, or a headscarf.
export const OLD_HAIR = {
  mouth: ["tobi", "mira", "tariq", "kofi", "ines"],
  none: ["ari", "habiba2", "salwa", "amani", "rana", "sara"],
};
// Per-character depth (in d below the chin) where the generic one leaves a
// remnant (none at present: Tariq at 0.6 d removed his bun but opened a hole
// in the hood where a strand crossed it, so his styles are held instead).
export const OLD_HAIR_CHIN = {};
const oldHairTo = (key, g) => (key in OLD_HAIR_CHIN ? Math.round(g.chin + OLD_HAIR_CHIN[key] * g.d) : OLD_HAIR.none.includes(key) ? 0 : OLD_HAIR.mouth.includes(key) ? Math.round(g.my + 0.8 * g.d) : Math.round(g.my + 0.3 * g.d));
export const regions = (g, key) => ({
  // The zone covers the original hair (so no strand of it is left on the
  // body); the neck is a small ellipse under the chin (no hard corners).
  zone: { cx: g.mx, cy: g.my - 0.55 * g.d, rx: 2.3 * g.d, ry: 1.75 * g.d },
  face: g.face,
  neck: { cx: g.mx, cy: g.chin - 0.1 * g.d, rx: 0.6 * g.d, ry: 0.5 * g.d },
  hairTo: Math.round(g.chin),
  oldHairTo: oldHairTo(key, g),
  oldHairFade: Math.round(0.3 * g.d),
});
if (import.meta.url === `file://${process.argv[1]}`) {
  const cv = await openCanvas();
  for (const key of process.argv.slice(2)) {
    const g = geometry(key); const native = I.nativeLook(key);
    const original = dataUrl(path.join(root, "assets/characters", `${key}-3d.png`));
    const out = path.join(IN, "overlays", key); mkdirSync(out, { recursive: true });
    const base = await cv.call("headSwap", original, original, regions(g, key));
    writeDataUrl(path.join(out, "body.png"), base.body);
    for (const v of Object.values(L)) {
      if (v.character !== key) continue;
      const st = styleFor(v); if (!st) continue;
      const [field, value] = st;
      if (field === "hair" && SCARF.includes(key)) continue;
      if (native[field] === value) { console.log(`${key} ${field}.${value}: skipped (own value)`); continue; }
      const reg = dataUrl(path.join(IN, "registered", key, `${path.basename(v.archive, ".png")}.registered.png`));
      // Below the chin a style edit's changed dark pixels are its hair; a
      // combined look's are also its new top, so it takes darker, greyer ones.
      const r = await cv.call("headSwap", original, reg, { ...regions(g, key), hairChroma: v.kind === "style" ? 85 : 55 });
      writeDataUrl(path.join(out, `${field}-${value}.png`), r.head);
      console.log(`${key} ${v.archive.split("/").pop()} -> ${field}.${value}`);
    }
  }
  await cv.close();
}
